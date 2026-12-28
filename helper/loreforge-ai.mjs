#!/usr/bin/env node
/**
 * Loreforge AI helper. Runs a language model on YOUR computer and lends it to Loreforge for importing.
 *
 *   node loreforge-ai.mjs http://raspberrypi.local:8080 CODE
 *
 * It connects out to Loreforge; nothing can connect in to it. Loreforge can only ask for four things: install the
 * engine, download a model from the list below, sort a piece of text, or stop. It can't run commands or read files.
 * Everything it downloads goes in one folder (~/.loreforge-ai). Delete that folder to remove it all.
 * Close the window or press Ctrl+C to stop. Needs Node 20 or newer.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const HOME = process.env.LOREFORGE_AI_HOME || path.join(os.homedir(), '.loreforge-ai');
const MODELS_DIR = process.env.LOREFORGE_AI_MODELS || path.join(HOME, 'models');
const ENGINE = 'node-llama-cpp@3.22.5';
const OLLAMA = 'http://127.0.0.1:11434';

/** needs: rough memory in GB, the model plus its working space */
const MODELS = [
  {
    id: 'qwen3-4b',
    label: 'Qwen3 4B',
    uri: 'hf:Qwen/Qwen3-4B-GGUF:Q4_K_M',
    match: /qwen3-4b/i,
    sizeGB: 2.5,
    needs: 4,
    notes: 'Small and quick. Fine for tidy pages; check its work.',
  },
  {
    id: 'qwen3-8b',
    label: 'Qwen3 8B',
    uri: 'hf:Qwen/Qwen3-8B-GGUF:Q4_K_M',
    match: /qwen3-8b/i,
    sizeGB: 5,
    needs: 7,
    notes: 'A good middle ground for 8 GB graphics cards.',
  },
  {
    id: 'qwen3-14b',
    label: 'Qwen3 14B',
    uri: 'hf:Qwen/Qwen3-14B-GGUF:Q4_K_M',
    match: /qwen3-14b/i,
    sizeGB: 9,
    needs: 11,
    notes: 'More reliable on messy pages. Best with a 12 GB or larger graphics card.',
  },
  {
    id: 'gpt-oss-20b',
    label: 'gpt-oss 20B',
    uri: 'hf:ggml-org/gpt-oss-20b-GGUF/gpt-oss-20b-MXFP4.gguf',
    match: /gpt-oss-20b/i,
    sizeGB: 12.1,
    needs: 14,
    notes: 'The strongest here, and fast for its size. Best with 16 GB of graphics memory.',
  },
];

