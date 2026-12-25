/* Regras dos hábitos, sem tela nem rede. `t` é sempre a data de hoje. */
import { shift, weekday } from '../../core/dates';
import type { HabitLogRow, HabitRow } from '../../core/model';
import { findRow, type Op, type Stored } from '../../core/ops';

export interface Habit extends HabitRow { version: number; log: Map<string, HabitLogRow & { version: number }> }
export interface Stats { current: number; best: number; rate: number; total: number }

export function withLogs(s: Stored): Habit[] {
  const logs = Map.groupBy(s.habit_logs, l => l.habit_id);
  return s.habits.map(h => ({ ...h, log: new Map((logs.get(h.id) ?? []).map(l => [l.day, l])) }));
}

export const entry = (h: Habit, day: string) => h.log.get(day) ?? { n: 0, g: h.target };
export const done = (h: Habit, day: string) => { const e = entry(h, day); return e.n >= e.g; };
export const times = (h: HabitRow) => h.schedule?.type === 'weekly' ? h.schedule.times : 0;
export const scheduled = (h: HabitRow, day: string) => h.schedule?.type !== 'weekdays' || h.schedule.days.includes(weekday(day));

/** As semanas da meta semanal começam na segunda-feira. */
const weekStart = (day: string) => shift(day, -((weekday(day) + 6) % 7));

/** Dias concluídos na semana de `day`, sem passar de `until`. */
export function weekCount(h: Habit, day: string, until: string): number {
  const start = weekStart(day);
  return Array.from({ length: 7 }, (_, i) => shift(start, i)).filter(d => d <= until && done(h, d)).length;
}

/** Semanal: devido enquanto os dias anteriores não bateram a meta. O próprio dia não conta, para o hábito não sumir ao ser marcado. */
export const due = (h: Habit, day: string) => times(h) ? weekCount(h, day, shift(day, -1)) < times(h) : scheduled(h, day);

/** Hábitos que contam em um dia; um registro fora da programação também conta. */
export const activeOn = (list: Habit[], day: string) => list.filter(h => !h.archived && h.created <= day && (due(h, day) || done(h, day)));

const doneDays = (h: Habit, t: string) => [...h.log.keys()].filter(d => d <= t && done(h, d)).sort();
const percent = (hit: number, span: number) => span ? Math.round(hit / span * 100) : 0;

/** Há algum dia programado entre a e b, sem contar as pontas? */
function missed(h: Habit, a: string, b: string): boolean {
  for (let d = shift(a, 1); d < b; d = shift(d, 1)) if (scheduled(h, d)) return true;
  return false;
}

