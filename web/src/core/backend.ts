import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { toSnapshot } from './legacy';
import type { HabitLogRow, HabitRow } from './model';
import { findRow, keyOf, put, reduce, type AnyRow, type Key, type Rows, type Stored, type Table, type Versioned } from './ops';

/** O registro mudou ou sumiu desde a última leitura. */
export class ConflictError extends Error {}
export class OfflineError extends Error {}

export interface Backend {
  load(): Promise<Stored>;
  create(name: string): Promise<void>;
  insert(table: Table, row: Rows[Table]): Promise<AnyRow>;
  update(table: Table, key: Key, version: number, patch: object): Promise<AnyRow>;
  remove(table: Table, key: Key, version: number): Promise<void>;
  restore(habit: HabitRow, logs: HabitLogRow[]): Promise<void>;
  reorder(ids: string[]): Promise<void>;
}

/* PT409: funções do banco. 23505 e 23503: a linha já existe, ou o hábito dela foi apagado. */
const CONFLICTS = ['PT409', '23505', '23503'];

async function run<T>(request: () => PromiseLike<{ data: T; error: PostgrestError | null; status: number }>): Promise<T> {
  // Sem rede, falha na hora em vez de esperar a renovação da sessão.
  if (globalThis.navigator?.onLine === false) throw new OfflineError();
  const reply = await request();
  if (!reply.error) return reply.data;
  if (reply.status === 0) throw new OfflineError(reply.error.message);
  if (CONFLICTS.includes(reply.error.code)) throw new ConflictError(reply.error.message);
  throw new Error(reply.error.message);
}

export class RemoteBackend implements Backend {
  constructor(private client: Pick<SupabaseClient, 'from' | 'rpc'>) {}

  async load() { return await run(() => this.client.rpc('get_profile')) as Stored; }
  async create(name: string) { await run(() => this.client.rpc('import_profile', { p: toSnapshot({ name }).snapshot })); }
  async insert(table: Table, row: object) { return this.row(await run(() => this.client.from(table).insert(row).select())); }
  async update(table: Table, key: Key, version: number, patch: object) {
    return this.row(await run(() => this.client.from(table).update(patch).match(key).eq('version', version).select()));
  }
  async remove(table: Table, key: Key, version: number) {
    this.row(await run(() => this.client.from(table).delete().match(key).eq('version', version).select()));
  }
  async restore(habit: HabitRow, logs: HabitLogRow[]) {
    // Só acrescenta o que falta, em uma transação; o perfil existente não é alterado.
    const { profile } = toSnapshot({ name: '' }).snapshot;
    await run(() => this.client.rpc('import_profile', { p: { profile, habits: [habit], habit_logs: logs } }));
  }
  async reorder(ids: string[]) { await run(() => this.client.rpc('reorder', { p_table: 'habits', p_ids: ids })); }

  private row(rows: unknown): AnyRow {
    const [row] = rows as (AnyRow & { user_id?: string })[];
    if (!row) throw new ConflictError();
    const { user_id: _, ...rest } = row;
    return rest as AnyRow;
  }
}

/** Perfil de demonstração: mesmas regras de versão, sem servidor. */
export class DemoBackend implements Backend {
  constructor(private state: Stored, private save: (s: Stored) => void = () => {}) {}
  private version = Date.now();

  async load() { return structuredClone(this.state); }
  async create() {}
  async insert(table: Table, row: Rows[Table]) {
    const key = keyOf(table, row);
    if (findRow(this.state, table, key)) throw new ConflictError();
    return this.write(table, key, row);
  }
  async update(table: Table, key: Key, version: number, patch: object) { return this.write(table, key, { ...this.current(table, key, version), ...patch }); }
  async remove(table: Table, key: Key, version: number) {
    this.current(table, key, version);
    this.commit(put(this.state, table, key, null));
  }
  async restore(habit: HabitRow, logs: HabitLogRow[]) {
    const stamp = <T extends object>(row: T): Versioned<T> => ({ ...row, version: ++this.version });
    this.commit(reduce(this.state, { kind: 'restore', habit: stamp(habit), logs: logs.map(stamp) }));
  }
  async reorder(ids: string[]) {
    if ([...ids].sort().join() !== this.state.habits.map(h => h.id).sort().join()) throw new ConflictError();
    this.commit(reduce(this.state, { kind: 'reorder', ids }));
  }

  private current(table: Table, key: Key, version: number) {
    const row = findRow(this.state, table, key);
    if (row?.version !== version) throw new ConflictError();
    return row;
  }
  private write(table: Table, key: Key, row: object) {
    const next = structuredClone({ ...row, version: ++this.version }) as AnyRow;
    this.commit(put(this.state, table, key, next));
    return next;
  }
  private commit(s: Stored) { this.state = s; this.save(s); }
}
