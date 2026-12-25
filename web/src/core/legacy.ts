/* Matriz JSON ↔ SQL: converte o perfil do dados.json (Rust/GTK) em linhas do banco e de volta.
   Nada some em silêncio: todo ajuste ou descarte vira um item em `issues`, para a prévia. */
import { isDate } from './dates';
import {
  isSystemCategory, SYSTEM_CATEGORIES,
  type CategoryRow, type Extra, type Json, type Schedule, type Snapshot
} from './model';

export interface Issue { path: string; message: string; action: 'ajustado' | 'ignorado' }
export interface Import { snapshot: Snapshot; issues: Issue[] }

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const ID = /^[A-Za-z0-9_-]{1,64}$/;
const COLOR = /^#[0-9a-f]{6}$/i;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MONTH = /^(?!0000)\d{4}-(0[1-9]|1[0-2])$/;
const REMOTE = /^(goodreads:[1-9]\d{0,18}|trakt:(film|series):[1-9]\d{0,18})$/;
const MAX_COUNT = 9_999_999;
const MAX_MONEY = 999_999_999_999.99;

class Reader {
  issues: Issue[] = [];
  fixed(path: string, message: string) { this.issues.push({ path, message, action: 'ajustado' }); }
  dropped(path: string, message: string) { this.issues.push({ path, message, action: 'ignorado' }); }

  /** O jsonb do Postgres recusa NUL e pares substitutos incompletos. */
  text(v: unknown, path: string, fallback = ''): string {
    if (v === undefined || v === null) return fallback;
    if (typeof v !== 'string') {
      this.fixed(path, 'Valor convertido em texto.');
      v = typeof v === 'object' ? JSON.stringify(v) : String(v);
    }
    const clean = (v as string).toWellFormed().replaceAll('\0', '');
    if (clean !== v) this.fixed(path, 'Caracteres inválidos removidos.');
    return clean;
  }
  optional(v: unknown, path: string): string | null {
    return v === undefined || v === null ? null : this.text(v, path);
  }
  json(v: unknown, path: string): Json {
    if (typeof v === 'string') return this.text(v, path);
    if (Array.isArray(v)) return v.map((x, i) => this.json(x, `${path}[${i}]`));
    if (isObj(v)) return Object.fromEntries(Object.entries(v).map(([k, x]) => [this.text(k, path), this.json(x, `${path}.${k}`)]));
    return v as Json;
  }
  extra(source: Obj, known: string[], path: string): Extra {
    return this.json(Object.fromEntries(Object.entries(source).filter(([k]) => !known.includes(k))), path) as Extra;
  }
  number(v: unknown, path: string, min: number, max: number, fallback: number, decimals = 0): number {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
    if (!Number.isFinite(n)) {
      this.fixed(path, `Número ausente ou inválido; usado ${fallback}.`);
      return fallback;
    }
    const scale = 10 ** decimals;
    const result = Math.min(max, Math.max(min, Math.round(n * scale) / scale));
    if (result !== v) this.fixed(path, `${String(v)} virou ${result}.`);
    return result;
  }
  money(v: unknown, path: string) { return this.number(v, path, -MAX_MONEY, MAX_MONEY, 0, 2); }
  choice<T extends string>(v: unknown, path: string, options: readonly T[], fallback: T): T {
    if (options.includes(v as T)) return v as T;
    this.fixed(path, `Valor desconhecido; usado “${fallback}”.`);
    return fallback;
  }
  match(v: unknown, path: string, pattern: RegExp, fallback: string): string {
    if (typeof v === 'string' && pattern.test(v)) return v;
    this.fixed(path, `Valor inválido; usado “${fallback}”.`);
    return fallback;
  }
  flag(v: unknown, path: string): boolean {
    if (v !== undefined && typeof v !== 'boolean') this.fixed(path, 'Valor convertido em sim ou não.');
    return !!v;
  }

