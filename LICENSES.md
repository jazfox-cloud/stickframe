# Third-Party Licenses

License ledger for every third-party model, library, and font this project uses or targets.

**Architecture note:** zero-paid-API architecture — no paid API calls, no purchased servers,
no payment system. All inference is local (Qwen3 8B via Ollama for storyboards, Kokoro-82M
via kokoro-js/Transformers.js for TTS, procedural Canvas2D animation, local MP4 export via
FFmpeg today and Mediabunny/WebCodecs targeted for the browser). Most obligations below
only bite if the tool itself is distributed; rendering videos locally and publishing them
is a much lighter case, noted per item.

**Verified on 2026-12-12** by fetching each project's official repository/model page or
license file. Anything not verified from an official page is marked UNVERIFIED.
Engineering summary, not legal advice.

## Summary table

| # | Component | Used for | Official source | License | Commercial use | Notices | Key gotcha |
|---|-----------|----------|-----------------|---------|----------------|---------|------------|
| 1 | Kokoro-82M weights+voices | Local TTS | huggingface.co/hexgrad/Kokoro-82M | Apache-2.0 | Yes — card welcomes production/commercial deployment | Keep license+notices if redistributing weights | Phonemizer embeds GPL eSpeak NG (see 2); training data incl. CC BY audio, credited on card |
| 2 | kokoro-js | JS/Node TTS wrapper | github.com/hexgrad/kokoro | Apache-2.0 code | Yes for wrapper itself | Keep Apache notices | Transitive GPL via phonemizer/eSpeak NG; distributing a bundle triggers GPL duties |
| 3 | @huggingface/transformers | ONNX inference | github.com/huggingface/transformers.js | Apache-2.0 | Yes | Keep Apache notices | Code only; weights keep own licenses |
| 4 | Qwen3 8B | Storyboard LLM (target) | huggingface.co/Qwen/Qwen3-8B | Apache-2.0 | Yes — no threshold or AUP | Keep license+notices if redistributing | Per-checkpoint verdict |
| 5 | Ollama | Local LLM runtime (target) | Ollama GitHub repo (LICENSE file) | MIT | Yes | Keep MIT notice if redistributing | Runtime only; hosted cloud separate ToS, unused. Direct repo fetch failed twice during verification; MIT confirmed via repo LICENSE text reproduced by the Go package index |
| 6 | Mediabunny | Browser MP4 export (target) | github.com/Vanilagy/mediabunny | MPL-2.0 | Yes incl. closed-source commercial | Keep headers; no trademark claim | File-level copyleft for modified files only; encoder add-ons wrap LGPL code |
| 7 | @napi-rs/canvas | Node Canvas2D (Skia) | github.com/Brooooooklyn/canvas | MIT | Yes | Keep MIT notice | Detector says Other due to appended third-party notices; package declares MIT |
| 8a | Patrick Hand | Hand-drawn text | google/fonts repo, ofl/patrickhand | SIL OFL 1.1 | Yes incl. sold products/videos | Font copies must carry copyright+OFL | No selling font alone; OFL.txt not yet in assets/fonts |
| 8b | Caveat | Handwritten text | google/fonts repo, ofl/caveat | SIL OFL 1.1 | Yes incl. sold products/videos | Same as 8a | Static Bold instance, still OFL; bundle OFL.txt |
| 9 | Noto Sans | Subtitles (system font) | Noto official docs, Use page | SIL OFL 1.1 | Yes, commercial or otherwise | Only if font files redistributed | Cannot sell fonts alone; not bundled |
| 10 | FFmpeg + libx264 | Node MP4 encoding | ffmpeg.org legal page | LGPL-2.1+ default; GPL-2.0+ with libx264 | Yes for output; distributing encoder constrained | (L)GPL compliance if distributing binaries | Local use vs distribution differ; see notes |
| 11 | Node.js | Runtime | nodejs/node LICENSE | MIT | Yes | Only if redistributing Node | No obstacle |

## Notes

### 1. Kokoro-82M — Apache-2.0 weights
Official card: "With Apache-licensed weights, Kokoro can be deployed anywhere from
production environments to personal projects" and "deployed in numerous projects and
commercial APIs. We welcome the deployment of the model in real use cases." No
non-commercial/AUP restriction. Training data: permissive/non-copyrighted audio plus
Koniwa tnc (CC BY 3.0) and SIWIS (CC BY 4.0), credited on the card. Locally we load the
onnx-community Kokoro-82M-v1.0-ONNX conversion under assets/models/, likewise Apache-2.0.
Output audio/video is not encumbered.

