import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { toSnapshot } from './legacy';
import type { CategoryRow, HabitLogRow, HabitRow } from './model';
import { findRow, keyOf, put, putMany, reduce, type Collection, type Key, type Move, type Next, type Op, type Ref, type Row, type Stored, type Table } from './ops';

/** O registro mudou ou sumiu desde a última leitura. */
export class ConflictError extends Error {}
export class OfflineError extends Error {}

export interface Backend {
  load(): Promise<Stored>;
  create(name: string): Promise<void>;
  insert(table: Collection, row: object): Promise<Row>;
  update(table: Table, key: Key, version: number, patch: object): Promise<Row>;
  remove(table: Collection, key: Key, version: number): Promise<void>;
  insertMany(table: Collection, rows: object[]): Promise<Row[]>;
  removeMany(table: Collection, refs: Ref[]): Promise<void>;
  restore(habit: HabitRow, logs: HabitLogRow[]): Promise<void>;
  reorder(ids: string[]): Promise<void>;
  /** `next` volta nulo quando a tarefa já tinha uma sucessora. */
  complete(id: string, version: number, next: Next): Promise<{ task: Row; next: Row | null }>;
  uncomplete(id: string, version: number, next: Ref): Promise<Row>;
  move(moves: Move[]): Promise<Row[]>;
  removeCategory(id: string, version: number): Promise<Ref[]>;
  restoreCategory(category: CategoryRow, expenses: Ref[]): Promise<void>;
}

/* PT409: funções do banco. 23505 e 23503: a linha já existe, ou aquela de que ela depende foi apagada. */
const CONFLICTS = ['PT409', '23505', '23503'];

export class RemoteBackend implements Backend {
  constructor(private client: Pick<SupabaseClient, 'from' | 'rpc'>) {}

  async load() { return await this.rpc('get_profile') as Stored; }
  async create(name: string) { await this.rpc('import_profile', { p: toSnapshot({ name }).snapshot }); }
  async insert(table: Collection, row: object) { return only(await this.run(() => this.client.from(table).insert(row).select())); }
  async update(table: Table, key: Key, version: number, patch: object) {
    return only(await this.run(() => this.client.from(table).update(patch).match(key).eq('version', version).select()));
  }
  async remove(table: Collection, key: Key, version: number) {
    only(await this.run(() => this.client.from(table).delete().match(key).eq('version', version).select()));
  }
  async insertMany(table: Collection, rows: object[]) {
    const saved: Row[] = [];
    for (const part of chunks(rows, 500)) saved.push(...(await this.run(() => this.client.from(table).insert(part).select()) as Row[]).map(clean));
    return saved;
  }
  async removeMany(table: Collection, refs: Ref[]) {
    for (const part of chunks(refs, 100)) {
      // Cada gravação tem uma versão única no banco: as duas listas só coincidem na linha certa.
      const gone = await this.run(() => this.client.from(table).delete().in('id', part.map(r => r.id)).in('version', part.map(r => r.version)).select('id')) as Row[];
      if (gone.length !== part.length) throw new ConflictError();
    }
  }
  async restore(habit: HabitRow, logs: HabitLogRow[]) {
    // Só acrescenta o que falta, em uma transação; o perfil existente não é alterado.
    const { profile } = toSnapshot({ name: '' }).snapshot;
    await this.rpc('import_profile', { p: { profile, habits: [habit], habit_logs: logs } });
  }
  async reorder(ids: string[]) { await this.rpc('reorder', { p_table: 'habits', p_ids: ids }); }
  async complete(id: string, version: number, next: Next) {
    return await this.rpc('complete_task', { p_id: id, p_version: version, p_next: next }) as { task: Row; next: Row | null };
  }
  async uncomplete(id: string, version: number, next: Ref) {
    return await this.rpc('undo_complete_task', { p_id: id, p_version: version, p_next_version: next.version }) as Row;
  }
  async move(moves: Move[]) { return await this.rpc('move_tasks', { p_moves: moves }) as Row[]; }
  async removeCategory(id: string, version: number) {
    return (await this.rpc('delete_category', { p_id: id, p_version: version }) as { expenses: Ref[] }).expenses;
  }
  async restoreCategory(category: CategoryRow, expenses: Ref[]) { await this.rpc('restore_category', { p_category: category, p_expenses: expenses }); }

