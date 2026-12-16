#!/usr/bin/env bash
# If this file lost its executable bit in transit (some upload paths
# strip file modes), run:  chmod +x setup-mac.sh   — or invoke it as
# `bash setup-mac.sh`, which needs no executable bit.
# StickFrame — macOS setup (Apple Silicon / Intel; target: M5 / 24 GB).
#
# Idempotent-ish: checks before installing, never deletes anything, and
# echoes every step. Safe to re-run. It does NOT install Homebrew itself
# (that needs an interactive sudo prompt) — if brew is missing it prints
# the official command and stops.
#
# What it does:
#   1. brew install node ffmpeg ollama   (only what's missing)
#   2. npm install                       (Node-side pipeline deps)
#   3. ollama pull qwen3:8b              (starts `ollama serve` if needed)
#   4. prints how to run everything (one-command demo first)
#
# Note: this script was written on a Linux VM and has NOT been run on a
# real Mac yet. See docs/mac-setup.md.
set -euo pipefail

MODEL="qwen3:8b"
PORT="8000"
ORIGINS="http://localhost:${PORT},http://127.0.0.1:${PORT}"
PROJECT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

say() { printf '\n==> %s\n' "$*"; }

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "This script is for macOS. On Linux, use: npm install && node generate.mjs ..." >&2
  exit 1
fi

say "Project directory: ${PROJECT_DIR}"

# ---------------------------------------------------------------- Homebrew
if ! command -v brew >/dev/null 2>&1; then
  cat >&2 <<'EOF'
Homebrew is not installed. Install it first (official command from brew.sh),
then re-run this script:

  /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"

EOF
  exit 1
fi
echo "Homebrew: $(brew --version | head -n 1)"

# ------------------------------------------------------------- brew packages
# node   -> Node-side pipeline (generate.mjs) + npm
# ffmpeg -> Node-side MP4 export (src/export.mjs)
# ollama -> local LLM server for storyboard generation (CLI + `ollama serve`)
for pkg in node ffmpeg ollama; do
  if brew list --formula "$pkg" >/dev/null 2>&1; then
    echo "Already installed: $pkg ($(brew list --versions "$pkg"))"
  else
    say "Installing $pkg with Homebrew..."
    brew install "$pkg"
  fi
done

echo "node:   $(node --version)"
echo "npm:    $(npm --version)"
echo "ffmpeg: $(ffmpeg -version 2>/dev/null | head -n 1)"
echo "ollama: $(ollama --version 2>/dev/null || echo 'version unknown')"

# ---------------------------------------------------------------- npm deps
say "Installing Node dependencies (npm install)..."
cd "$PROJECT_DIR"
npm install

# ------------------------------------------------------------------- Ollama
# `ollama pull` talks to the local server, so one must be running.
ollama_up() { curl -fsS --max-time 2 "http://localhost:11434/api/tags" >/dev/null 2>&1; }

if ollama_up; then
  echo "Ollama server already running on http://localhost:11434"
  echo "NOTE: if that is the Ollama menu-bar app, its CORS origins may not"
  echo "include http://localhost:${PORT}. If the web page gets a 403 from"
  echo "Ollama, see the OLLAMA_ORIGINS section in docs/mac-setup.md."
else
  say "Starting 'ollama serve' in the background (log: /tmp/ollama-stickman.log)..."
  OLLAMA_ORIGINS="$ORIGINS" nohup ollama serve >/tmp/ollama-stickman.log 2>&1 &
  echo "ollama serve PID: $!"
  for _ in $(seq 1 30); do
    ollama_up && break
    sleep 1
  done
  if ! ollama_up; then
    echo "Ollama did not come up within 30s. Check /tmp/ollama-stickman.log" >&2
    exit 1
  fi
  echo "Ollama server is up (OLLAMA_ORIGINS=${ORIGINS})."
fi

if ollama list 2>/dev/null | awk 'NR>1 {print $1}' | grep -qx "$MODEL"; then
  echo "Model already pulled: $MODEL"
else
  say "Pulling model $MODEL (several GB, one-time download)..."
  ollama pull "$MODEL"
fi

# ------------------------------------------------------------------- finish
cat <<EOF

==> Setup complete.

  One-command demo (topic -> local Qwen3 storyboard -> QA -> voice -> MP4;
  run artifacts + log land in runs/; styles: color | bw | modern):
    cd "${PROJECT_DIR}"
    node auto.mjs --topic "why phone batteries die in winter" --style color --out out.mp4

  Frame-QA check on any storyboard (add --no-fixes to only report):
    node qa.mjs --storyboard samples/storyboard-v2.json

  Acceptance test (undisclosed topic, frozen engine): docs/acceptance-protocol.md

  To run the browser prototype instead:

  Terminal 1 (only if Ollama is not already running — this script may have
  left it running in the background; check with: curl http://localhost:11434):
    OLLAMA_ORIGINS=${ORIGINS} ollama serve

  Terminal 2 (serve the PROJECT ROOT so ../src, ../assets etc. resolve):
    cd "${PROJECT_DIR}"
    python3 -m http.server ${PORT}

  Then open in Chrome:
    http://localhost:${PORT}/web/

  First run: the sample storyboard loads automatically. Click
  "Synthesize voice for all scenes" (first time downloads the Kokoro model
  from Hugging Face, ~90-310 MB depending on WebGPU, then browser-cached),
  press Play, switch styles, then "Export MP4".

  Node-side alternative (no browser):
    node generate.mjs --storyboard samples/storyboard-30s.json --style color --out samples/sample-30s.mp4

  Full guide + troubleshooting: docs/mac-setup.md
EOF
