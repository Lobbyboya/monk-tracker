/* Compara o perfil editado pela tela com o que ela recebeu e descreve a mudança como operações.
   As versões vêm do que a tela mostrava: se outro aparelho mudou o registro, o banco recusa. */
import type { Snapshot, TaskRow } from './model';
import { canonical, COLLECTIONS, hasId, keyOf, lastPosition, rowsOf, type Collection, type Op, type Row, type Stored, type Table } from './ops';

const IGNORED = ['position', 'version', 'created_at'];

function change(table: Table, old: Row, now: Row): Op | null {
  const patch = Object.fromEntries(Object.entries(now).filter(([k, v]) => !IGNORED.includes(k) && canonical(v) !== canonical(old[k])));
  return Object.keys(patch).length ? { kind: 'update', table, key: keyOf(table, old), version: old.version, patch } : null;
}

export function diff(base: Stored, next: Snapshot): Op | null {
  const ops: Op[] = [];
  const profile = base.profile && change('profiles', base.profile as unknown as Row, next.profile as unknown as Row);
  if (profile) ops.push(profile);
  // Os hábitos têm operações próprias, em features/habits.
  for (const table of COLLECTIONS) if (table !== 'habits' && table !== 'habit_logs') ops.push(...collection(table, base, next));
  const all = bulk(moves(categories(completions(ops, base), base)));
  return all.length > 1 ? { kind: 'batch', ops: all } : all[0] ?? null;
}

function collection(table: Collection, base: Stored, next: Snapshot): Op[] {
  const id = (row: Row) => canonical(keyOf(table, row));
  const old = new Map(rowsOf(base, table).map(r => [id(r), r])), rows = next[table] as unknown as Row[];
  const changed: Op[] = [], added: Op[] = [];
  // Itens novos entram no começo ou no fim, como a tela os colocou, sem renumerar os outros.
  const firstOld = rows.findIndex(r => old.has(id(r)));
  const positions = rowsOf(base, table) as unknown as { position: number }[];
  let last = lastPosition(positions);
  const first = positions.reduce((min, r) => Math.min(min, r.position), 0);
  rows.forEach((row, i) => {
    const before = old.get(id(row));
    if (before) {
      old.delete(id(row));
      const op = change(table, before, row);
      if (op) changed.push(op);
    } else {
      added.push({ kind: 'insert', table, row: !('position' in row) ? row : { ...row, position: i < firstOld ? first - firstOld + i : ++last } });
    }
  });
  const removed = [...old.values()].map((r): Op => ({ kind: 'delete', table: table, key: keyOf(table, r), version: r.version }));
  return [...removed, ...changed, ...added];
}

/** Concluir uma tarefa que se repete cria a próxima na mesma transação. */
function completions(ops: Op[], base: Stored): Op[] {
  let rest = ops;
  for (const op of ops) {
    if (op.kind !== 'update' || op.table !== 'tasks') continue;
    const patch = op.patch as Partial<TaskRow>;
    const created = patch.done && patch.next_id ? rest.find(o => o.kind === 'insert' && o.table === 'tasks' && (o.row as TaskRow).id === patch.next_id) : undefined;
    if (created?.kind !== 'insert' || !base.tasks.some(t => t.id === op.key.id)) continue;
    const { id, date, repeat_day } = created.row as TaskRow;
    rest = rest.filter(o => o !== op && o !== created).concat({ kind: 'complete', id: op.key.id!, version: op.version, next: { id, date, repeat_day } });
  }
  return rest;
}
/** Excluir uma categoria move os gastos dela na mesma transação. */
function categories(ops: Op[], base: Stored): Op[] {
  return ops.flatMap((op): Op[] => {
    if (op.kind === 'delete' && op.table === 'finance_categories') return [{ kind: 'removeCategory', id: op.key.id!, version: op.version }];
    if (op.kind === 'update' && op.table === 'expenses' && (op.patch as { category_id?: string }).category_id === 'other') {
      const from = base.expenses.find(e => e.id === op.key.id)?.category_id;
      if (ops.some(o => o.kind === 'delete' && o.table === 'finance_categories' && o.key.id === from)) return [];
    }
    return [op];
  });
}
/** Uma importação grava tudo junto, em vez de um pedido por linha. */
const BULK = 10;
function bulk(ops: Op[]): Op[] {
  const groups = Map.groupBy(ops, op => op.kind === 'insert' && hasId(op.table) ? op.table : null);
  // O lote fica no lugar da primeira linha dele; a ordem entre as tabelas não muda.
  return ops.flatMap((op): Op[] => {
    const group = op.kind === 'insert' ? groups.get(op.table) : undefined;
    if (op.kind !== 'insert' || !group || group.length < BULK) return [op];
    return group[0] === op ? [{ kind: 'insertMany', table: op.table, rows: group.map(o => (o as typeof op).row) }] : [];
  });
}
/** Várias tarefas mudando só de data: todas ou nenhuma. */
function moves(ops: Op[]): Op[] {
  if (ops.length < 2 || !ops.every(o => o.kind === 'update' && o.table === 'tasks' && Object.keys(o.patch).join() === 'date')) return ops;
  return [{ kind: 'move', moves: ops.map(o => { const u = o as Extract<Op, { kind: 'update' }>; return { id: u.key.id!, version: u.version, date: (u.patch as TaskRow).date }; }) }];
}
