/* Lógica pura dos heatmaps de GitHub e gastos de tokens de IA. */
import { isDate, shift, weekday } from '../../core/dates';

export type Level = 0 | 1 | 2 | 3 | 4;

export interface GitHubDay {
  date: string;
  count: number;
  level: Level;
}

export interface GitHubCalendar {
  login: string;
  name?: string;
  avatarUrl?: string;
  total: number;
  commits: number;
  prs: number;
  issues: number;
  reviews: number;
  restricted: number;
  fetchedAt: string;
  days: Record<string, GitHubDay>;
}

export interface TokenDay {
  total: number;
  input: number;
  output: number;
  cache: number;
  cost: number;
  sources: Record<string, number>;
  manual?: boolean;
}

export interface TokenModelStat {
  total: number;
  cost: number;
  source: string;
}

export interface TokenUsageData {
  version: number;
  syncedAt: string;
  days: Record<string, TokenDay>;
  models: Record<string, TokenModelStat>;
}

export interface GridCell {
  date: string;
  week: number;
  weekday: number;
  future: boolean;
}

export interface MonthMark {
  label: string;
  col: number;
}

export interface HeatmapGrid {
  weeks: number;
  start: string;
  end: string;
  cells: GridCell[][];
  months: MonthMark[];
}

export interface ActivityStats {
  total: number;
  last30: number;
  today: number;
  activeDays: number;
  currentStreak: number;
  longestStreak: number;
  peakDay: string | null;
  peakValue: number;
}

const MONTHS_PT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
export const SOURCE_LABELS: Record<string, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  opencode: 'OpenCode',
  gemini: 'Gemini',
  manual: 'Manual'
};

/** Monta grade alinhada por domingo (7 linhas x N semanas) terminando em `endDay`. */
export function buildHeatmapGrid(endDay: string, weeks = 53): HeatmapGrid {
  const endWeekday = weekday(endDay); // 0 = dom .. 6 = sáb
  const totalDays = (weeks - 1) * 7 + endWeekday + 1;
  const start = shift(endDay, -(totalDays - 1));

  const cells: GridCell[][] = [];
  const months: MonthMark[] = [];
  let lastMonth = -1;

  for (let w = 0; w < weeks; w++) {
    const col: GridCell[] = [];
    for (let d = 0; d < 7; d++) {
      const offset = w * 7 + d;
      const date = shift(start, offset);
      const future = date > endDay;
      col.push({ date, week: w, weekday: d, future });
      if (!future && (d === 0 || (w === 0 && d === 0))) {
        const month = Number(date.slice(5, 7)) - 1;
        if (month !== lastMonth) {
          const prev = months.at(-1);
          if (!prev || w - prev.col >= 3) months.push({ label: MONTHS_PT[month]!, col: w });
          lastMonth = month;
        }
      }
    }
    cells.push(col);
  }

  return { weeks, start, end: endDay, cells, months };
}

/** Calcula níveis 0..4 por quartis nos dias ativos para evitar que um pico achate os demais dias. */
export function computeLevels(values: Record<string, number>): Record<string, Level> {
  const positives = Object.values(values).filter(v => v > 0).sort((a, b) => a - b);
  const levels: Record<string, Level> = {};
  if (!positives.length) return levels;

  const at = (q: number) => positives[Math.min(positives.length - 1, Math.floor((positives.length - 1) * q))]!;
  let t1: number, t2: number, t3: number;
  if (positives.length >= 4) {
    t1 = at(0.25);
    t2 = at(0.5);
    t3 = at(0.75);
  } else {
    const max = positives.at(-1)!;
    t1 = max * 0.25;
    t2 = max * 0.5;
    t3 = max * 0.75;
  }

  for (const [day, val] of Object.entries(values)) {
    if (!val || val <= 0) { levels[day] = 0; continue; }
    if (val <= t1) levels[day] = 1;
    else if (val <= t2) levels[day] = 2;
    else if (val <= t3) levels[day] = 3;
    else levels[day] = 4;
  }
  return levels;
}

