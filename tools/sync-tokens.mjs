#!/usr/bin/env node
/* Escaneia logs locais de agentes de IA (Claude Code, Codex, OpenCode, Gemini)
   e gera o resumo diário de tokens para o Monk Tracker. */
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const HOME = homedir();
const DATA_DIR = join(process.env.XDG_DATA_HOME || join(HOME, '.local', 'share'), 'monk-tracker');
const USER_OUT = join(DATA_DIR, 'tokens.json');
const PUBLIC_OUT = join(ROOT, 'web', 'public', 'tokens-local.json');
const DEFAULT_PORT = 47821;

/** Converte timestamp para data local YYYY-MM-DD. */
function localDay(ts) {
  const d = typeof ts === 'number' ? new Date(ts) : new Date(String(ts));
  if (Number.isNaN(d.getTime())) return null;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Preço estimado por 1M de tokens (USD) por família de modelo. */
function pricingFor(model = '', source = '') {
  const m = String(model).toLowerCase();
  if (m.includes('opus')) return { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 };
  if (m.includes('haiku')) return { input: 1, output: 5, cacheWrite: 1.25, cacheRead: 0.1 };
  if (m.includes('sonnet') || source === 'claude') return { input: 3, output: 15, cacheWrite: 3.75, cacheRead: 0.3 };
  if (m.includes('mini') || m.includes('nano') || m.includes('flash')) return { input: 0.4, output: 1.6, cacheWrite: 0.4, cacheRead: 0.1 };
  if (m.includes('gemini')) return { input: 1.25, output: 5, cacheWrite: 1.25, cacheRead: 0.3 };
  // GPT / Codex padrão
  return { input: 2, output: 8, cacheWrite: 2, cacheRead: 0.5 };
}

function estimateCost({ input = 0, output = 0, cacheWrite = 0, cacheRead = 0 }, model, source) {
  const p = pricingFor(model, source);
  return (input * p.input + output * p.output + cacheWrite * p.cacheWrite + cacheRead * p.cacheRead) / 1_000_000;
}

function walkFiles(dir, ext, out = []) {
  if (!existsSync(dir)) return out;
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, ext, out);
    else if (entry.isFile() && entry.name.endsWith(ext)) out.push(full);
  }
  return out;
}

function addEntry(acc, { day, source, model, input, output, cacheWrite, cacheRead, total, cost }) {
  if (!day || total <= 0) return;
  const cache = cacheWrite + cacheRead;
  const entry = acc.days[day] ?? (acc.days[day] = { total: 0, input: 0, output: 0, cache: 0, cost: 0, sources: {} });
  entry.total += total;
  entry.input += input;
  entry.output += output;
  entry.cache += cache;
  entry.cost += cost;
  entry.sources[source] = (entry.sources[source] || 0) + total;

  const modelKey = model && model !== '<synthetic>' ? model : source;
  const m = acc.models[modelKey] ?? (acc.models[modelKey] = { total: 0, cost: 0, source });
  m.total += total;
  m.cost += cost;
}

// Claude Code: ~/.claude/projects/**/*.jsonl (deduplicado por message.id / requestId).
function scanClaude(acc, rootDir = join(HOME, '.claude', 'projects')) {
  const files = walkFiles(rootDir, '.jsonl');
  const seen = new Map();
  let fallbackId = 0;

  for (const file of files) {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      if (!line || !line.includes('"usage"')) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      const msg = obj.message;
      const usage = msg?.usage;
      if (!usage || msg?.model === '<synthetic>') continue;

      const input = Number(usage.input_tokens) || 0;
      const output = Number(usage.output_tokens) || 0;
      const cacheWrite = Number(usage.cache_creation_input_tokens) || 0;
      const cacheRead = Number(usage.cache_read_input_tokens) || 0;
      const total = input + output + cacheWrite + cacheRead;
      if (total <= 0) continue;

      const day = localDay(obj.timestamp);
      if (!day) continue;

      const key = msg.id || obj.requestId ? `${msg.id || ''}:${obj.requestId || ''}` : `${file}:${++fallbackId}`;
      const prev = seen.get(key);
      if (!prev || total >= prev.total) {
        const model = String(msg.model || 'claude');
        const cost = typeof obj.costUSD === 'number' ? obj.costUSD : estimateCost({ input, output, cacheWrite, cacheRead }, model, 'claude');
        seen.set(key, { day, source: 'claude', model, input, output, cacheWrite, cacheRead, total, cost });
      }
    }
  }

  for (const item of seen.values()) addEntry(acc, item);
  return files.length;
}