  private rpc(name: string, args?: object): Promise<unknown> { return this.run(() => this.client.rpc(name, args)); }
  private async run<T>(request: () => PromiseLike<{ data: T; error: PostgrestError | null; status: number }>): Promise<T> {
    // Sem rede, falha na hora em vez de esperar a renovação da sessão.
    if (globalThis.navigator?.onLine === false) throw new OfflineError();
    const reply = await request();
    if (!reply.error) return reply.data;
    if (reply.status === 0) throw new OfflineError(reply.error.message);
    if (CONFLICTS.includes(reply.error.code)) throw new ConflictError(reply.error.message);
    throw new Error(reply.error.message);
  }
}
function only(rows: unknown): Row {
  const [row] = rows as Row[];
  if (!row) throw new ConflictError();
  return clean(row);
}
function clean({ user_id: _u, system: _s, ...row }: Row): Row { return row; }
const chunks = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

/** Perfil de demonstração: mesmas regras de versão, sem servidor. */
export class DemoBackend implements Backend {
  constructor(private state: Stored, private save: (s: Stored) => void = () => {}) {}
  private version = Date.now();

  async load() { return structuredClone(this.state); }
  async create() {}
  async insert(table: Collection, row: object) {
    if (findRow(this.state, table, keyOf(table, row))) throw new ConflictError();
    return this.write(table, row);
  }
  async update(table: Table, key: Key, version: number, patch: object) { return this.write(table, { ...this.current(table, key, version), ...patch }); }
  async remove(table: Collection, key: Key, version: number) {
    this.current(table, key, version);
    this.commit(put(this.state, table, key, null));
  }
  async insertMany(table: Collection, rows: object[]) {
    if (rows.some(r => findRow(this.state, table, keyOf(table, r)))) throw new ConflictError();
    const saved = structuredClone(rows).map(r => ({ ...r, version: ++this.version }) as Row);
    this.commit(putMany(this.state, table, saved));
    return saved;
  }
  async removeMany(table: Collection, refs: Ref[]) {
    for (const r of refs) this.current(table, { id: r.id }, r.version);
    this.commit(putMany(this.state, table, [], refs));
  }
  async restore(habit: HabitRow, logs: HabitLogRow[]) {
    this.write('habits', habit);
    for (const log of logs) this.write('habit_logs', log);
  }
  async reorder(ids: string[]) {
    if (ids.toSorted().join() !== this.state.habits.map(h => h.id).sort().join()) throw new ConflictError();
    this.commit(reduce(this.state, { kind: 'reorder', ids }));
  }
  async complete(id: string, version: number, next: Next) {
    const task = this.current('tasks', { id }, version);
    if (task.next_id) return { task: this.write('tasks', { ...task, done: true }), next: null };
    const after = this.apply({ kind: 'complete', id, version, next });
    return { task: this.write('tasks', findRow(after, 'tasks', { id })!), next: this.write('tasks', findRow(after, 'tasks', { id: next.id })!) };
  }
  async uncomplete(id: string, version: number, next: Ref) {
    this.current('tasks', { id }, version);
    this.current('tasks', { id: next.id }, next.version);
    const after = this.apply({ kind: 'uncomplete', id, version, next: { id: next.id, date: '', repeat_day: null }, nextVersion: next.version });
    return this.write('tasks', findRow(after, 'tasks', { id })!);
  }
  async move(moves: Move[]) {
    const rows = moves.map(m => this.current('tasks', { id: m.id }, m.version));
    return rows.map((row, i) => this.write('tasks', { ...row, date: moves[i]!.date }));
  }
  async removeCategory(id: string, version: number) {
    this.current('finance_categories', { id }, version);
    const ids = this.state.expenses.filter(e => e.category_id === id).map(e => e.id), after = this.apply({ kind: 'removeCategory', id, version });
    return ids.map(x => this.write('expenses', findRow(after, 'expenses', { id: x })!) as unknown as Ref);
  }
  async restoreCategory(category: CategoryRow, expenses: Ref[]) {
    const rows = expenses.map(e => this.current('expenses', { id: e.id }, e.version));
    this.write('finance_categories', category);
    for (const row of rows) this.write('expenses', { ...row, category_id: category.id });
  }

  private current(table: Table, key: Key, version: number): Row {
    const row = findRow(this.state, table, key);
    if (row?.version !== version) throw new ConflictError();
    return row;
  }
  private write(table: Table, row: object): Row {
    const next = structuredClone({ ...row, version: ++this.version }) as Row;
    this.commit(put(this.state, table, keyOf(table, row), next));
    return next;
  }
  private apply(op: Op) { this.commit(reduce(this.state, op)); return this.state; }
  private commit(s: Stored) { this.state = s; this.save(s); }
}