/** Estatísticas no intervalo [start, endDay]: total, últimos 30 dias, sequências e pico. */
export function computeStats(values: Record<string, number>, start: string, endDay: string): ActivityStats {
  const last30Start = shift(endDay, -29);
  let total = 0, last30 = 0, activeDays = 0, longestStreak = 0, run = 0;
  let peakDay: string | null = null, peakValue = 0;

  let cur = start;
  while (cur <= endDay) {
    const v = values[cur] || 0;
    if (v > 0) {
      total += v;
      activeDays++;
      if (cur >= last30Start) last30 += v;
      run++;
      if (run > longestStreak) longestStreak = run;
      if (v > peakValue) { peakValue = v; peakDay = cur; }
    } else {
      run = 0;
    }
    cur = shift(cur, 1);
  }

  // Sequência atual: se hoje ainda está zerado, conta a partir de ontem.
  let currentStreak = 0;
  let probe = (values[endDay] || 0) > 0 ? endDay : shift(endDay, -1);
  while (probe >= start && (values[probe] || 0) > 0) {
    currentStreak++;
    probe = shift(probe, -1);
  }

  return {
    total,
    last30,
    today: values[endDay] || 0,
    activeDays,
    currentStreak,
    longestStreak,
    peakDay,
    peakValue
  };
}

/** Valida e normaliza um JSON de uso de tokens vindo de arquivo, servidor local ou banco. */
export function normalizeTokenUsage(raw: unknown): TokenUsageData | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (!obj.days || typeof obj.days !== 'object' || Array.isArray(obj.days)) return null;

  const days: Record<string, TokenDay> = {};
  for (const [day, entry] of Object.entries(obj.days as Record<string, unknown>)) {
    if (!isDate(day) || !entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const e = entry as Record<string, unknown>;
    const input = Math.max(0, Math.round(Number(e.input) || 0));
    const output = Math.max(0, Math.round(Number(e.output) || 0));
    const cache = Math.max(0, Math.round(Number(e.cache) || 0));
    const total = Math.max(0, Math.round(Number(e.total) || input + output + cache));
    if (total <= 0) continue;
    const cost = Math.max(0, Math.round((Number(e.cost) || 0) * 10000) / 10000);
    const sources: Record<string, number> = {};
    if (e.sources && typeof e.sources === 'object' && !Array.isArray(e.sources)) {
      for (const [k, v] of Object.entries(e.sources as Record<string, unknown>)) {
        const n = Math.max(0, Math.round(Number(v) || 0));
        if (k && n > 0) sources[k] = n;
      }
    }
    if (!Object.keys(sources).length) sources[e.manual ? 'manual' : 'outros'] = total;
    days[day] = { total, input, output, cache, cost, sources, ...(e.manual ? { manual: true } : {}) };
  }

  const models: Record<string, TokenModelStat> = {};
  if (obj.models && typeof obj.models === 'object' && !Array.isArray(obj.models)) {
    for (const [name, m] of Object.entries(obj.models as Record<string, unknown>)) {
      if (!name || !m || typeof m !== 'object' || Array.isArray(m)) continue;
      const item = m as Record<string, unknown>;
      const total = Math.max(0, Math.round(Number(item.total) || 0));
      if (total <= 0) continue;
      models[name] = {
        total,
        cost: Math.max(0, Math.round((Number(item.cost) || 0) * 10000) / 10000),
        source: typeof item.source === 'string' && item.source ? item.source : 'outros'
      };
    }
  }

  const syncedAt = typeof obj.syncedAt === 'string' && obj.syncedAt ? obj.syncedAt : new Date().toISOString();
  return { version: 1, syncedAt, days, models };
}

/** Mescla nova leitura local com o histórico salvo, preservando registros manuais. */
export function mergeTokenUsage(existing: TokenUsageData | null, incoming: TokenUsageData): TokenUsageData {
  const days: Record<string, TokenDay> = {};
  if (existing) {
    for (const [day, d] of Object.entries(existing.days)) {
      if (d.manual) days[day] = { ...d, sources: { ...d.sources } };
    }
  }
  for (const [day, d] of Object.entries(incoming.days)) {
    const manual = days[day];
    if (manual?.manual) {
      const mergedSources = { ...d.sources };
      for (const [k, v] of Object.entries(manual.sources)) mergedSources[k] = (mergedSources[k] || 0) + v;
      days[day] = {
        total: d.total + manual.total,
        input: d.input + manual.input,
        output: d.output + manual.output,
        cache: d.cache + manual.cache,
        cost: Math.round((d.cost + manual.cost) * 10000) / 10000,
        sources: mergedSources,
        manual: true
      };
    } else {
      days[day] = { ...d, sources: { ...d.sources } };
    }
  }
  return {
    version: 1,
    syncedAt: incoming.syncedAt,
    days,
    models: Object.keys(incoming.models).length ? incoming.models : (existing?.models ?? {})
  };
}

/** Filtra os valores diários por uma fonte específica ('all' ou chave como 'claude', 'codex'). */
export function tokenDayValues(data: TokenUsageData | null, source = 'all'): Record<string, number> {
  const out: Record<string, number> = {};
  if (!data) return out;
  for (const [day, info] of Object.entries(data.days)) {
    const v = source === 'all' ? info.total : (info.sources[source] || 0);
    if (v > 0) out[day] = v;
  }
  return out;
}