function dayStats(h: Habit, t: string): Stats {
  const list = doneDays(h, t);
  let best = 0, run = 0, prev = '';
  for (const d of list) {
    run = prev && !missed(h, prev, d) ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  let span = 0, hit = 0;
  for (let i = 0; i < 30; i++) {
    const d = shift(t, -i);
    if (d < h.created) break;
    if (!scheduled(h, d)) continue;
    span++;
    if (done(h, d)) hit++;
  }
  // O dia de hoje ainda em aberto não quebra a sequência.
  return { best, current: prev && !missed(h, prev, t) ? run : 0, rate: percent(hit, span), total: list.length };
}

/** Sequências e taxa em semanas que bateram a meta. */
function weekStats(h: Habit, t: string): Stats {
  const now = weekStart(t), list = doneDays(h, t), weeks = Map.groupBy(list, weekStart);
  const met = (w: string) => (weeks.get(w)?.length ?? 0) >= times(h);
  let best = 0, run = 0, prev = '';
  for (const w of [...weeks.keys()].filter(met).sort()) {
    run = prev && shift(prev, 7) === w ? run + 1 : 1;
    best = Math.max(best, run);
    prev = w;
  }
  let span = 0, hit = 0;
  for (let w = now; w >= shift(t, -29); w = shift(w, -7)) {
    // Semana em andamento ou anterior à criação só entra se bateu a meta.
    if (met(w)) { span++; hit++; } else if (w < now && w >= h.created) span++;
  }
  return { best, current: prev === now || prev === shift(now, -7) ? run : 0, rate: percent(hit, span), total: list.length };
}

export const stats = (h: Habit, t: string): Stats => times(h) ? weekStats(h, t) : dayStats(h, t);

/* ---------- operações ---------- */

const habitOf = (s: Stored, id: string) => findRow(s, 'habits', { id }) as Habit | undefined;
const logOf = (s: Stored, id: string, day: string) => s.habit_logs.find(l => l.habit_id === id && l.day === day);

/** Define a quantidade de um dia a partir da atual; zero apaga o registro. */
export function setCount(s: Stored, id: string, day: string, t: string, next: (n: number, g: number) => number): Op | null {
  const h = habitOf(s, id), log = logOf(s, id, day);
  if (!h || day > t) return null;
  const g = log?.g ?? h.target, old = log?.n ?? 0, n = Math.max(0, Math.min(g, next(old, g))), key = { habit_id: id, day };
  if (n === old) return null;
  const change: Op = !log ? { kind: 'insert', table: 'habit_logs', row: { habit_id: id, day, n, g } }
    : n ? { kind: 'update', table: 'habit_logs', key, version: log.version, patch: { n } }
      : { kind: 'delete', table: 'habit_logs', key, version: log.version };
  // Marcar um dia anterior à criação antecipa o início do hábito.
  return n && day < h.created ? { kind: 'batch', ops: [change, { kind: 'update', table: 'habits', key: { id }, version: h.version, patch: { created: day } }] } : change;
}
/** Soma um até a meta; se já estava completo, desfaz a última marcação. */
export const toggle = (n: number, g: number) => n >= g ? n - 1 : n + 1;
export const mark = (n: number, g: number) => n >= g ? 0 : g;

export type HabitForm = Pick<HabitRow, 'name' | 'emoji' | 'color' | 'target' | 'unit' | 'schedule'>;

export const createHabit = (s: Stored, id: string, t: string, form: HabitForm): Op => ({
  kind: 'insert', table: 'habits',
  row: { ...form, id, position: Math.max(-1, ...s.habits.map(h => h.position)) + 1, created: t, archived: null, extra: {} }
});

export function editHabit(s: Stored, id: string, t: string, form: HabitForm): Op | null {
  const h = habitOf(s, id), log = logOf(s, id, t);
  if (!h) return null;
  const change: Op = { kind: 'update', table: 'habits', key: { id }, version: h.version, patch: form };
  if (!log || log.g === form.target) return change;
  // A nova meta vale de hoje em diante; dias anteriores mantêm a meta da época.
  return { kind: 'batch', ops: [change, { kind: 'update', table: 'habit_logs', key: { habit_id: id, day: t }, version: log.version, patch: { g: form.target, n: Math.min(log.n, form.target) } }] };
}

export function archiveHabit(s: Stored, id: string, t: string): Op | null {
  const h = habitOf(s, id);
  return h ? { kind: 'update', table: 'habits', key: { id }, version: h.version, patch: { archived: h.archived ? null : t } } : null;
}
export function deleteHabit(s: Stored, id: string): Op | null {
  const h = habitOf(s, id);
  return h ? { kind: 'delete', table: 'habits', key: { id }, version: h.version } : null;
}
/** Troca de lugar com o vizinho visível; os arquivados ficam onde estão. */
export function moveHabit(s: Stored, id: string, step: number): Op | null {
  const visible = s.habits.filter(h => !h.archived), other = visible[visible.findIndex(h => h.id === id) + step];
  const ids = s.habits.map(h => h.id), from = ids.indexOf(id), to = other ? ids.indexOf(other.id) : -1;
  if (from < 0 || to < 0) return null;
  [ids[from], ids[to]] = [ids[to]!, ids[from]!];
  return { kind: 'reorder', ids };
}