/** Codex CLI: ~/.codex/sessions e archived_sessions (delta de total_token_usage por arquivo). */
function scanCodex(acc, dirs = [join(HOME, '.codex', 'sessions'), join(HOME, '.codex', 'archived_sessions')]) {
  const files = dirs.flatMap(d => walkFiles(d, '.jsonl'));
  for (const file of files) {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    let model = 'codex';
    let prev = { input: 0, cached: 0, cacheWrite: 0, output: 0, total: 0 };

    for (const line of text.split('\n')) {
      if (!line) continue;
      if (!line.includes('token_count') && !line.includes('model')) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }

      if (obj.payload?.model) model = String(obj.payload.model);
      else if (obj.payload?.info?.model) model = String(obj.payload.info.model);

      if (obj.type !== 'event_msg' || obj.payload?.type !== 'token_count') continue;
      const tot = obj.payload?.info?.total_token_usage;
      if (!tot) continue;

      const curTotal = Number(tot.total_tokens) || 0;
      if (curTotal <= prev.total) continue;

      const curInput = Number(tot.input_tokens) || 0;
      const curCached = Number(tot.cached_input_tokens) || 0;
      const curCacheWrite = Number(tot.cache_write_input_tokens) || 0;
      const curOutput = Number(tot.output_tokens) || 0;

      const dInputRaw = Math.max(0, curInput - prev.input);
      const dCached = Math.max(0, curCached - prev.cached);
      const dCacheWrite = Math.max(0, curCacheWrite - prev.cacheWrite);
      const dOutput = Math.max(0, curOutput - prev.output);
      const dTotal = Math.max(0, curTotal - prev.total);
      prev = { input: curInput, cached: curCached, cacheWrite: curCacheWrite, output: curOutput, total: curTotal };

      // No Codex, input_tokens já inclui cached_input_tokens.
      const nonCachedInput = Math.max(0, dInputRaw - dCached);
      const day = localDay(obj.timestamp);
      if (!day || dTotal <= 0) continue;

      const cost = estimateCost({ input: nonCachedInput, output: dOutput, cacheWrite: dCacheWrite, cacheRead: dCached }, model, 'codex');
      addEntry(acc, { day, source: 'codex', model, input: nonCachedInput, output: dOutput, cacheWrite: dCacheWrite, cacheRead: dCached, total: dTotal, cost });
    }
  }
  return files.length;
}

