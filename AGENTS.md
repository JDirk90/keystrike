# KeyStrike — handover for coding agents

KeyStrike is a falling-notes piano game for a family (Jaden and kids) playing on an Android tablet
connected to a digital piano (a Roland). Web app (Vite + React + TypeScript) wrapped as an Android app
with Capacitor; a custom native plugin handles USB and Bluetooth MIDI.

**Read `docs/change-log.json` first** (newest first). It records what changed in every version from
v10, *why*, test results, and how to undo each rule. This file is the map; the change log is the history.

## Working with Jaden (the owner)

- Jaden is not a pianist and is not a programmer. Explain in plain words, no jargon.
- **Jaden can't read .md files.** Anything for Jaden to read goes in Word. The change log's Word copy
  (`docs/KeyStrike Change Log.docx`) is generated: never edit it by hand.
- Ask before big design changes; Jaden likes to think things through and often has the better idea.
  Measure before deciding (see "How things were tested"): many decisions here were settled by data.
- Keep the UI calm: little text, no how-to paragraphs, no clutter. Colour and shape over words.
- **Never name a piano brand on screen** ("piano", "your piano"). The game may be used with other pianos.
  Code comments may cite Roland as the source of numbers.
- Push only when Jaden says so.

## Routine for every change

1. Make the change. `npx tsc -b` and `npm run build` must pass.
2. Add to the current version's entry in `docs/change-log.json` (sections with `what`, `why`, `notes`).
   A new version starts after the previous one is pushed: add a new entry at the top and bump the
   label in `src/components/MidiModal.tsx` (`'Android APK vNN' : 'vNN'`).
