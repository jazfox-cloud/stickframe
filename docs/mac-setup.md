# Mac setup — StickFrame (one-command demo + browser + Node)

Target machine: Apple M5, 24 GB RAM. Everything runs locally; the only
network traffic is one-time model downloads (Ollama model, Kokoro TTS model
in the browser, npm packages, CDN copies of `kokoro-js`/`mediabunny`).
No paid APIs, no API keys.

> **Verification status (honest):** this page, `web/`, `setup-mac.sh`, and
> the v3 automation path (`auto.mjs`, `qa.mjs`) were written on a Linux VM
> where Qwen3 8B cannot run (~1.7 GB RAM available there; the model needs
> ~5 GB). The engine modules in `src/` are reused unchanged and their
> interfaces were read directly; the Mediabunny and kokoro-js calls follow
> their official docs/examples (links at the bottom). **Nothing here has
> been run on a real Mac yet — in particular, live Qwen3 storyboard
> generation is unverified until the first Mac run.** The "First checks on
> the Mac" list at the bottom is what to verify first, in order. If
> something breaks, the tools are designed to say what failed rather than
> fail silently.

## 1. Prerequisites

- macOS with [Homebrew](https://brew.sh). If you don't have it:
  ```bash
  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
  ```
- Chrome (recommended for the browser path — WebCodecs H.264/AAC encoding
  and WebGPU are most complete there). Safari can preview, but MP4 export
  may be unavailable; the page checks and tells you. The one-command demo
  below needs no browser.
- ~10 GB free disk (see the dependency list).
- Python 3 (ships with macOS / Xcode CLT) for the static server, or any
  static file server.

### Dependency list (explicit)

Everything is free and local; downloads happen once, then generation
needs no network. `./setup-mac.sh` installs/checks all of it.

| Dependency | Version / size | Used for |
|---|---|---|
| Node.js | **≥ 20** (Homebrew `node`) | `auto.mjs` / `generate.mjs` / `qa.mjs` pipeline |
| ffmpeg | Homebrew `ffmpeg` | Node-side MP4 encoding (`src/export.mjs`) |
| Ollama | Homebrew `ollama`, server on `localhost:11434` | local LLM runtime |
| Qwen3 8B | `ollama pull qwen3:8b`, **~5 GB** download, ~5 GB RAM while generating | storyboard JSON from a topic |
| npm packages | from `package.json`: `@napi-rs/canvas`, `kokoro-js`, `@huggingface/transformers` (few hundred MB with `node_modules/`) | Canvas2D rendering, TTS, ONNX runtime |
| Kokoro-82M weights | auto-download on first TTS use: **~156 MB** into `assets/models/` (Node path); browser path caches ~90 MB (WASM q8) to ~310 MB (WebGPU fp32) instead | local voiceover |
| Disk total | **~10 GB** free covers model + caches + run artifacts | — |
| RAM | 24 GB target machine is comfortable (Qwen3 ~5 GB + render/TTS) | — |

## 2. Setup script

From the project root:

```bash
chmod +x setup-mac.sh   # once, if needed
./setup-mac.sh
```

It checks before installing (safe to re-run, deletes nothing) and does:

1. `brew install node ffmpeg ollama` — only what's missing.
   (If Homebrew itself is missing, it prints the install command and stops;
   it will not run a sudo installer for you.)
2. `npm install` — Node-side pipeline deps (`@napi-rs/canvas`, `kokoro-js`,
   `@huggingface/transformers`).
3. Starts `ollama serve` in the background if no Ollama server is running
   (log: `/tmp/ollama-stickman.log`, with `OLLAMA_ORIGINS` set for the web
   page), then `ollama pull qwen3:8b` if not already pulled.
4. Prints the run commands.

### Manual alternative

```bash
brew install node ffmpeg ollama
cd <project root>
npm install
ollama pull qwen3:8b        # needs the Ollama server/app running
```

## 3. One-command demo (topic → MP4, no browser)

After `./setup-mac.sh`, the whole automation path is one command:

```bash
node auto.mjs --topic "why phone batteries die in winter" --style color --out out.mp4
```

What it does, unattended: sends the topic to local Ollama + Qwen3 8B,
which returns storyboard JSON → validates it and automatically asks the
model to repair it when validation fails → runs frame QA over the
storyboard → synthesizes the voiceover with local Kokoro TTS → renders
the 1080×1920 MP4 to `--out`. No API keys, no network after the one-time
model downloads, **$0 per video**.

- **Styles** (`--style`): `color` (colorful hand-drawn), `bw` (minimal
  B&W hand-drawn), `modern` (low-saturation explainer). Same storyboard,
  three looks. (`whiteboard` still exists as a legacy theme.)
- **Run artifacts:** every run writes its storyboard(s) — first
  generation and auto-repaired version both preserved — QA report, and a
  run log with stage timings and the $0 cost line into **`runs/`**.
  `runs/` is git-ignored; keep or delete locally as you like.
- **Standalone QA check** on any storyboard file, without rendering:

  ```bash
  node qa.mjs --storyboard samples/storyboard-v2.json
  node qa.mjs --storyboard path/to/storyboard.json --no-fixes   # report only, apply no automatic fixes
  ```

- **Acceptance test:** the frozen-engine, undisclosed-topic procedure —
  rules (no manual storyboard edits, no topic-specific code), evidence to
  preserve from `runs/`, pass/fail criteria, supported topic scope — is
  in [`docs/acceptance-protocol.md`](acceptance-protocol.md). In short:
  Jazfox supplies a topic nobody has seen, the one command above runs
  untouched, and the first result plus its QA report and run log are the
  verdict.

First run is the slow one: Qwen3 loads into RAM (~5 GB, up to a minute)
and Kokoro weights download once (~156 MB into `assets/models/`). Later
runs reuse both.

## 4. Run the browser page

Two processes (the setup script may already have left Ollama running):

```bash
# Terminal 1 — only if Ollama isn't already running
# (check: curl http://localhost:11434  ->  "Ollama is running")
OLLAMA_ORIGINS=http://localhost:8000,http://127.0.0.1:8000 ollama serve

# Terminal 2 — serve the PROJECT ROOT, not web/, so ../src, ../assets,
# ../samples and ../prompts resolve from web/index.html
cd <project root>
python3 -m http.server 8000
```

Open **http://localhost:8000/web/** in Chrome.

### First run walkthrough

1. The bundled `samples/storyboard-30s.json` loads automatically; the preview
   shows scene 1 and the scene list shows **estimated** durations
   (word count ÷ 2.5 words/sec).
2. Press **Play** — animation + synthesized SFX, no voice yet. Scrub the
   timeline; switch **B&W / Color / Whiteboard** (same storyboard).
3. Click **Synthesize voice for all scenes**. First time only, the browser
   downloads the Kokoro-82M model from Hugging Face:
   - WebGPU available (Chrome on Apple Silicon): fp32, ~310 MB, fast.
   - Otherwise WASM: q8, ~90 MB, slower per scene.
   The model is cached by the browser (Transformers.js cache in
   IndexedDB/Cache Storage), so later visits skip the download. Clearing
   site data for `localhost:8000` removes the cache.
   After synthesis, scene durations switch to **measured TTS** lengths
   (labelled per scene) and Play includes narration synced to subtitles.
4. Click **Export MP4**. Frames render offscreen at 1080×1920/30fps and
   encode via Mediabunny/WebCodecs (H.264 + AAC preferred; the status line
   names the actual codecs). Voice + SFX are mixed with
   `OfflineAudioContext`. The MP4 downloads when done. Exporting before
   synthesizing voice produces an SFX-only video and says so.
5. **Ollama storyboard generation:** enter a topic (or switch to *script*
   mode and paste narration), click **Generate storyboard**. The page
   fetches `prompts/storyboard-prompt.md`, fills in mode/input, and POSTs
   to `http://localhost:11434/api/chat` with `model: qwen3:8b`,
   `format: "json"`, `stream: false`. The reply is validated with the same
   `src/storyboard.mjs` validator as everything else; if it fails, you get
   the exact errors plus a **Retry: ask model to fix its JSON** button that
   sends the errors back to the model. The raw reply is always viewable
   under "Last raw model reply".
   You can also drop/paste any storyboard JSON manually (section 1).

### Node-side path (no browser)

Unchanged from the README, e.g.:

```bash
node generate.mjs --storyboard samples/storyboard-30s.json --style color --out samples/sample-30s.mp4
```

This uses ffmpeg + the Node Kokoro model cache in `assets/models/`
(separate from the browser cache — each path downloads once).

## 5. Troubleshooting

### "Cannot reach Ollama" / generation fails immediately
- Is the server up? `curl http://localhost:11434` should print
  `Ollama is running`. If not: `ollama serve` (see CORS below), or open
  the Ollama app if you installed that instead of the brew formula.
- Model missing (page says 404): `ollama pull qwen3:8b`.
- First generation after starting Ollama loads the model into RAM and can
  take a minute; that's normal. qwen3:8b at Q4 is ~5 GB — fine on 24 GB,
  but close other heavy apps if the machine swaps.

### CORS: Ollama returns 403 / browser console shows a CORS error
Ollama allows `localhost` / `127.0.0.1` origins by default in recent
versions, so `http://localhost:8000` usually just works. If you serve the
page from a different origin (another port is fine; a LAN IP, a tunnel, or
`file://` is not), restart Ollama with your origin allowed:

```bash
# CLI server:
OLLAMA_ORIGINS=http://localhost:8000,http://127.0.0.1:8000 ollama serve

# Ollama menu-bar app instead: set it for the app, then quit + reopen it:
launchctl setenv OLLAMA_ORIGINS "http://localhost:8000,http://127.0.0.1:8000"
```

Don't use `OLLAMA_ORIGINS=*` casually — it lets any website you visit call
your local Ollama. Note the page must be served over http(s); opening
`web/index.html` as a `file://` URL breaks module imports, fetches, and
Ollama CORS all at once.

### MP4 export unavailable / codec errors
- The capability line at the top of the page reports WebCodecs support.
  Chrome/Edge on macOS encode H.264 + AAC via WebCodecs; Safari's
  WebCodecs encoder support is partial (version-dependent) and may lack
  AAC or H.264 encode — export then fails with a clear message or falls
  back to another MP4-compatible codec and names it.
- Fallback that always works: the Node path (`node generate.mjs ...`,
  ffmpeg does the encoding).
- Very long storyboards: export holds the whole MP4 in memory
  (Mediabunny `BufferTarget`) plus per-frame encoding. A 35–55 s video is
  fine; multi-minute videos will use proportionally more RAM.

### Kokoro TTS slow or fails to load
- First load = model download (see sizes above) — check the status line;
  it reports download %. Needs network to Hugging Face + esm.sh once.
- WASM path (no WebGPU) synthesizes noticeably slower than real time on
  some machines; per-scene progress is shown and durations update as each
  scene finishes. Chrome + WebGPU is the fast path on Apple Silicon.
- If the CDN import itself fails (offline, esm.sh down), TTS/export show
  an error but preview, SFX, Ollama, and the Node path keep working.
  The import map in `web/index.html` is the single place to change CDN
  (e.g. to jsDelivr `+esm` builds) if needed.

### Fonts look wrong in preview/export
Bundled `PatrickHand`/`Caveat` load from `assets/fonts/` via the FontFace
API. Subtitles ask for `NotoSansBold` (engine theme); that font isn't
bundled and usually isn't on a Mac, so the page registers the family name
`NotoSansBold` against a bold system sans (Helvetica Neue Bold / Arial
Bold). Subtitles will look like bold Helvetica/Arial rather than Noto —
expected, and consistent between preview and browser export. (The Node
path on Linux uses real Noto Sans, so subtitle metrics differ slightly
between paths.)

### `auto.mjs` fails before generating / model pull problems
- **Model not pulled or pull interrupted:** `ollama list` should show
  `qwen3:8b`. If not, `ollama pull qwen3:8b` (~5 GB one-time download;
  re-running resumes/completes it). Check free disk first — budget
  ~10 GB total for model + Kokoro cache + artifacts.
- **RAM pressure:** Qwen3 8B needs ~5 GB resident while generating. On
  the 24 GB target that's fine; if the machine swaps, close heavy apps
  and don't run browser TTS/export at the same time as generation.
- **First generation is slow:** model load into RAM can take up to a
  minute before the first token. That's normal, not a hang — the run log
  in `runs/` records the stage timings either way.

### Port conflicts (11434 / 8000 already in use)
- **11434** is Ollama's port. "Address already in use" from
  `ollama serve` usually means Ollama is *already running* (menu-bar app
  or a previous background server from `setup-mac.sh`) — check with
  `curl http://localhost:11434`; if it answers, just use it, don't start
  a second one. If something else owns the port:
  `lsof -i :11434` names the process.
- **8000** is only the static file server for the browser page. If taken,
  serve on another port (`python3 -m http.server 8001`) and open that
  port instead — remember the Ollama CORS origin must match the page's
  origin (see the CORS section above). The one-command demo uses no
  browser port at all.

### ffmpeg missing (`spawn ffmpeg ENOENT` / command not found)
The Node render path encodes with ffmpeg; without it, storyboard + QA +
TTS can succeed and the render still fails at the encode step.
`brew install ffmpeg`, then confirm `ffmpeg -version`. (The browser
export path doesn't need ffmpeg — it uses WebCodecs.)

### Kokoro first download stalls or fails
- Node path: first TTS run downloads ~156 MB of Kokoro-82M weights into
  `assets/models/` from Hugging Face. It needs network that once; a
  stalled/partial download can be retried by re-running the command —
  completed files are cached and reused. Deleting `assets/models/`
  forces a clean re-download.
- Browser path: separate cache (~90–310 MB, see the walkthrough above);
  clearing site data for the page's origin removes it.
- After the first download, generation is fully offline.

### QA failures — what they mean
`qa.mjs` (and the QA stage inside `auto.mjs`) checks rendered storyboard
frames for composition problems — overlapping/illegible elements,
characters or text colliding, things drifting out of the safe area —
*before* you spend minutes rendering an MP4. A QA failure means the
storyboard's staging has a visual problem, not that the engine crashed:

- Read the QA report (printed by `qa.mjs`; saved with the run artifacts
  in `runs/` for `auto.mjs` runs) — it names the scene and the problem.
- Without `--no-fixes`, automatic fixes are applied where the pipeline
  knows a safe correction; `--no-fixes` is report-only, useful to see the
  raw state of a storyboard.
- In an `auto.mjs` run, QA failure after repairs is a legitimate result,
  recorded in `runs/` — for the acceptance test it counts as a failure
  (see `docs/acceptance-protocol.md`), not something to hand-fix and
  re-present as automatic.

### Memory
24 GB is comfortable: qwen3:8b (~5 GB) + Chrome with Kokoro WebGPU
(fp32 weights ~310 MB + runtime) + export buffers. If you run Ollama
generation, TTS, and export simultaneously and see swapping, do them
sequentially — the workflow already is sequential.

## 6. First checks on the Mac (in order)

Nothing below has been verified on real Mac hardware yet — this is the
acceptance pass:

1. `./setup-mac.sh` completes; `node --version` (≥ 20), `ffmpeg -version`,
   `ollama list` (shows `qwen3:8b`) all work.
2. One-command demo: `node auto.mjs --topic "why phone batteries die in
   winter" --style color --out out.mp4` produces a playable 1080×1920
   MP4 with voice + captions, and `runs/` holds the storyboards, QA
   report, and run log. Also `node qa.mjs --storyboard
   samples/storyboard-v2.json` runs clean. Try `--style bw` and
   `--style modern` on the same topic.
3. Static server + page load: sample storyboard auto-loads, preview draws,
   no console errors; capability line shows WebCodecs yes (Chrome).
4. Play/scrub/style-switch: animation smooth, SFX audible and subtle,
   subtitles karaoke-highlight in all three styles, fonts look handwritten
   (PatrickHand/Caveat) with bold-sans subtitles.
5. TTS: model downloads once, all scenes synthesize, durations flip from
   "est." to "TTS", voice is in sync with subtitles; reload page and
   confirm the model loads from cache (no big re-download).
6. Export: MP4 downloads, plays in QuickTime, is 1080×1920 H.264+AAC,
   voice + SFX present, transitions/subtitles match preview.
7. Ollama (browser): topic generation returns a storyboard that passes validation
   (or the fix-it retry repairs it); preview + TTS + export work on the
   generated storyboard with zero code changes. The formal undisclosed-
   topic acceptance test is `docs/acceptance-protocol.md`.
8. Safari (optional): page previews; note whether export works there.

## 7. API sources used

- Mediabunny: <https://mediabunny.dev/guide/quick-start>,
  <https://mediabunny.dev/guide/writing-media-files>, and the official
  procedural-generation example
  <https://github.com/Vanilagy/mediabunny/blob/main/examples/procedural-generation/procedural-generation.ts>
  (`Output`, `Mp4OutputFormat`, `BufferTarget`, `CanvasSource`,
  `AudioBufferSource`, `Quality`, `getFirstEncodableVideoCodec/AudioCodec`,
  `canvasSource.add(timestamp, duration)`, `output.finalize()`,
  `output.target.buffer`, `output.format.mimeType`).
- kokoro-js: README + type definitions of the installed `kokoro-js@1.2.1`
  (same version pinned in `package.json` and the import map) —
  `KokoroTTS.from_pretrained(id, {dtype, device, progress_callback})`,
  `tts.generate(text, {voice})` → RawAudio `.audio` / `.sampling_rate`;
  WebGPU ⇒ fp32, WASM ⇒ q8. Upstream: <https://github.com/hexgrad/kokoro>
  (`kokoro.js/`).
- Ollama: `POST /api/chat` with `format: "json"`, `stream: false`;
  `OLLAMA_ORIGINS` for browser CORS (localhost origins allowed by default
  in recent versions).