// OpenCode: ~/.local/share/opencode/storage/message/**/*.json
function scanOpenCode(acc, rootDir = join(HOME, '.local', 'share', 'opencode', 'storage', 'message')) {
  const files = walkFiles(rootDir, '.json');
  for (const file of files) {
    let obj;
    try { obj = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
    if (obj.role !== 'assistant' || !obj.tokens) continue;
    const t = obj.tokens;
    const input = Number(t.input) || 0;
    const output = (Number(t.output) || 0) + (Number(t.reasoning) || 0);
    const cacheRead = Number(t.cache?.read) || 0;
    const cacheWrite = Number(t.cache?.write) || 0;
    const total = input + output + cacheRead + cacheWrite;
    const day = localDay(obj.time?.completed || obj.time?.created);
    if (!day || total <= 0) continue;
    const model = String(obj.modelID || 'opencode');
    const cost = typeof obj.cost === 'number' && obj.cost > 0 ? obj.cost : estimateCost({ input, output, cacheWrite, cacheRead }, model, 'opencode');
    addEntry(acc, { day, source: 'opencode', model, input, output, cacheWrite, cacheRead, total, cost });
  }
  return files.length;
}

// Gemini CLI: ~/.gemini/tmp/**/chats/*.json
function scanGemini(acc, rootDir = join(HOME, '.gemini', 'tmp')) {
  const files = walkFiles(rootDir, '.json').filter(f => f.includes(`${join('', 'chats', '')}`));
  for (const file of files) {
    let obj;
    try { obj = JSON.parse(readFileSync(file, 'utf8')); } catch { continue; }
    for (const msg of obj.messages || []) {
      const t = msg.tokens;
      if (!t) continue;
      const input = Number(t.input) || 0;
      const output = (Number(t.output) || 0) + (Number(t.thoughts) || 0);
      const cacheRead = Number(t.cached) || 0;
      const total = Number(t.total) || input + output + cacheRead;
      const day = localDay(msg.timestamp || obj.lastUpdated || obj.startTime);
      if (!day || total <= 0) continue;
      const model = String(msg.model || 'gemini');
      const cost = estimateCost({ input, output, cacheWrite: 0, cacheRead }, model, 'gemini');
      addEntry(acc, { day, source: 'gemini', model, input, output, cacheWrite: 0, cacheRead, total, cost });
    }
  }
  return files.length;
}

/** Antigravity (agy, CLI e IDE): ~/.gemini/antigravity{-cli,}/brain/<sessão>/.system_generated/logs/transcript_full.jsonl.
    Cada resposta do modelo é uma linha PLANNER_RESPONSE com input_tokens (sem o cache), cache_read_tokens e output_tokens.
    Contado como Gemini, a mesma família de modelos; repetições da mesma resposta (response_id) entram uma vez. */
function scanAntigravity(acc, dirs = [join(HOME, '.gemini', 'antigravity-cli', 'brain'), join(HOME, '.gemini', 'antigravity', 'brain')]) {
  const files = dirs.flatMap(dir => walkFiles(dir, 'transcript_full.jsonl')).filter(f => !f.includes(`${join('', 'chunks', '')}`));
  const seen = new Set();
  for (const file of files) {
    let text;
    try { text = readFileSync(file, 'utf8'); } catch { continue; }
    for (const line of text.split('\n')) {
      if (!line.includes('"PLANNER_RESPONSE"')) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      if (obj.source !== 'MODEL' || obj.type !== 'PLANNER_RESPONSE') continue;
      const id = obj.response_id ? String(obj.response_id) : `${file}:${obj.step_index}`;
      if (seen.has(id)) continue;
      seen.add(id);
      const input = Number(obj.input_tokens) || 0;
      const output = Number(obj.output_tokens) || 0;
      const cacheRead = Number(obj.cache_read_tokens) || 0;
      const total = input + output + cacheRead;
      const day = localDay(obj.created_at);
      if (!day || total <= 0) continue;
      const model = String(obj.model || 'gemini');
      const cost = estimateCost({ input, output, cacheWrite: 0, cacheRead }, model, 'gemini');
      addEntry(acc, { day, source: 'gemini', model, input, output, cacheWrite: 0, cacheRead, total, cost });
    }
  }
  return files.length;
}

export function scanAll(options = {}) {
  const acc = { days: {}, models: {} };
  const scanned = {
    claude: scanClaude(acc, options.claudeDir),
    codex: scanCodex(acc, options.codexDirs),
    opencode: scanOpenCode(acc, options.opencodeDir),
    gemini: scanGemini(acc, options.geminiDir),
    antigravity: scanAntigravity(acc, options.antigravityDirs)
  };

  // Arredonda custos para 4 casas e ordena dias.
  const days = {};
  for (const day of Object.keys(acc.days).sort()) {
    const d = acc.days[day];
    days[day] = {
      total: Math.round(d.total),
      input: Math.round(d.input),
      output: Math.round(d.output),
      cache: Math.round(d.cache),
      cost: Math.round(d.cost * 10000) / 10000,
      sources: d.sources
    };
  }
  const models = {};
  for (const [name, m] of Object.entries(acc.models).sort((a, b) => b[1].total - a[1].total)) {
    models[name] = { total: Math.round(m.total), cost: Math.round(m.cost * 10000) / 10000, source: m.source };
  }

  return { version: 1, syncedAt: new Date().toISOString(), days, models, scanned };
}

function writeOutputs(snapshot, quiet = false) {
  const payload = JSON.stringify({ version: snapshot.version, syncedAt: snapshot.syncedAt, days: snapshot.days, models: snapshot.models }, null, 2);
  mkdirSync(dirname(USER_OUT), { recursive: true });
  writeFileSync(USER_OUT, payload);
  mkdirSync(dirname(PUBLIC_OUT), { recursive: true });
  writeFileSync(PUBLIC_OUT, payload);
  if (!quiet) {
    const dayKeys = Object.keys(snapshot.days);
    const totalTokens = Object.values(snapshot.days).reduce((s, d) => s + d.total, 0);
    const totalCost = Object.values(snapshot.days).reduce((s, d) => s + d.cost, 0);
    console.log(`Monk Tracker · Tokens sincronizados`);
    console.log(`  Dias: ${dayKeys.length} · Tokens: ${totalTokens.toLocaleString('pt-BR')} · Custo estimado: US$ ${totalCost.toFixed(2)}`);
    console.log(`  Arquivos lidos: claude=${snapshot.scanned.claude}, codex=${snapshot.scanned.codex}, opencode=${snapshot.scanned.opencode}, gemini=${snapshot.scanned.gemini}, antigravity=${snapshot.scanned.antigravity}`);
    console.log(`  Salvo em: ${USER_OUT}`);
  }
}

function serve(port) {
  let cached = null;
  let lastScan = 0;
  const fresh = () => {
    const now = Date.now();
    if (!cached || now - lastScan > 5000) {
      cached = scanAll();
      lastScan = now;
      writeOutputs(cached, true);
    }
    return cached;
  };
  fresh();

  const extension = extensionOrigin();
  const server = createServer((req, res) => {
    // Só a extensão e o Vite local leem os gastos; outros sites abertos no navegador recebem 403.
    const origin = req.headers.origin;
    if (origin && !allowedOrigin(origin, extension)) { res.writeHead(403); res.end(); return; }
    if (origin) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
    if (req.url === '/tokens.json' || req.url?.startsWith('/tokens.json?')) {
      const data = fresh();
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ version: data.version, syncedAt: data.syncedAt, days: data.days, models: data.models }));
      return;
    }
    if (req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, syncedAt: cached?.syncedAt ?? null }));
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`Monk Tracker · Sincronização local de tokens ativa em http://127.0.0.1:${port}/tokens.json`);
  });
}

/** Origem fixa da extensão: o ID do Chrome sai do SHA-256 da chave pública do manifest, com 0-f trocados por a-p. */
export function extensionOrigin(manifestPath = join(ROOT, 'extension', 'manifest.json')) {
  try {
    const { key } = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const hash = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex').slice(0, 32);
    return 'chrome-extension://' + [...hash].map(c => String.fromCharCode(97 + parseInt(c, 16))).join('');
  } catch {
    return null;
  }
}

export function allowedOrigin(origin, extension) {
  return origin === extension || /^http:\/\/(localhost|127\.0\.0\.1):\d{1,5}$/.test(origin);
}

const isMain = process.argv[1] && statSync(process.argv[1]).ino === statSync(fileURLToPath(import.meta.url)).ino;
if (isMain) {
  const args = process.argv.slice(2);
  if (args.includes('--serve')) {
    const portArg = args.find(a => a.startsWith('--port='));
    serve(portArg ? Number(portArg.split('=')[1]) || DEFAULT_PORT : DEFAULT_PORT);
  } else {
    writeOutputs(scanAll(), args.includes('--quiet'));
  }
}
