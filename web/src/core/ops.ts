/* Operações como dados: a mesma descrição serve para a tela, o servidor e o desfazer. */
import type { HabitLogRow, HabitRow, ProfileRow, Snapshot } from './model';

export type Versioned<T> = T & { version: number };
export type Stored = { profile: Versioned<ProfileRow> | null }
  & { [K in Exclude<keyof Snapshot, 'profile'>]: Versioned<Snapshot[K][number]>[] };

/** Tabelas que a interface já grava. */
export interface Rows { habits: HabitRow; habit_logs: HabitLogRow }
export type Table = keyof Rows;
export type Key = { [column: string]: string };
export type AnyRow = Versioned<HabitRow> | Versioned<HabitLogRow>;

export type Op =
  // `was` é a versão que a linha tinha antes de ser apagada.
  | { [T in Table]: { kind: 'insert'; table: T; row: Rows[T]; was?: number } }[Table]
  | { [T in Table]: { kind: 'update'; table: T; key: Key; version: number; patch: Partial<Rows[T]> } }[Table]
  | { kind: 'delete'; table: Table; key: Key; version: number }
  | { kind: 'restore'; habit: Versioned<HabitRow>; logs: Versioned<HabitLogRow>[] }
  | { kind: 'reorder'; ids: string[] }
  | { kind: 'batch'; ops: Op[] };

export function keyOf(table: Table, row: AnyRow | Rows[Table]): Key {
  return table === 'habits' ? { id: (row as HabitRow).id } : { habit_id: (row as HabitLogRow).habit_id, day: (row as HabitLogRow).day };
}
export const matches = (row: object, key: Key) => Object.entries(key).every(([k, v]) => (row as { [c: string]: unknown })[k] === v);
export const findRow = (s: Stored, table: Table, key: Key): AnyRow | undefined => (s[table] as AnyRow[]).find(r => matches(r, key));

const byPosition = (a: HabitRow, b: HabitRow) => a.position - b.position || (a.id < b.id ? -1 : 1);

/** Troca, inclui ou (com row nulo) remove uma linha. */
export function put(s: Stored, table: Table, key: Key, row: AnyRow | null): Stored {
  const rest = (s[table] as AnyRow[]).filter(r => !matches(r, key));
  const next = { ...s, [table]: row ? [...rest, row] : rest };
  if (table === 'habits') {
    next.habits.sort(byPosition);
    if (!row) next.habit_logs = next.habit_logs.filter(l => l.habit_id !== key.id);
  }
  return next;
}

/** Resultado esperado de uma operação, para mostrar antes da resposta do servidor. */
export function reduce(s: Stored, op: Op): Stored {
  switch (op.kind) {
    case 'insert': return put(s, op.table, keyOf(op.table, op.row), { ...op.row, version: 0 } as AnyRow);
    case 'update': {
      const row = findRow(s, op.table, op.key);
      return row ? put(s, op.table, op.key, { ...row, ...op.patch } as AnyRow) : s;
    }
    case 'delete': return put(s, op.table, op.key, null);
    case 'restore': return { ...s, habits: [...s.habits, op.habit].sort(byPosition), habit_logs: [...s.habit_logs, ...op.logs] };
    case 'reorder': return { ...s, habits: s.habits.map(h => ({ ...h, position: op.ids.indexOf(h.id) })).sort(byPosition) };
    case 'batch': return op.ops.reduce(reduce, s);
  }
}
