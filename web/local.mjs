export function init({ $, validateStoryboard, CATALOGS, setStoryboard, loadStoryboardText, stopPlayback, rebuildTimeline, synthesizeAll, exportMp4, cancel }) {
// ------------------------------------------------------------------- Ollama
// POST http://localhost:11434/api/chat {model, stream:false, format:'json',
// messages:[{role:'user', content}]} -> {message:{content}}.
// CORS: Ollama allows localhost/127.0.0.1 origins by default; other origins
// need OLLAMA_ORIGINS set on the server (docs/mac-setup.md).
const OLLAMA_BASE = 'http://localhost:11434';
let lastOllama = null; // {prompt, raw, error} for the fix-it retry

function extractJson(text) {
  const cleaned = text
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/```(?:json)?/gi, '')
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const first = cleaned.indexOf('{');
    const last = cleaned.lastIndexOf('}');
    if (first >= 0 && last > first) return JSON.parse(cleaned.slice(first, last + 1));
    throw new Error('model reply contains no JSON object');
  }
}

async function ollamaChat(messages, model) {
  let res;
  try {
    res = await fetch(`${OLLAMA_BASE}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, stream: false, format: 'json', messages }),
    });
  } catch {
    throw new Error(
      'Cannot reach Ollama at http://localhost:11434. Is it running? ' +
      'Start it with:  OLLAMA_ORIGINS=http://localhost:8000,http://127.0.0.1:8000 ollama serve' +
      '  (if the Ollama app is running instead, quit it first, or set ' +
      'OLLAMA_ORIGINS via launchctl and restart the app — see docs/mac-setup.md).');
  }
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    if (res.status === 404) {
      throw new Error(`Ollama returned 404 — model "${model}" is probably not ` +
        `pulled yet. Run:  ollama pull ${model}\n${body}`);
    }
    if (res.status === 403) {
      throw new Error('Ollama returned 403 — this page\'s origin is not allowed. ' +
        'Restart Ollama with OLLAMA_ORIGINS including this origin ' +
        `(${location.origin}); see docs/mac-setup.md.\n${body}`);
    }
    throw new Error(`Ollama HTTP ${res.status}: ${body}`);
  }
  const data = await res.json();
  return data?.message?.content ?? '';
}

async function generateWithOllama(retry) {
  const status = $('ollamaStatus');
  const model = $('ollamaModel').value.trim() || 'qwen3:8b';
  $('ollamaBtn').disabled = true;
  $('ollamaRetryBtn').disabled = true;
  try {
    let messages;
    if (retry && lastOllama) {
      status.textContent = `Asking ${model} to fix its JSON…`;
      messages = [
        { role: 'user', content: lastOllama.prompt },
        { role: 'assistant', content: lastOllama.raw },
        {
          role: 'user',
          content: 'That reply failed validation with this error:\n' +
            `${lastOllama.error}\nReply with ONLY the corrected JSON object. ` +
            'No markdown fences, no commentary.',
        },
      ];
    } else {
      const input = $('ollamaInput').value.trim();
      if (!input) throw new Error('Enter a topic (or script) first.');
      status.textContent = 'Loading prompts/storyboard-prompt.md…';
      const promptRes = await fetch('../prompts/storyboard-prompt.md');
      if (!promptRes.ok) {
        throw new Error('Could not fetch ../prompts/storyboard-prompt.md — ' +
          'serve the project root (python3 -m http.server 8000), not web/.');
      }
      // Same fill as src/providers.mjs buildPrompt() (Node-only module).
      const prompt = (await promptRes.text())
        .replace('{{MODE}}', $('ollamaMode').value)
        .replace('{{INPUT}}', input);
      lastOllama = { prompt, raw: '', error: '' };
      status.textContent =
        `Generating with ${model} (local, may take a minute on first load)…`;
      messages = [{ role: 'user', content: prompt }];
    }
    const raw = await ollamaChat(messages, model);
    $('ollamaRaw').textContent = raw;
    lastOllama.raw = raw;
    let parsed;
    try {
      parsed = extractJson(raw);
      validateStoryboard(parsed, CATALOGS);
    } catch (e) {
      lastOllama.error = String(e.message ?? e);
      $('ollamaRetryBtn').hidden = false;
      status.textContent =
        `✗ Model reply failed validation:\n${lastOllama.error}\n` +
        'Use "Retry: ask model to fix its JSON", or edit the raw reply and paste it above.';
      return;
    }
    $('ollamaRetryBtn').hidden = true;
    $('pasteArea').value = JSON.stringify(parsed, null, 2);
    setStoryboard(parsed, `Ollama (${model})`);
    status.textContent = '✓ Storyboard generated and loaded. Preview it, then synthesize voice.';
  } catch (e) {
    console.error(e);
    status.textContent = `✗ ${e.message ?? e}`;
  } finally {
    $('ollamaBtn').disabled = false;
    $('ollamaRetryBtn').disabled = false;
  }
}

// -------------------------------------------------------------------- wiring
  $('fileInput').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (file) loadStoryboardText(await file.text(), file.name);
    e.target.value = '';
  });
  $('loadPasteBtn').addEventListener('click', () =>
    loadStoryboardText($('pasteArea').value, 'pasted JSON'));
  $('loadSampleBtn').addEventListener('click', async () => {
    try {
      const res = await fetch('../samples/storyboard-v2.json');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      loadStoryboardText(await res.text(), 'samples/storyboard-v2.json');
    } catch (e) {
      $('sbStatus').textContent =
        `✗ Could not load sample (${e.message}). Serve the project root: ` +
        'python3 -m http.server 8000, then open http://localhost:8000/web/';
    }
  });
  $('voiceSel').addEventListener('change', () => { stopPlayback(); rebuildTimeline(); });
  $('ttsBtn').addEventListener('click', synthesizeAll);
  $('exportBtn').addEventListener('click', exportMp4);
  $('exportCancelBtn').addEventListener('click', () => { cancel(); });
  $('ollamaBtn').addEventListener('click', () => generateWithOllama(false));
  $('ollamaRetryBtn').addEventListener('click', () => generateWithOllama(true));

  let dragDepth = 0;
  window.addEventListener('dragenter', (e) => {
    e.preventDefault(); dragDepth++; $('dropHint').hidden = false;
  });
  window.addEventListener('dragleave', () => {
    if (--dragDepth <= 0) { dragDepth = 0; $('dropHint').hidden = true; }
  });
  window.addEventListener('dragover', (e) => e.preventDefault());
  window.addEventListener('drop', async (e) => {
    e.preventDefault();
    dragDepth = 0; $('dropHint').hidden = true;
    const file = e.dataTransfer?.files?.[0];
    if (file) loadStoryboardText(await file.text(), file.name);
  });
  $('loadSampleBtn').click();
}