  /** Percorre uma lista de registros com id, na ordem original. */
  list<T>(source: unknown, name: string, known: string[], read: (item: Obj, path: string) => T | null) {
    const rows: (T & { id: string; position: number; extra: Extra })[] = [];
    if (source !== undefined && !Array.isArray(source)) this.dropped(name, 'Lista inválida.');
    const seen = new Set<string>();
    for (const [i, item] of (Array.isArray(source) ? source : []).entries()) {
      const path = `${name}[${i}]`;
      if (!isObj(item) || typeof item.id !== 'string' || !ID.test(item.id)) {
        this.dropped(path, 'Registro sem identificador válido.');
        continue;
      }
      if (seen.has(item.id)) { this.dropped(path, `Identificador repetido: ${item.id}.`); continue; }
      const row = read(item, path);
      if (!row) continue;
      seen.add(item.id);
      rows.push({ ...row, id: item.id, position: rows.length, extra: this.extra(item, ['id', ...known], path) });
    }
    return rows;
  }
  /** Percorre um objeto indexado por dia ou mês. */
  map<T>(source: unknown, name: string, valid: (key: string) => boolean, read: (value: unknown, key: string, path: string) => T | null): T[] {
    if (source === undefined || source === null) return [];
    if (!isObj(source)) { this.dropped(name, 'Registros inválidos.'); return []; }
    const rows: T[] = [];
    for (const [key, value] of Object.entries(source)) {
      const path = `${name}.${key}`;
      if (!valid(key)) { this.dropped(path, 'Data inválida.'); continue; }
      const row = read(value, key, path);
      if (row) rows.push(row);
    }
    return rows;
  }
  /** Registros por dia não têm `extra`: um campo desconhecido aparece na prévia. */
  day(value: unknown, path: string, known: string[]): Obj | null {
    if (!isObj(value)) { this.dropped(path, 'Registro inválido.'); return null; }
    for (const key of Object.keys(value)) if (!known.includes(key)) this.dropped(`${path}.${key}`, 'Campo desconhecido.');
    return value;
  }
  date(v: unknown, path: string): v is string {
    if (isDate(v)) return true;
    this.dropped(path, 'Registro com data inválida.');
    return false;
  }
}

function readSchedule(r: Reader, v: unknown, path: string): Schedule | null {
  if (v === undefined || v === null) return null;
  if (isObj(v) && v.type === 'weekdays' && Array.isArray(v.days)) {
    const days = [...new Set(v.days)].filter((d): d is number => Number.isInteger(d) && d >= 0 && d <= 6);
    if (days.length) {
      if (days.length !== v.days.length) r.fixed(path, 'Dias inválidos ou repetidos removidos.');
      return { type: 'weekdays', days };
    }
  }
  if (isObj(v) && v.type === 'weekly' && typeof v.times === 'number' && v.times >= 1) {
    return { type: 'weekly', times: r.number(v.times, `${path}.times`, 1, 6, 1) };
  }
  r.fixed(path, 'Frequência inválida; usada a diária.');
  return null;
}

function readCategories(r: Reader, source: unknown): CategoryRow[] {
  const rows: CategoryRow[] = r.list(source, 'financeCategories', ['name', 'color', 'stripe', 'dot', 'budget', 'system', 'light'], (c, path) => {
    const color = r.match(c.color, `${path}.color`, COLOR, '#e45824');
    return {
      name: r.text(c.name, `${path}.name`),
      color,
      stripe: r.match(c.stripe, `${path}.stripe`, COLOR, color),
      dot: r.match(c.dot, `${path}.dot`, COLOR, color),
      budget: r.money(c.budget, `${path}.budget`),
      light: r.flag(c.light, `${path}.light`)
    };
  });
  for (const base of SYSTEM_CATEGORIES) {
    if (rows.some(c => c.id === base.id)) continue;
    if (Array.isArray(source) && source.length) r.fixed('financeCategories', `Categoria do sistema recriada: ${base.name}.`);
    rows.push({ ...base, position: rows.length });
  }
  return rows;
}

