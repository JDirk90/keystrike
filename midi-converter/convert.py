"""
KeyStrike Local Audio-to-MIDI Converter
---------------------------------------
Converts solo piano audio files (.mp3, .wav, .m4a, .flac, .ogg, etc.)
into clean, two-track (Right Hand + Left Hand) .mid files ready for
KeyStrike — Family Piano Hero.

Uses ByteDance's High-Resolution Piano Transcription neural network
(Kong et al.) with automatic NVIDIA CUDA GPU acceleration when available.
"""

from __future__ import annotations

import argparse
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import List, Tuple

import imageio_ffmpeg
import mido
import numpy as np
import torch


SCRIPT_DIR = Path(__file__).resolve().parent
PROJECT_ROOT = SCRIPT_DIR.parent
DEFAULT_OUTPUT_DIR = PROJECT_ROOT / "Converted Songs"
MODEL_DIR = SCRIPT_DIR / "models"
CHECKPOINT_NAME = "note_F1=0.9677_pedal_F1=0.9186.pth"
CHECKPOINT_URL = (
    "https://zenodo.org/record/4034264/files/"
    "CRNN_note_F1%3D0.9677_pedal_F1%3D0.9186.pth?download=1"
)

AUDIO_EXTENSIONS = {
    ".mp3", ".wav", ".m4a", ".flac", ".ogg", ".aac", ".wma", ".opus", ".mp4", ".webm"
}