3. `npm run docs` rebuilds the Word copy.
4. When Jaden says push: commit on `main` with message `vNN: short summary` and push to
   `github.com/JDirk90/keystrike`. Commits are authored as
   `JDirk90 <JDirk90@users.noreply.github.com>` (set in this repo's local git config).

## Running

- `npm install`, then `npm run dev` → http://localhost:5173 (computer keys A–L play notes).
- `Start Piano Game (For Tablet & Roland).bat` serves HTTPS on the home network for the tablet.
- `Build Android APK.bat` builds the APK. It needs Java and the Android SDK in
  `%LOCALAPPDATA%\KeyStrike-Android-Tools`, which only exist on Jaden's **laptop**. The work PC has no
  Android tools: Java changes can't be compiled there.
- PC Sync (folder button next to + on the song list, dev server only) imports songs from
  `Converted Songs\` in this folder (git-ignored); each pack is a subfolder, optionally with a `pack.txt`. Jaden's library lives in `Desktop\AI Apps\Games\Working Files\Converted Songs`.
- `Convert Audio to MIDI.bat` / `midi-converter/convert.py`: turns piano recordings into two-track MIDI
  (it splits hands at Middle C and writes the sustain pedal; the game re-splits hands itself).

## Map of the code

| File | What it does |
|---|---|
| `src/App.tsx` | App shell: screens, top bars, profiles, scores, section practice state, results screen |
| `src/components/LibraryView.tsx` | Song list (tiers/packs, folding, sort) and song screen (sections strip, track settings) |
| `src/components/PianoHighway.tsx` | The play screen: canvas drawing, timing, scoring, loop, count-in, auto-pedal, hand zones |
| `src/components/ProgressBar.tsx` | Tap to jump, drag the handle to scrub, drag elsewhere to loop |
| `src/components/SoundModal.tsx` | 🎵 Sound menu: per-player sound, Metronome Click, Fill In Extra Notes, Tablet Volume (Count-In is in the in-song settings panel) |
| `src/components/MidiModal.tsx` | Connect piano, Tablet Plays My Notes, hit offsets, piano channel |
| `src/components/ProfileModal.tsx` | Players, including the ✋ Little Hands switch |
| `src/engine/songParser.ts` | MIDI/MusicXML/zip import: hands, pedal (CC 64), pack detection, pack.txt |
| `src/engine/difficultyEngine.ts` | Tiers (hidden difficulty score) and Easy/Medium/Hard/Expert charts |
| `src/engine/handSplitter.ts` | Automatic moving hand split (beam search) |
| `src/engine/handReach.ts` | Release rules (pedal, one-note-at-a-time) + reach rules (octave / Little Hands 5th) |
| `src/engine/pedal.ts` | Pedal by level: auto-pedal, Hard long presses, Expert full; glitch guards |
| `src/engine/sections.ts` | Automatic practice sections (max 5) and end-of-song section grades |
| `src/engine/instruments.ts` | Sounds and the piano's sound-switching numbers |
| `src/engine/audioSynth.ts` | The tablet's own sound for every instrument (Grand Piano = recorded samples in `public/samples/piano`, CC BY 3.0, credit must stay in the Sound menu) |
| `src/engine/midiInput.ts` | MIDI in/out (Web MIDI, Web Bluetooth, native bridge), auto-pedal message |
| `src/engine/wishlistPacks.ts` | Built-in packs, pack.txt settings, pack colours |
| `src/storage/db.ts` | IndexedDB songs/profiles/scores, settings, one-time hand re-split on load |
| `android/.../NativeMidiPlugin.java` | Native USB MIDI and Bluetooth MIDI (standard path first, direct fallback) |
| `tools/build-docs.mjs` | Builds the Word change log from `docs/change-log.json` |
| `tools/browser-check.mjs` | Clicks through the running game in a hidden Edge and screenshots |

## Switches (to reverse a rule, flip it here; nothing is stored by these rules)

- `src/engine/handReach.ts`: `REACH_LIMITS.everyone` (12) / `.littleHands` (7); `RELEASE_RULES.pedal` / `.singleLine`.
- `src/engine/pedal.ts`: `PEDAL_SETTINGS.autoPedal`, `.showPedal`, `.hardPlayerMinPress` (1.5 s), `.maxPress` (15 s), `.realLifts` (instant lift-and-press → real 0.1 s lift), `.splitLongHolds` / `.splitHoldsOver` (2.5 s; split at bass changes). Pedal problems in song files are repaired here at play time; don't cap or rewrite pedal in the files.
- `src/engine/songParser.ts`: `AUTO_HANDS_VERSION` (bump to re-split guessed hands once on every tablet).
- `NativeMidiPlugin.java`: `USE_STANDARD_BLE_FIRST` (false = old direct Bluetooth path).
- `src/engine/audioSynth.ts`: `TABLET_PIANO_VOICES` (which sounds play the recorded piano on the tablet/PC; Jaden wants all song-pack sounds except 8-bit).

## How things were tested (work PC)

- Engine rules were measured on Jaden's whole library (125 MIDI files): bundle engine files with
  `npx esbuild <entry>.ts --bundle --platform=node --format=cjs`, then run Node scripts over the files.
  Results are in the change log (hand split accuracy, sections, pedal mud, reach audits, hand zone widths).
- Screens were clicked through with `tools/browser-check.mjs` (instructions at its top).
- Nothing from v16 onward has been tested on the tablet or the piano. **Testing on the real piano is planned
  for Friday** (Jaden's piano is at home).

## Open items

- **v18 Bluetooth Java has never been compiled.** Build the APK on the laptop; fix any compile errors.
- Friday on the piano (see change log v16–v19 notes): Bluetooth connect (stays connected past 10 s?
  trace says `std:` or `direct`?), new sounds switch correctly (Jazz Scat most at risk), auto-pedal
  (Easy/Medium), Hard pedal hand-offs, Little Hands with the kids, USB/Bluetooth hit offsets.
- Songs imported before v17 need re-importing to get pedal data (otherwise no pedal shows on any level).
- Ideas discussed but **not approved**: Speed Trainer, Duet, practice log, sheet music view, scoring the
  pedal. Rejected: a pedal lane, thinned pedal on Hard, one pedal section per song, octave-folding Little Hands.