const [, , rawServer, code] = process.argv;
if (!rawServer || !code) {
  console.log(
    'Use: node loreforge-ai.mjs <Loreforge address> <code>\nBoth are shown in Loreforge under Import → AI helper.',
  );
  process.exit(1);
}
const server = (/^https?:\/\//.test(rawServer) ? rawServer : `http://${rawServer}`).replace(/\/+$/, '');
const say = (s) => console.log(`${new Date().toLocaleTimeString()}  ${s}`);

let key = '';
async function call(what, body = {}, signal) {
  const r = await fetch(`${server}/api/helper/${what}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Helper-Key': key },
    body: JSON.stringify(body),
    signal,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || `Error ${r.status}`), { status: r.status });
  return j;
}

// ---------------------------------------------------------------- the engine

const enginePath = () => {
  try {
    return createRequire(path.join(HOME, 'x.js')).resolve('node-llama-cpp');
  } catch {
    const p = path.join(HOME, 'node_modules', 'node-llama-cpp', 'dist', 'index.js');
    return fs.existsSync(p) ? p : null;
  }
};
const engine = () => {
  const p = enginePath();
  if (!p) throw new Error('The engine isn’t installed yet.');
  return import(pathToFileURL(p).href);
};
let llama = null;
const getLlama = async () => (llama ??= await (await engine()).getLlama());

let hardware = null;
async function probe() {
  const out = { ramGB: Math.round(os.totalmem() / 1024 ** 3), vramGB: 0, gpu: '' };
  if (enginePath()) {
    try {
      const l = await getLlama();
      const v = await l.getVramState();
      out.vramGB = Math.round(v.total / 1024 ** 3);
      out.gpu = (await l.getGpuDeviceNames().catch(() => []))[0] ?? '';
    } catch (e) {
      out.gpuError = String(e?.message ?? e).slice(0, 200);
    }
  }
  hardware = out;
}
const files = () => {
  try {
    return fs.readdirSync(MODELS_DIR).filter((f) => f.endsWith('.gguf'));
  } catch {
    return [];
  }
};
async function ollama() {
  try {
    const r = await fetch(`${OLLAMA}/api/tags`, { signal: AbortSignal.timeout(1500) });
    return ((await r.json()).models ?? []).map((m) => ({
      name: String(m.name),
      sizeGB: Math.round((m.size ?? 0) / 1e8) / 10,
    }));
  } catch {
    return [];
  }
}
async function status() {
  if (!hardware) await probe();
  const have = files();
  const fits = (m) => (hardware.vramGB >= m.needs ? 'fast' : hardware.ramGB >= m.needs + 4 ? 'slow' : 'no');
  const best = MODELS.filter((m) => fits(m) === 'fast').at(-1) ?? MODELS.find((m) => fits(m) === 'slow');
  return {
    computer: os.hostname(),
    ...hardware,
    engine: !!enginePath(),
    folder: HOME,
    models: MODELS.map((m) => ({
      id: m.id,
      label: m.label,
      sizeGB: m.sizeGB,
      notes: m.notes,
      fits: fits(m),
      recommended: m === best,
      ready: have.some((f) => m.match.test(f)),
    })),
    ollama: await ollama(),
  };
}

// ---------------------------------------------------------------- the four things it does

const npm = (args, signal) =>
  new Promise((resolve, reject) => {
    // npm is a .cmd file on Windows, which needs a shell; every argument here is a constant from this file
    const p = spawn('npm', args, {
      cwd: HOME,
      shell: process.platform === 'win32',
      stdio: ['ignore', 'inherit', 'inherit'],
      signal,
    });
    p.on('error', reject);
    p.on('exit', (c) =>
      c ? reject(new Error(`npm stopped with code ${c}. See the helper window for details.`)) : resolve(),
    );
  });
async function install(tell, signal) {
  fs.mkdirSync(HOME, { recursive: true });
  if (!fs.existsSync(path.join(HOME, 'package.json')))
    fs.writeFileSync(
      path.join(HOME, 'package.json'),
      JSON.stringify({ name: 'loreforge-ai-engine', private: true, type: 'module' }),
    );
  tell({ note: 'Installing the engine (a few hundred MB)…' });
  await npm(['install', ENGINE, '--no-fund', '--no-audit'], signal);
  hardware = null;
}
async function download(id, tell, signal) {
  const m = MODELS.find((x) => x.id === id);
  if (!m) throw new Error('That model isn’t on this helper’s list.');
  const { createModelDownloader } = await engine();
  fs.mkdirSync(MODELS_DIR, { recursive: true });
  let last = 0;
  const d = await createModelDownloader({
    modelUri: m.uri,
    dirPath: MODELS_DIR,
    showCliProgress: false,
    onProgress: ({ totalSize, downloadedSize }) => {
      if (Date.now() - last < 1000) return;
      last = Date.now();
      tell({
        progress: totalSize ? downloadedSize / totalSize : 0,
        note: `${(downloadedSize / 1e9).toFixed(1)} of ${(totalSize / 1e9).toFixed(1)} GB`,
      });
    },
  });
  await d.download({ signal });
}

let loaded = null; // { file, model }
async function extract(job, tell, signal) {
  if (job.model.startsWith('ollama:')) return viaOllama(job, tell, signal);
  const m = MODELS.find((x) => x.id === job.model);
  const file = m && files().find((f) => m.match.test(f));
  if (!file) throw new Error('That model isn’t downloaded yet.');
  const { LlamaChatSession } = await engine();
  const l = await getLlama();
  if (loaded?.file !== file) {
    tell({ note: `Loading ${m.label}…` });
    await loaded?.model.dispose();
    loaded = null;
    loaded = { file, model: await l.loadModel({ modelPath: path.join(MODELS_DIR, file), loadSignal: signal }) };
  }
  const { model } = loaded;
  const grammar = await l.createGrammarForJsonSchema(job.schema);
  const asked = model.tokenize(`${job.system}\n${job.prompt}`).length + 64;
  const answer = 3000;
  tell({ note: 'Reading the text…' });
  const context = await model.createContext({
    contextSize: { min: Math.min(asked + 1000, model.trainContextSize ?? 1e9), max: asked + answer },
  });
  try {
    const session = new LlamaChatSession({ contextSequence: context.getSequence(), systemPrompt: job.system });
    let n = 0;
    let last = 0;
    const { responseText, stopReason } = await session.promptWithMeta(job.prompt, {
      grammar,
      signal,
      temperature: 0,
      maxTokens: Math.max(256, context.contextSize - asked),
      budgets: { thoughtTokens: 0 },
      onToken: (t) => {
        n += t.length;
        if (Date.now() - last > 1000) {
          last = Date.now();
          tell({ note: `Sorting… (${n} words or so)` });
        }
      },
    });
    if (stopReason === 'maxTokens') throw new Error('The answer was cut off. Try a shorter piece of text.');
    return grammar.parse(responseText);
  } finally {
    await context.dispose();
  }
}
async function viaOllama(job, tell, signal) {
  tell({ note: 'Ollama is sorting the text…' });
  const r = await fetch(`${OLLAMA}/api/chat`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: job.model.slice(7),
      stream: false,
      think: false,
      format: job.schema,
      options: { temperature: 0, num_ctx: Math.min(32768, Math.ceil(job.prompt.length / 3) + 4000) },
      messages: [
        { role: 'system', content: job.system },
        { role: 'user', content: job.prompt },
      ],
    }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Ollama: ${j.error ?? r.status}`);
  return JSON.parse(j.message.content);
}

// ---------------------------------------------------------------- main loop

let running = null; // { id, stop }
async function run(job) {
  const stop = new AbortController();
  running = { id: job.id, stop };
  const tell = (b) => call('report', { job: job.id, ...b }).catch(() => undefined);
  say(
    {
      install: 'Installing the engine…',
      download: `Downloading ${job.model}…`,
      extract: `Sorting text with ${job.model}…`,
    }[job.type] ?? job.type,
  );
  try {
    let answer;
    if (job.type === 'install') await install(tell, stop.signal);
    else if (job.type === 'download') await download(job.model, tell, stop.signal);
    else if (job.type === 'extract') answer = await extract(job, tell, stop.signal);
    else throw new Error('This helper doesn’t know how to do that.');
    await call('report', { job: job.id, done: true, answer, status: await status() });
    say('Done.');
  } catch (e) {
    const msg = stop.signal.aborted ? 'Stopped.' : String(e?.message ?? e);
    say(msg);
    await call('report', { job: job.id, error: msg, status: await status() }).catch(() => undefined);
  } finally {
    running = null;
  }
}

try {
  key = (await call('connect', { code })).key;
} catch (e) {
  console.error(`Couldn’t connect to ${server}: ${e.cause?.code ?? e.message}`);
  process.exit(1);
}
await call('report', { status: await status() });
say(`Connected to ${server}. Leave this window open while you import; press Ctrl+C to stop.`);
let failures = 0;
for (;;) {
  try {
    const { job } = await call('next', {}, AbortSignal.timeout(60_000));
    failures = 0;
    if (job?.type === 'cancel') running?.stop.abort();
    else if (job) void run(job);
  } catch (e) {
    if (e.status === 401) {
      say('Loreforge has forgotten this helper (it may have restarted). Get a new code and start it again.');
      process.exit(1);
    }
    if (++failures === 1) say('Lost the connection. Trying again…');
    await new Promise((r) => setTimeout(r, Math.min(15_000, 1000 * failures)));
  }
}