def decode_audio_to_mono_16k(audio_path: Path) -> np.ndarray:
    """
    Decodes any audio/video file to a 16kHz mono float32 numpy array using
    imageio-ffmpeg's bundled ffmpeg executable (no system ffmpeg needed).
    """
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    cmd = [
        ffmpeg_exe,
        "-nostdin",
        "-i", str(audio_path),
        "-f", "f32le",
        "-acodec", "pcm_f32le",
        "-ac", "1",
        "-ar", "16000",
        "-v", "error",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if proc.returncode != 0 or len(proc.stdout) == 0:
        err = proc.stderr.decode("utf-8", errors="ignore").strip()
        raise RuntimeError(f"Failed to decode audio '{audio_path.name}': {err or 'empty output'}")

    audio = np.frombuffer(proc.stdout, dtype=np.float32).copy()
    # Normalize gently if peak is very quiet or clipping
    peak = float(np.max(np.abs(audio))) if audio.size > 0 else 0.0
    if peak > 0.0:
        audio = audio / max(peak, 1.0)
    return audio


def ensure_checkpoint() -> Path:
    """Downloads the pretrained ByteDance piano transcription checkpoint once."""
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    ckpt_path = MODEL_DIR / CHECKPOINT_NAME
    if ckpt_path.exists() and ckpt_path.stat().st_size > 100_000_000:
        return ckpt_path

    import urllib.request

    print(f"[Setup] Downloading pretrained piano transcription model (~172 MB) once...")
    print(f"        Destination: {ckpt_path}")
    tmp_path = ckpt_path.with_suffix(".part")

    def _progress(block_num: int, block_size: int, total_size: int) -> None:
        if total_size > 0:
            pct = min(100.0, (block_num * block_size / total_size) * 100.0)
            print(f"\r        Progress: {pct:5.1f}%", end="", flush=True)

    urllib.request.urlretrieve(CHECKPOINT_URL, tmp_path, reporthook=_progress)
    print()
    tmp_path.replace(ckpt_path)
    return ckpt_path


def separate_piano_stem(audio_path: Path, work_dir: Path, device: str) -> Path:
    """
    Optional pre-step for full-band studio songs (vocals + drums + instruments).
    Uses Demucs (htdemucs_6s) if installed to isolate piano + melodic instruments.
    """
    try:
        import demucs  # noqa: F401
    except ImportError:
        print(
            "[Note] Full-mix stem separation requires 'demucs' (optional).\n"
            "       Proceeding directly with piano transcription — for best results,\n"
            "       use a solo piano cover MP3/WAV or install demucs in the converter venv."
        )
        return audio_path

    print("[Step 1/3] Separating stems with Demucs (isolating piano/melody from vocals & drums)...")
    ffmpeg_dir = str(Path(imageio_ffmpeg.get_ffmpeg_exe()).parent)
    env = os.environ.copy()
    env["PATH"] = ffmpeg_dir + os.pathsep + env.get("PATH", "")

    cmd = [
        sys.executable, "-m", "demucs",
        "-n", "htdemucs_6s",
        "-d", device,
        "-o", str(work_dir),
        str(audio_path),
    ]
    res = subprocess.run(cmd, env=env)
    if res.returncode != 0:
        print("[Warn] Demucs stem separation failed; falling back to original audio.")
        return audio_path

    stem_folder = work_dir / "htdemucs_6s" / audio_path.stem
    piano_wav = stem_folder / "piano.wav"
    if piano_wav.exists():
        print(f"        Isolated piano stem: {piano_wav.name}")
        return piano_wav
    return audio_path


def split_and_clean_midi(
    raw_midi_path: Path,
    out_midi_path: Path,
    split_point: int = 60,
    min_duration_sec: float = 0.035,
    min_velocity: int = 18,
    keep_pedal: bool = True,
) -> Tuple[int, int]:
    """
    Post-processes the single-track transcribed MIDI into a clean two-track
    piano MIDI (Track 1: Right Hand, Track 2: Left Hand) with ghost notes removed.
    """
    src = mido.MidiFile(str(raw_midi_path))
    ticks_per_beat = src.ticks_per_beat or 384

    # Flatten source events into absolute time in seconds
    tempo = 500000  # 120 BPM default
    abs_time_sec = 0.0
    active_notes: dict[int, Tuple[float, int]] = {}
    notes: List[dict] = []
    pedals: List[Tuple[float, int]] = []

    merged = mido.merge_tracks(src.tracks)
    for msg in merged:
        abs_time_sec += mido.tick2second(msg.time, ticks_per_beat, tempo)
        if msg.type == "set_tempo":
            tempo = msg.tempo
        elif msg.type == "note_on" and msg.velocity > 0:
            if msg.note in active_notes:
                start_t, vel = active_notes.pop(msg.note)
                dur = abs_time_sec - start_t
                if dur >= min_duration_sec and vel >= min_velocity:
                    notes.append({
                        "midi": max(21, min(108, msg.note)),
                        "start": start_t,
                        "end": abs_time_sec,
                        "velocity": vel,
                    })
            active_notes[msg.note] = (abs_time_sec, msg.velocity)
        elif msg.type == "note_off" or (msg.type == "note_on" and msg.velocity == 0):
            if msg.note in active_notes:
                start_t, vel = active_notes.pop(msg.note)
                dur = abs_time_sec - start_t
                if dur >= min_duration_sec and vel >= min_velocity:
                    notes.append({
                        "midi": max(21, min(108, msg.note)),
                        "start": start_t,
                        "end": abs_time_sec,
                        "velocity": vel,
                    })
        elif keep_pedal and msg.type == "control_change" and msg.control == 64:
            pedals.append((abs_time_sec, msg.value))

    # Close any lingering notes cleanly
    for pitch, (start_t, vel) in active_notes.items():
        dur = max(min_duration_sec, abs_time_sec - start_t)
        if vel >= min_velocity:
            notes.append({
                "midi": max(21, min(108, pitch)),
                "start": start_t,
                "end": start_t + dur,
                "velocity": vel,
            })

    if not notes:
        raise RuntimeError("No piano notes were detected in the audio file.")

    # Trim leading silence so the song starts promptly
    first_note_time = min(n["start"] for n in notes)
    trim = first_note_time if first_note_time > 0.4 else 0.0
    for n in notes:
        n["start"] = max(0.0, n["start"] - trim)
        n["end"] = max(n["start"] + min_duration_sec, n["end"] - trim)
    pedals = [(max(0.0, t - trim), v) for (t, v) in pedals if t >= trim - 0.1]

    # Dynamic Left/Right hand assignment with chord & continuity awareness
    notes.sort(key=lambda x: (x["start"], x["midi"]))
    right_notes: List[dict] = []
    left_notes: List[dict] = []
    last_left = split_point - 12
    last_right = split_point + 7

    i = 0
    while i < len(notes):
        cluster = [notes[i]]
        j = i + 1
        while j < len(notes) and notes[j]["start"] - notes[i]["start"] <= 0.035:
            cluster.append(notes[j])
            j += 1

        if len(cluster) == 1:
            n = cluster[0]
            hand = "right" if n["midi"] >= split_point else "left"
            if abs(n["midi"] - split_point) <= 3:
                if abs(n["midi"] - last_left) + 3 < abs(n["midi"] - last_right):
                    hand = "left"
                elif abs(n["midi"] - last_right) + 3 < abs(n["midi"] - last_left):
                    hand = "right"
            if hand == "right":
                right_notes.append(n)
                last_right = n["midi"]
            else:
                left_notes.append(n)
                last_left = n["midi"]
        else:
            lo, hi = cluster[0]["midi"], cluster[-1]["midi"]
            if hi - lo <= 10:
                mid = (lo + hi) / 2.0
                hand = "right" if mid >= split_point else "left"
                target = right_notes if hand == "right" else left_notes
                target.extend(cluster)
                if hand == "right":
                    last_right = int(mid)
                else:
                    last_left = int(mid)
            else:
                for n in cluster:
                    if n["midi"] >= split_point:
                        right_notes.append(n)
                        last_right = n["midi"]
                    else:
                        left_notes.append(n)
                        last_left = n["midi"]
        i = j

    # Write clean 2-track Type 1 MIDI file
    out = mido.MidiFile(type=1, ticks_per_beat=480)
    out_tempo = 500000  # 120 BPM (note timing is exact in seconds)

    meta_track = mido.MidiTrack()
    meta_track.append(mido.MetaMessage("track_name", name=out_midi_path.stem, time=0))
    meta_track.append(mido.MetaMessage("set_tempo", tempo=out_tempo, time=0))
    out.tracks.append(meta_track)

    def build_hand_track(
        name: str,
        hand_notes: List[dict],
        channel: int,
        include_pedals: bool,
    ) -> mido.MidiTrack:
        track = mido.MidiTrack()
        track.append(mido.MetaMessage("track_name", name=name, time=0))
        track.append(mido.Message("program_change", program=0, channel=channel, time=0))

        events: List[Tuple[int, int, mido.Message]] = []
        for n in hand_notes:
            on_tick = int(round(mido.second2tick(n["start"], 480, out_tempo)))
            off_tick = int(round(mido.second2tick(n["end"], 480, out_tempo)))
            off_tick = max(on_tick + 10, off_tick)
            events.append((on_tick, 1, mido.Message("note_on", note=n["midi"], velocity=n["velocity"], channel=channel)))
            events.append((off_tick, 0, mido.Message("note_off", note=n["midi"], velocity=0, channel=channel)))

        if include_pedals:
            for t_sec, val in pedals:
                tick = int(round(mido.second2tick(t_sec, 480, out_tempo)))
                events.append((tick, 0, mido.Message("control_change", control=64, value=val, channel=channel)))

        events.sort(key=lambda e: (e[0], e[1]))
        prev_tick = 0
        for tick, _, msg in events:
            delta = max(0, tick - prev_tick)
            prev_tick = tick
            track.append(msg.copy(time=delta))

        track.append(mido.MetaMessage("end_of_track", time=0))
        return track

    out.tracks.append(build_hand_track("Right Hand", right_notes, channel=0, include_pedals=True))
    out.tracks.append(build_hand_track("Left Hand", left_notes, channel=1, include_pedals=False))

    out_midi_path.parent.mkdir(parents=True, exist_ok=True)
    out.save(str(out_midi_path))
    return len(right_notes), len(left_notes)


def create_transcriber(device: str):
    """Instantiates ByteDance PianoTranscription safely across PyTorch 2.x versions."""
    ckpt_path = ensure_checkpoint()

    # PyTorch 2.6+ defaults torch.load(weights_only=True), which breaks ByteDance's checkpoint dict
    orig_torch_load = torch.load

    def _compat_load(*args, **kwargs):
        kwargs.setdefault("weights_only", False)
        return orig_torch_load(*args, **kwargs)

    torch.load = _compat_load
    try:
        from piano_transcription_inference import PianoTranscription
        return PianoTranscription(device=device, checkpoint_path=str(ckpt_path))
    finally:
        torch.load = orig_torch_load


def convert_file(
    audio_path: Path,
    output_dir: Path,
    transcriber,
    device: str,
    split_point: int,
    full_song: bool,
) -> Path:
    t0 = time.perf_counter()
    print(f"\n============================================================")
    print(f"Converting: {audio_path.name}")
    print(f"============================================================")

    with tempfile.TemporaryDirectory(prefix="keystrike_") as tmp:
        tmp_dir = Path(tmp)
        target_audio = audio_path
        if full_song:
            target_audio = separate_piano_stem(audio_path, tmp_dir, device)

        print(f"[1/3] Decoding audio ({target_audio.suffix.lower()}) to 16kHz mono...")
        audio = decode_audio_to_mono_16k(target_audio)
        dur_sec = len(audio) / 16000.0
        print(f"      Duration: {int(dur_sec // 60)}:{int(dur_sec % 60):02d} ({len(audio):,} samples)")

        raw_midi = tmp_dir / "raw.mid"
        print(f"[2/3] Running AI Piano Transcription on {device.upper()}...")
        transcriber.transcribe(audio, str(raw_midi))

        out_midi = output_dir / f"{audio_path.stem}.mid"
        print(f"[3/3] Cleaning notes & splitting into Right/Left Hand tracks (split MIDI {split_point})...")
        rh_count, lh_count = split_and_clean_midi(raw_midi, out_midi, split_point=split_point)

    elapsed = time.perf_counter() - t0
    print(f"[Done] Saved -> {out_midi}")
    print(f"       Notes: {rh_count + lh_count} total (Right Hand: {rh_count}, Left Hand: {lh_count}) in {elapsed:.1f}s")
    return out_midi


def collect_audio_files(inputs: List[str]) -> List[Path]:
    files: List[Path] = []
    for raw in inputs:
        p = Path(raw)
        if p.is_dir():
            for child in sorted(p.iterdir()):
                if child.is_file() and child.suffix.lower() in AUDIO_EXTENSIONS:
                    files.append(child)
        elif p.is_file():
            files.append(p)
        else:
            print(f"[Skip] File not found: {raw}")
    return files


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Convert solo piano MP3/WAV/M4A files into playable two-hand MIDI files for KeyStrike."
    )
    parser.add_argument("inputs", nargs="+", help="Audio file(s) or folder(s) to convert.")
    parser.add_argument(
        "-o", "--output-dir",
        default=str(DEFAULT_OUTPUT_DIR),
        help="Folder to save converted .mid files (default: 'Converted Songs').",
    )
    parser.add_argument(
        "--split",
        type=int,
        default=60,
        help="MIDI note number for Left/Right hand split (default: 60 = Middle C).",
    )
    parser.add_argument(
        "--device",
        choices=["auto", "cuda", "cpu"],
        default="auto",
        help="Compute device (default: auto-detect NVIDIA GPU).",
    )
    parser.add_argument(
        "--full-song",
        action="store_true",
        help="Attempt Demucs stem separation first (for full-band MP3s with vocals & drums).",
    )
    args = parser.parse_args()

    files = collect_audio_files(args.inputs)
    if not files:
        print("No valid audio files provided.")
        return 1

    if args.device == "auto":
        device = "cuda" if torch.cuda.is_available() else "cpu"
    else:
        device = args.device

    gpu_label = torch.cuda.get_device_name(0) if device == "cuda" else "CPU"
    print(f"KeyStrike Audio -> MIDI Converter | Engine: ByteDance High-Res Piano | Device: {gpu_label}")

    transcriber = create_transcriber(device)
    out_dir = Path(args.output_dir)

    converted = 0
    for f in files:
        try:
            convert_file(f, out_dir, transcriber, device, args.split, args.full_song)
            converted += 1
        except Exception as exc:
            print(f"[Error] Could not convert '{f.name}': {exc}")

    print(f"\nFinished: {converted}/{len(files)} file(s) saved to:\n  {out_dir}")
    return 0 if converted > 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