/** Converte um perfil do dados.json. */
export function toSnapshot(profile: unknown): Import {
  if (!isObj(profile) || typeof profile.name !== 'string') throw new Error('Perfil incompleto.');
  const r = new Reader();
  const p = profile;

  const habit_logs: Snapshot['habit_logs'] = [];
  const habits = r.list(p.habits, 'habits',
    ['name', 'emoji', 'color', 'target', 'unit', 'created', 'log', 'schedule', 'archived'], (h, path) => {
      const id = h.id as string;
      const target = r.number(h.target, `${path}.target`, 1, 999, 1);
      const logs = r.map(h.log, `${path}.log`, isDate, (value, day, at) => {
        const e = r.day(value, at, ['n', 'g']);
        return e && { habit_id: id, day, n: r.number(e.n, `${at}.n`, 0, 999, 0), g: r.number(e.g, `${at}.g`, 1, 999, target) };
      });
      if (!isDate(h.created) && !logs.length) { r.date(h.created, `${path}.created`); return null; }
      let created = h.created as string;
      if (!isDate(created)) {
        created = logs.map(l => l.day).sort()[0]!;
        r.fixed(`${path}.created`, 'Data inválida; usado o primeiro registro.');
      }
      habit_logs.push(...logs);
      let archived: string | null = null;
      if (isDate(h.archived)) archived = h.archived;
      else if (h.archived) r.fixed(`${path}.archived`, 'Data inválida; o hábito volta a ficar ativo.');
      return {
        name: r.text(h.name, `${path}.name`), emoji: r.text(h.emoji, `${path}.emoji`),
        color: r.match(h.color, `${path}.color`, COLOR, '#396ee6'), target, unit: r.text(h.unit, `${path}.unit`),
        created, schedule: readSchedule(r, h.schedule, `${path}.schedule`), archived
      };
    });

  const moods = r.map(p.moods, 'moods', isDate, (value, day, path) => {
    const m = r.day(value, path, ['v', 'note']);
    if (!m) return null;
    if (typeof m.v !== 'number') { r.dropped(path, 'Humor sem valor.'); return null; }
    return { day, v: r.number(m.v, `${path}.v`, 0, 100, 50), note: r.text(m.note, `${path}.note`) };
  });

  const tasks = r.list(p.tasks, 'tasks', ['title', 'date', 'priority', 'done', 'repeat', 'repeatDay', 'nextId'], (t, path) => {
    if (!r.date(t.date, `${path}.date`)) return null;
    let next_id: string | null = null;
    if (typeof t.nextId === 'string' && ID.test(t.nextId)) next_id = t.nextId;
    else if (t.nextId) r.fixed(`${path}.nextId`, 'Vínculo com a próxima tarefa removido.');
    return {
      title: r.text(t.title, `${path}.title`), date: t.date,
      priority: r.choice(t.priority, `${path}.priority`, ['Alta', 'Média', 'Baixa'], 'Média'),
      done: r.flag(t.done, `${path}.done`),
      repeat: t.repeat ? r.choice(t.repeat, `${path}.repeat`, ['daily', 'weekdays', 'weekly', 'monthly', ''], '') || null : null,
      repeat_day: t.repeatDay ? r.number(t.repeatDay, `${path}.repeatDay`, 1, 31, 1) : null,
      next_id
    };
  });

  const events = r.list(p.events, 'events', ['title', 'date', 'start', 'end', 'color'], (e, path) => {
    if (!r.date(e.date, `${path}.date`)) return null;
    return {
      title: r.text(e.title, `${path}.title`), date: e.date,
      start: r.match(e.start, `${path}.start`, TIME, '00:00'), end: r.match(e.end, `${path}.end`, TIME, '23:59'),
      color: r.choice(e.color, `${path}.color`, ['blue', 'purple', 'green', 'orange', 'pink'], 'blue')
    };
  });

  const finance_categories = readCategories(r, p.financeCategories);
  const finance_monthly_budgets = r.map(p.financeBudgets, 'financeBudgets', k => MONTH.test(k),
    (value, month, path) => ({ month, amount: r.money(value, path) }));

  // O app antigo também aceita o nome da categoria no lugar do id.
  const categoryId = (ref: unknown, path: string) => {
    const name = String(ref ?? '').trim();
    const found = finance_categories.find(c => c.id === name) ?? finance_categories.find(c => c.name.toLowerCase() === name.toLowerCase());
    if (found?.id !== ref) r.fixed(path, `Categoria “${name}” virou “${found?.name ?? 'Outros'}”.`);
    return found?.id ?? 'other';
  };
  const expenses = r.list(p.expenses, 'expenses', ['title', 'amount', 'category', 'date', 'payment', 'note'], (e, path) => {
    if (!r.date(e.date, `${path}.date`)) return null;
    return {
      title: r.text(e.title, `${path}.title`), amount: r.money(e.amount, `${path}.amount`),
      category_id: categoryId(e.category, `${path}.category`), expense_date: e.date,
      payment: r.optional(e.payment, `${path}.payment`), note: r.optional(e.note, `${path}.note`)
    };
  });

  const goals = r.list(p.goals, 'goals', ['title', 'category', 'current', 'total', 'deadline', 'next'], (g, path) => {
    if (!r.date(g.deadline, `${path}.deadline`)) return null;
    return {
      title: r.text(g.title, `${path}.title`), category: r.text(g.category, `${path}.category`, 'Pessoal'),
      current: r.number(g.current, `${path}.current`, 0, MAX_COUNT, 0), total: r.number(g.total, `${path}.total`, 0, MAX_COUNT, 0),
      deadline: g.deadline, next_action: r.optional(g.next, `${path}.next`)
    };
  });

  const remotes = new Set<string>();
  const media = r.list(p.media, 'media', ['kind', 'title', 'creator', 'info', 'current', 'total', 'time', 'complete', 'remote'], (m, path) => {
    const kind = (['book', 'series', 'film'] as const).find(k => k === m.kind);
    if (!kind) { r.dropped(`${path}.kind`, 'Tipo de título desconhecido.'); return null; }
    let remote: string | null = null;
    if (typeof m.remote === 'string' && REMOTE.test(m.remote)) {
      if (remotes.has(m.remote)) { r.dropped(path, `Título importado em duplicidade: ${m.remote}.`); return null; }
      remotes.add(remote = m.remote);
    } else if (m.remote) r.fixed(`${path}.remote`, 'Vínculo externo inválido removido.');
    return {
      kind, title: r.text(m.title, `${path}.title`),
      creator: r.optional(m.creator, `${path}.creator`), info: r.optional(m.info, `${path}.info`),
      current: r.number(m.current, `${path}.current`, 0, MAX_COUNT, 0), total: r.number(m.total, `${path}.total`, 0, MAX_COUNT, 0),
      minutes: m.time === undefined ? null : r.number(m.time, `${path}.time`, 0, MAX_COUNT, 0),
      complete: m.complete === undefined ? null : r.flag(m.complete, `${path}.complete`), remote
    };
  });

  const entries = r.list(p.entries, 'entries', ['area', 'title', 'day', 'quantity', 'notes', 'done'], (e, path) => {
    if (!r.date(e.day, `${path}.day`)) return null;
    const area = ['journal', 'fitness', 'food', 'house', 'study', 'career'].find(a => a === e.area);
    if (!area) { r.dropped(`${path}.area`, 'Área desconhecida.'); return null; }
    return {
      area, title: r.text(e.title, `${path}.title`), day: e.day,
      quantity: r.number(e.quantity ?? 0, `${path}.quantity`, 0, MAX_COUNT, 0), notes: r.text(e.notes, `${path}.notes`),
      done: e.done === undefined ? null : r.flag(e.done, `${path}.done`)
    };
  });

  const wellness = r.map(p.wellness, 'wellness', isDate, (value, day, path) => {
    const w = r.day(value, path, ['steps', 'sleep']);
    return w && { day, steps: r.number(w.steps, `${path}.steps`, 0, 999_999, 0), sleep: r.number(w.sleep, `${path}.sleep`, 0, 24, 0, 2) };
  });

  const imported_at = Object.fromEntries(r.map(p.importedAt, 'importedAt', k => k === 'goodreads' || k === 'trakt',
    (value, provider, path) => r.date(value, path) ? [provider, value] as const : null));

  const snapshot: Snapshot = {
    profile: {
      name: r.text(p.name, 'name'),
      home_layout: p.homeLayout === undefined ? null : r.choice(p.homeLayout, 'homeLayout', ['full', 'focus'], 'full'),
      finance_budget: p.financeBudget === undefined ? null : r.money(p.financeBudget, 'financeBudget'),
      imported_at,
      // google é só a cópia local da agenda; a nova versão sincroniza de novo.
      extra: r.extra(p, ['name', 'homeLayout', 'financeBudget', 'importedAt', 'google', 'habits', 'moods', 'tasks', 'events',
        'financeCategories', 'financeBudgets', 'expenses', 'goals', 'media', 'entries', 'wellness'], 'perfil')
    },
    habits, habit_logs, moods, tasks, events, finance_categories, finance_monthly_budgets, expenses, goals, media, entries, wellness
  };
  return { snapshot, issues: r.issues };
}