### 2. kokoro-js — Apache-2.0 code, GPL passenger
Repo and installed package declare Apache-2.0. But its phonemizer dependency embeds
eSpeak NG, officially GPL-3.0-or-later ("released under the GPL version 3 or later
license"). Wrapper Apache does not relicense the embedded engine/data.
- Local use / publishing rendered videos: no obligation; GPL does not restrict running
  the program or its output.
- Distributing the tool with phonemizer inside: distributing GPL code — notices plus
  corresponding source (or valid offer), and copyleft may reach the combined work
  depending on combination. Biggest constraint in the stack for product distribution.
  Mitigations: non-GPL G2P, keep eSpeak NG clearly separate with source, or license
  accordingly. Get advice before shipping.

### 3. Transformers.js — Apache-2.0
Code license only; models loaded through it keep their own licenses.

### 4. Qwen3 8B — Apache-2.0, no strings
Repo LICENSE is unmodified Apache-2.0 ((c) 2024 Alibaba Cloud): royalty-free use,
modify, redistribute, sell with notices; patent grant; no MAU threshold, AUP, or
non-commercial clause. Verified for this checkpoint only.

### 5. Ollama — MIT runtime
Standard MIT LICENSE ((c) Ollama). Covers runtime only, not models (Qwen3-8B Apache-2.0).
Hosted cloud is a separate paid service, unused here. Direct repo fetch failed twice;
MIT confirmed from the LICENSE text reproduced by the Go package index citing the repo
LICENSE, consistent with all secondary reporting. Re-verify before redistribution.

### 6. Mediabunny — MPL-2.0
README: "free to use for any purpose, including closed-source commercial use." Only
duties: publish modifications to Mediabunny's own files under MPL-2.0 if distributed,
keep headers, no trademark claim. Optional encoder add-ons wrap LGPL parts (LAME,
FFmpeg AAC); core is zero-dependency TypeScript. Prefer core + WebCodecs.

### 7. @napi-rs/canvas — MIT
Package declares MIT and ships MIT LICENSE, followed by third-party notices (Chromium
BSD-style icon notice; Skia/deps permissive). Hence GitHub "Other (NOASSERTION)".
Keep LICENSE intact if redistributing.

### 8. Patrick Hand & Caveat — SIL OFL 1.1
Both under ofl/ in google/fonts with OFL.txt (Caveat's fetched in full; Patrick Hand
directory confirms same layout). Plain language: use/embed/modify/bundle/redistribute/
sell with software or products, incl. commercial videos and a sold app, if redistributed
font copies carry copyright notice + license; never sell the font alone; modified fonts
stay OFL and avoid any Reserved Font Name (none declared in sources checked);
videos/documents made with the font are not subject to OFL; no visible credit required.
Action: assets/fonts/ has only the two .ttf files — add each OFL.txt before distributing.

### 9. Noto Sans — SIL OFL 1.1
Official docs: all Noto fonts OFL; "use them freely in your products and projects —
print or digital, commercial or otherwise"; cannot sell fonts alone. Read from system
fonts now; if bundled later, ship OFL text.

### 10. FFmpeg/libx264 — LGPL default, GPL with x264; output is yours
ffmpeg.org legal page: LGPL-2.1-or-later, but GPL parts/external libs (explicitly
libx264, itself GPL) make the combined binary GPL-2.0-or-later with --enable-gpl.
Local system FFmpeg is built that way; src/export.mjs spawns it with libx264.
- Local rendering (current): no copyleft duty. (L)GPL governs distributing the program,
  not running it; the MP4 is output data, not a derivative work of FFmpeg/x264 (GPL:
  output covered only if it constitutes a work based on the program — a rendered video
  does not). Publish/monetize freely. H.264 patents are a separate question flagged on
  the legal page for commercial encoder products, not ordinary video publishing.
- Distributing tool with FFmpeg/x264 bundled: GPL compliance for that binary (notices,
  corresponding source, copyleft analysis); spawning an unmodified external ffmpeg is
  cleanest; no proprietary FFmpeg license exists. Mediabunny/WebCodecs avoids this.

### 11. Node.js — MIT
MIT runtime, bundled notices in its LICENSE; no obstacle.

## Bottom line
- Nothing blocks commercial use/monetization of rendered videos, or selling a product
  on this stack per se.
- Before distributing the tool itself, handle: (1) eSpeak NG GPL-3.0+ via phonemizer;
  (2) FFmpeg+libx264 GPL if bundled vs spawned/replaced by Mediabunny.
- Housekeeping: add OFL.txt for both bundled fonts.
- Rest is permissive (Apache-2.0/MIT/MPL-2.0/OFL-1.1), notice retention only.

## Official sources consulted
- Kokoro-82M: https://huggingface.co/hexgrad/Kokoro-82M
- kokoro-js: https://github.com/hexgrad/kokoro
- Transformers.js: https://github.com/huggingface/transformers.js
- Qwen3-8B: https://huggingface.co/Qwen/Qwen3-8B and its LICENSE file
- Ollama: official GitHub repo under the ollama org, LICENSE file (direct fetch failed; see note 5)
- Mediabunny: https://github.com/Vanilagy/mediabunny
- @napi-rs/canvas: https://github.com/Brooooooklyn/canvas
- Patrick Hand: https://github.com/google/fonts/tree/main/ofl/patrickhand
- Caveat: https://github.com/google/fonts/tree/main/ofl/caveat
- Noto Sans: https://notofonts.github.io/noto-docs/website/use/
- FFmpeg: https://ffmpeg.org/legal.html
- Node.js: https://github.com/nodejs/node/blob/main/LICENSE
- eSpeak NG (transitive): https://github.com/espeak-ng/espeak-ng
