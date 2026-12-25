/* Operações como dados: a mesma descrição serve para a tela, o servidor e o desfazer. */
import type { CategoryRow, HabitLogRow, HabitRow, ProfileRow, Snapshot, TaskRow } from './model';

export type Versioned<T> = T & { version: number };
export type Collection = Exclude<keyof Snapshot, 'profile'>;
export type Stored = { profile: Versioned<ProfileRow> | null } & { [K in Collection]: Versioned<Snapshot[K][number]>[] };
export type Table = Collection | 'profiles';
export type Key = { [column: string]: string };
export type Row = { version: number; [column: string]: unknown };
/** Próxima ocorrência de uma tarefa que se repete. */
export interface Next { id: string; date: string; repeat_day: number | null }
export interface Move { id: string; version: number; date: string }
export interface Ref { id: string; version: number }

export type Op =
  // `was` é a versão que a linha tinha antes de ser apagada.
  | { kind: 'insert'; table: Collection; row: object; was?: number }
  | { kind: 'update'; table: Table; key: Key; version: number; patch: object }
  | { kind: 'delete'; table: Collection; key: Key; version: number }
  // Muitas linhas de uma tabela com `id`, em poucos pedidos.
  | { kind: 'insertMany'; table: Collection; rows: object[]; was?: number[] }
  | { kind: 'deleteMany'; table: Collection; refs: Ref[] }
  | { kind: 'restore'; habit: Versioned<HabitRow>; logs: Versioned<HabitLogRow>[] }
  | { kind: 'reorder'; ids: string[] }
  | { kind: 'complete'; id: string; version: number; next: Next; was?: number }
  | { kind: 'uncomplete'; id: string; version: number; next: Next; nextVersion: number }
  | { kind: 'move'; moves: Move[] }
  | { kind: 'removeCategory'; id: string; version: number }
  | { kind: 'restoreCategory'; category: Versioned<CategoryRow>; expenses: Ref[] }
  | { kind: 'batch'; ops: Op[] };

const KEYS: { [T in Table]: string[] } = {
  profiles: [], habits: ['id'], habit_logs: ['habit_id', 'day'], moods: ['day'], tasks: ['id'], events: ['id'], finance_categories: ['id'],
  finance_monthly_budgets: ['month'], expenses: ['id'], goals: ['id'], media: ['id'], entries: ['id'], wellness: ['day']
};
export const COLLECTIONS = Object.keys(KEYS).filter(t => t !== 'profiles') as Collection[];

export const keyOf = (table: Table, row: object): Key => Object.fromEntries(KEYS[table].map(k => [k, String((row as Row)[k])]));
const matches = (row: Row, key: Key) => { for (const k in key) if (row[k] !== key[k]) return false; return true; };

export const rowsOf = (s: Stored, table: Table) => (table === 'profiles' ? s.profile ? [s.profile] : [] : s[table]) as unknown as Row[];
export const findRow = (s: Stored, table: Table, key: Key): Row | undefined => rowsOf(s, table).find(r => matches(r, key));

/** Texto comparável do conteúdo, sem o que o banco controla nem a posição. */
export const content = ({ version: _v, created_at: _c, position: _p, ...rest }: Row): string => canonical(rest);
export const canonical = (value: unknown): string => JSON.stringify(value, (_, v) =>
  v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1)) : v) ?? 'null';

const byPosition = (a: Row, b: Row) => (a.position as number) - (b.position as number) || (String(a.id) < String(b.id) ? -1 : 1);

/** Troca, inclui ou (com row nulo) remove uma linha. */
export function put(s: Stored, table: Table, key: Key, row: Row | null): Stored {
  if (table === 'profiles') return { ...s, profile: row as Stored['profile'] };
  const list = rowsOf(s, table), index = list.findIndex(r => matches(r, key));
  const rows = index < 0 ? row ? [...list, row] : list : row ? list.with(index, row) : list.toSpliced(index, 1);
  const next = { ...s, [table]: row && 'position' in row ? rows.toSorted(byPosition) : rows } as Stored;
  if (table === 'habits' && !row) next.habit_logs = next.habit_logs.filter(l => l.habit_id !== key.id);
  return next;
}

/** Inclui ou troca várias linhas; `refs` são removidas. */
export function putMany(s: Stored, table: Collection, rows: Row[], refs: Ref[] = []): Stored {
  const ids = new Set([...rows, ...refs].map(r => r.id));
  return { ...s, [table]: rowsOf(s, table).filter(r => !ids.has(r.id)).concat(rows).sort(byPosition) } as Stored;
}
export const hasId = (table: Table) => KEYS[table].join() === 'id';

export const lastPosition = (rows: { position: number }[]) => rows.reduce((max, r) => Math.max(max, r.position), -1);
const patch = (s: Stored, table: Table, key: Key, change: object) => {
  const row = findRow(s, table, key);
  return row ? put(s, table, key, { ...row, ...change }) : s;
};

/** Resultado esperado de uma operação, para mostrar antes da resposta do servidor. */
export function reduce(s: Stored, op: Op): Stored {
  switch (op.kind) {
    case 'insert': return put(s, op.table, keyOf(op.table, op.row), { ...op.row, version: 0 });
    case 'update': return patch(s, op.table, op.key, op.patch);
    case 'delete': return put(s, op.table, op.key, null);
    case 'insertMany': return putMany(s, op.table, op.rows.map(r => ({ ...r, version: 0 })));
    case 'deleteMany': return putMany(s, op.table, [], op.refs);
    case 'restore': return { ...put(s, 'habits', { id: op.habit.id }, op.habit as unknown as Row), habit_logs: [...s.habit_logs, ...op.logs] };
    case 'reorder': return { ...s, habits: s.habits.map(h => ({ ...h, position: op.ids.indexOf(h.id) })).sort((a, b) => a.position - b.position) };
    case 'complete': {
      const task = s.tasks.find(t => t.id === op.id);
      if (!task) return s;
      const next: Versioned<TaskRow> = { ...task, ...op.next, position: lastPosition(s.tasks) + 1, done: false, next_id: null, extra: {}, version: 0 };
      return put(patch(s, 'tasks', { id: op.id }, { done: true, next_id: op.next.id }), 'tasks', { id: next.id }, next as unknown as Row);
    }
    case 'uncomplete': return put(patch(s, 'tasks', { id: op.id }, { done: false, next_id: null }), 'tasks', { id: op.next.id }, null);
    case 'move': return op.moves.reduce((x, m) => patch(x, 'tasks', { id: m.id }, { date: m.date }), s);
    case 'removeCategory': return put({ ...s, expenses: s.expenses.map(e => e.category_id === op.id ? { ...e, category_id: 'other' } : e) }, 'finance_categories', { id: op.id }, null);
    case 'restoreCategory': {
      const ids = new Set(op.expenses.map(e => e.id));
      return put({ ...s, expenses: s.expenses.map(e => ids.has(e.id) ? { ...e, category_id: op.category.id } : e) }, 'finance_categories', { id: op.category.id }, op.category as unknown as Row);
    }
    case 'batch': return op.ops.reduce(reduce, s);
  }
}