const sorted = <T extends { position: number; id: string }>(rows: T[]) =>
  [...rows].sort((a, b) => a.position - b.position || (a.id < b.id ? -1 : 1));
const present = (fields: Obj) => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== null && v !== undefined));

/** Caminho inverso: monta o perfil no formato do dados.json. */
export function toLegacy(s: Snapshot): Obj {
  const logs = Map.groupBy(s.habit_logs, l => l.habit_id);
  return {
    ...s.profile.extra,
    ...present({
      name: s.profile.name, homeLayout: s.profile.home_layout, financeBudget: s.profile.finance_budget,
      importedAt: Object.keys(s.profile.imported_at).length ? s.profile.imported_at : null
    }),
    habits: sorted(s.habits).map(h => ({
      ...h.extra, id: h.id, name: h.name, emoji: h.emoji, color: h.color, target: h.target, unit: h.unit, created: h.created,
      log: Object.fromEntries((logs.get(h.id) ?? []).map(l => [l.day, { n: l.n, g: l.g }])),
      ...present({ schedule: h.schedule, archived: h.archived })
    })),
    moods: Object.fromEntries(s.moods.map(m => [m.day, { v: m.v, note: m.note }])),
    tasks: sorted(s.tasks).map(t => ({
      ...t.extra, id: t.id, title: t.title, date: t.date, priority: t.priority, done: t.done,
      ...present({ repeat: t.repeat, repeatDay: t.repeat_day, nextId: t.next_id })
    })),
    events: sorted(s.events).map(e => ({ ...e.extra, id: e.id, title: e.title, date: e.date, start: e.start, end: e.end, color: e.color })),
    financeCategories: sorted(s.finance_categories).map(c => ({
      ...c.extra, id: c.id, name: c.name, color: c.color, stripe: c.stripe, dot: c.dot, budget: c.budget,
      system: isSystemCategory(c.id), light: c.light
    })),
    financeBudgets: Object.fromEntries(s.finance_monthly_budgets.map(b => [b.month, b.amount])),
    expenses: sorted(s.expenses).map(e => ({
      ...e.extra, id: e.id, title: e.title, amount: e.amount, category: e.category_id, date: e.expense_date,
      ...present({ payment: e.payment, note: e.note })
    })),
    goals: sorted(s.goals).map(g => ({
      ...g.extra, id: g.id, title: g.title, category: g.category, current: g.current, total: g.total, deadline: g.deadline,
      ...present({ next: g.next_action })
    })),
    media: sorted(s.media).map(m => ({
      ...m.extra, id: m.id, kind: m.kind, title: m.title, current: m.current, total: m.total,
      ...present({ creator: m.creator, info: m.info, time: m.minutes, complete: m.complete, remote: m.remote })
    })),
    entries: sorted(s.entries).map(e => ({
      ...e.extra, id: e.id, area: e.area, title: e.title, day: e.day, quantity: e.quantity, notes: e.notes, ...present({ done: e.done })
    })),
    wellness: Object.fromEntries(s.wellness.map(w => [w.day, { steps: w.steps, sleep: w.sleep }]))
  };
}

const FORMAT = 'monk-tracker';

export function exportFile(s: Snapshot, exportedAt = new Date()): string {
  return JSON.stringify({ format: FORMAT, version: 2, exportedAt: exportedAt.toISOString(), profile: toLegacy(s) }, null, 2);
}

/** Lê o dados.json antigo (perfil pessoal) ou um arquivo de exportFile. */
export function importFile(raw: string): Import {
  let data: unknown;
  try { data = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch { throw new Error('Arquivo JSON inválido.'); }
  if (isObj(data) && data.format === FORMAT && data.version === 2) return toSnapshot(data.profile);
  if (isObj(data) && data.format === undefined && data.version === 1) return toSnapshot(data.personal);
  throw new Error('Formato de dados desconhecido.');
}
