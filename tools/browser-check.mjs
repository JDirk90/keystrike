// Drives a hidden Microsoft Edge window over the DevTools protocol to click through the running game
// and take screenshots. Uses only Node (built-in fetch + WebSocket, Node 22+) and Edge: nothing to install.
//
// 1. Start the game:            npm run dev            (http://localhost:5173)
// 2. Start a hidden Edge:       "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
//                                 --headless=new --disable-gpu --remote-debugging-port=9333
//                                 --user-data-dir=<a temp folder> about:blank
// 3. Run steps:                 node tools/browser-check.mjs 9333 steps.json <screenshot folder>
// 4. Close ONLY that Edge (match its --user-data-dir), never the user's own browser.
//
// steps.json is an array of steps, run in order. Each step can have:
//   { "goto": "http://localhost:5173/", "wait": 3000 }    open a page, then wait (ms)
//   { "label": "what this checks", "js": "<expression>" } run JS in the page; result is printed
//                                                           (Promises are awaited)
//   { "sleep": 1000 }                                      wait (ms)
//   { "shot": "name" }                                     save <folder>/name.png (1280x800)
//
// Example step:
//   { "label": "pick a song", "js": "([...document.querySelectorAll('.song-row')]
//       .find(b => b.textContent.includes('Silent Night')).click(), 'ok')" }
//
// Tips learned while testing (Dec 2026):
//  - Difficulty buttons are uppercase only by CSS; match textContent case-insensitively.
//  - Old headless mode (--headless=old) can render offline audio; the new one stalls on it.
//  - Synthetic keyboard input: window.dispatchEvent(new KeyboardEvent('keydown', { key: 'd' }))
//    (keys a s d f g h j k = C D E F G A B C from middle C; w e t y u = the black keys).
import { readFileSync, writeFileSync } from 'node:fs';

const [port, stepsFile, outDir = '.'] = process.argv.slice(2);
if (!port || !stepsFile) {
  console.error('usage: node tools/browser-check.mjs <devtools port> <steps.json> [screenshot folder]');
  process.exit(1);
}
const steps = JSON.parse(readFileSync(stepsFile, 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let targets = [];
for (let i = 0; i < 40; i++) {
  try {
    targets = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    if (targets.some((t) => t.type === 'page')) break;
  } catch {
    // Edge still starting
  }
  await sleep(250);
}
const page = targets.find((t) => t.type === 'page');
if (!page) {
  console.error('No Edge page found on port ' + port);
  process.exit(1);
}

const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r));
let nextId = 0;
const pending = new Map();
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) {
    pending.get(m.id)(m);
    pending.delete(m.id);
  }
});
const send = (method, params = {}) =>
  new Promise((r) => {
    const id = ++nextId;
    pending.set(id, r);
    ws.send(JSON.stringify({ id, method, params }));
  });

await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
for (const step of steps) {
  if (step.goto) {
    await send('Page.navigate', { url: step.goto });
    await sleep(step.wait ?? 2500);
  }
  if (step.js) {
    const r = await send('Runtime.evaluate', { expression: step.js, awaitPromise: true, returnByValue: true });
    const value = r.result?.result?.value ?? r.result?.exceptionDetails?.text ?? null;
    console.log(`${step.label || 'js'}: ${JSON.stringify(value)}`);
  }
  if (step.sleep) await sleep(step.sleep);
  if (step.shot) {
    const r = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(`${outDir}/${step.shot}.png`, Buffer.from(r.result.data, 'base64'));
    console.log(`shot: ${step.shot}`);
  }
}
ws.close();
process.exit(0);
