// Local Ollama client (zero paid API): storyboard generation runs on
// Jazfox's Mac (M5 / 24GB) against a local Ollama server. This VM cannot
// run qwen3:8b (RAM), so live inference is Mac-only; fetchImpl is
// injectable so the pipeline + repair loop are fully testable here with
// mock responses.
//
// API: POST {host}/api/chat {model, messages, format, stream:false}
//      GET  {host}/api/tags  -> installed models

export const DEFAULT_OLLAMA_HOST = 'http://localhost:11434';
export const DEFAULT_OLLAMA_MODEL = 'qwen3:8b';

function trimHost(host) {
  return String(host || DEFAULT_OLLAMA_HOST).replace(/\/+$/, '');
}

function unreachableError(host, cause) {
  const err = new Error(
    `Ollama not reachable at ${host} — start it with: ollama serve (Mac), ` +
    `then pull the model once: ollama pull ${DEFAULT_OLLAMA_MODEL}. ` +
    `Live LLM inference is Mac-only; this VM cannot run ${DEFAULT_OLLAMA_MODEL} (RAM).` +
    (cause?.message ? ` [${cause.message}]` : ''));
  err.code = 'OLLAMA_UNREACHABLE';
  err.cause = cause;
  return err;
}

function isConnRefused(e) {
  const codes = [e?.code, e?.cause?.code];
  return codes.includes('ECONNREFUSED') || /ECONNREFUSED|fetch failed|network/i.test(e?.message ?? '');
}

// One chat completion. Returns the assistant text plus Ollama's own
// timing/count fields when present (durations converted ns -> ms).
export async function ollamaChat({
  host = DEFAULT_OLLAMA_HOST,
  model = DEFAULT_OLLAMA_MODEL,
  messages,
  format = 'json',
  timeoutMs = 180_000,
  fetchImpl = fetch,
} = {}) {
  if (!Array.isArray(messages) || messages.length === 0)
    throw new Error('ollamaChat: messages must be a non-empty array');
  const base = trimHost(host);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const t0 = Date.now();
  let res;
  try {
    res = await fetchImpl(`${base}/api/chat`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model, messages, format, stream: false,
        options: { temperature: 0.7 },
      }),
      signal: controller.signal,
    });
  } catch (e) {
    if (e?.name === 'AbortError')
      throw new Error(`Ollama at ${base} timed out after ${timeoutMs}ms waiting for model ${model} (first load can be slow; retry, or raise timeoutMs)`);
    if (isConnRefused(e)) throw unreachableError(base, e);
    throw e;
  } finally {
    clearTimeout(timer);
  }

  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* handled below */ }
  if (!res.ok) {
    if (res.status === 404)
      throw new Error(`model ${model} not pulled: ollama pull ${model} (on the Mac running Ollama at ${base})`);
    throw new Error(`Ollama at ${base} returned HTTP ${res.status}: ${(data?.error || text || '').slice(0, 300)}`);
  }
  const content = data?.message?.content;
  if (typeof content !== 'string' || !content.trim())
    throw new Error(`Ollama at ${base} returned no message content: ${text.slice(0, 300)}`);
  const nsToMs = (ns) => (typeof ns === 'number' ? Math.round(ns / 1e6) : null);
  return {
    content,
    raw: data,
    durationMs: Date.now() - t0,
    totalDurationMs: nsToMs(data.total_duration),
    loadDurationMs: nsToMs(data.load_duration),
    promptEvalCount: data.prompt_eval_count ?? null,
    evalCount: data.eval_count ?? null,
    evalDurationMs: nsToMs(data.eval_duration),
    model: data.model ?? model,
  };
}

// Liveness + installed models. Never throws: {ok:false, models:[], error}.
export async function ollamaHealth(host = DEFAULT_OLLAMA_HOST, { fetchImpl = fetch, timeoutMs = 5_000 } = {}) {
  const base = trimHost(host);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${base}/api/tags`, { signal: controller.signal });
    if (!res.ok) return { ok: false, host: base, models: [], error: `HTTP ${res.status}` };
    const data = await res.json();
    const models = (data?.models ?? []).map((m) => m?.name).filter(Boolean);
    return { ok: true, host: base, models };
  } catch (e) {
    return { ok: false, host: base, models: [], error: unreachableError(base, e).message };
  } finally {
    clearTimeout(timer);
  }
}