/** Soma de tokens e custo por ferramenta (Claude Code, Codex, etc.). */
export function summarizeSources(data: TokenUsageData | null, start: string, endDay: string): { key: string; label: string; total: number }[] {
  if (!data) return [];
  const totals: Record<string, number> = {};
  for (const [day, info] of Object.entries(data.days)) {
    if (day < start || day > endDay) continue;
    for (const [src, val] of Object.entries(info.sources)) {
      if (val > 0) totals[src] = (totals[src] || 0) + val;
    }
  }
  return Object.entries(totals)
    .sort((a, b) => b[1] - a[1])
    .map(([key, total]) => ({ key, label: SOURCE_LABELS[key] ?? key, total }));
}

export function formatTokens(n: number): string {
  if (n >= 1_000_000_000) return `${(n / 1_000_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}B`;
  if (n >= 1_000_000) return `${(n / 1_000_000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}M`;
  if (n >= 1_000) return `${(n / 1_000).toLocaleString('pt-BR', { maximumFractionDigits: n >= 100_000 ? 0 : 1 })}k`;
  return n.toLocaleString('pt-BR');
}

export function formatCost(usd: number): string {
  return `US$ ${usd.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatDatePt(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function relativeTimePt(iso: string, now = Date.now()): string {
  const diff = Math.max(0, now - new Date(iso).getTime());
  if (Number.isNaN(diff)) return '';
  const mins = Math.floor(diff / 60_000);
  if (mins < 1) return 'agora';
  if (mins < 60) return `há ${mins} min`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return `há ${days} d`;
}

/** Dados determinísticos de exemplo para o modo Demonstração (Sofia). */
function seedRand(i: number, salt: number): number {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function demoGitHubCalendar(endDay: string): GitHubCalendar {
  const days: Record<string, GitHubDay> = {};
  let total = 0;
  for (let i = 364; i >= 0; i--) {
    const date = shift(endDay, -i);
    const wd = weekday(date);
    const r = seedRand(i, 1);
    const activeChance = wd === 0 || wd === 6 ? 0.38 : 0.78;
    const count = i <= 6 ? Math.max(2, Math.floor(r * 14)) : r < activeChance ? Math.floor(seedRand(i, 2) ** 1.4 * 16) + 1 : 0;
    const level: Level = count === 0 ? 0 : count <= 3 ? 1 : count <= 6 ? 2 : count <= 10 ? 3 : 4;
    days[date] = { date, count, level };
    total += count;
  }
  return {
    login: 'sofia-dev',
    name: 'Sofia',
    total,
    commits: Math.round(total * 0.82),
    prs: Math.round(total * 0.1),
    issues: Math.round(total * 0.04),
    reviews: Math.round(total * 0.04),
    restricted: Math.round(total * 0.28),
    fetchedAt: new Date().toISOString(),
    days
  };
}

export function demoTokenUsage(endDay: string): TokenUsageData {
  const days: Record<string, TokenDay> = {};
  let claudeTotal = 0, codexTotal = 0;
  for (let i = 364; i >= 0; i--) {
    const date = shift(endDay, -i);
    const r = seedRand(i, 7);
    if (i > 4 && r < (i > 180 ? 0.58 : 0.32)) continue;
    const base = Math.round((0.4 + seedRand(i, 9) ** 1.8 * 18) * 1_000_000);
    const claudeShare = seedRand(i, 11) > 0.25 ? 0.65 : 0.2;
    const claude = Math.round(base * claudeShare);
    const codex = base - claude;
    const cache = Math.round(base * 0.88);
    const output = Math.round(base * 0.03);
    const input = Math.max(0, base - cache - output);
    const cost = Math.round((base / 1_000_000) * 0.62 * 100) / 100;
    const sources: Record<string, number> = {};
    if (claude > 0) sources.claude = claude;
    if (codex > 0) sources.codex = codex;
    days[date] = { total: base, input, output, cache, cost, sources };
    claudeTotal += claude;
    codexTotal += codex;
  }
  return {
    version: 1,
    syncedAt: new Date().toISOString(),
    days,
    models: {
      'claude-sonnet-5-5': { total: claudeTotal, cost: Math.round((claudeTotal / 1_000_000) * 0.68 * 100) / 100, source: 'claude' },
      'gpt-6.3-astra': { total: codexTotal, cost: Math.round((codexTotal / 1_000_000) * 0.54 * 100) / 100, source: 'codex' }
    }
  };
}
