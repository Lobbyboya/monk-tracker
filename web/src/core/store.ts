/* Estado de um perfil: leitura com cache, gravação em fila e desfazer por operação. */
import { ConflictError, OfflineError, type Backend } from './backend';
import type { HabitLogRow, HabitRow } from './model';
import { findRow, keyOf, put, reduce, type AnyRow, type Key, type Op, type Stored, type Table, type Versioned } from './ops';

export interface Cache { read(): Promise<Stored | null>; write(s: Stored): Promise<void> }
/** Monta a operação a partir do estado atual; null quando não há nada a fazer. */
export type Make = (s: Stored) => Op | null;

const LIMIT = 30;
const CONFLICT = 'Isto mudou em outra aba ou aparelho. Os dados foram atualizados.';

export class Store {
  /** null = nada carregado ainda. */
  private confirmed: Stored | null = null;
  private pending: Make[] = [];
  private undos: Op[] = [];
  private redos: Op[] = [];
  private queue: Promise<void> = Promise.resolve();
  private refreshing = false;
  private disposed = false;
  online = true;
  /** Falha de leitura que não é falta de internet. */
  error: string | null = null;

  constructor(private backend: Backend, private events: { change(): void; notice(message: string): void; saved?(): void }, private cache?: Cache) {}

  async start() {
    const cached = await this.cache?.read().catch(() => null);
    if (cached && !this.confirmed && !this.disposed) { this.confirmed = cached; this.events.change(); }
    await this.refresh();
  }
  dispose() { this.disposed = true; }

  /** O que a tela mostra: o confirmado mais as gravações em andamento. */
  get data(): Stored | null {
    return this.confirmed && this.pending.reduce((s, make) => {
      const op = make(s);
      return op ? reduce(s, op) : s;
    }, this.confirmed);
  }
  get canUndo() { return this.undos.length > 0; }
  get canRedo() { return this.redos.length > 0; }

  refresh(): Promise<void> {
    if (this.refreshing) return this.queue;
    this.refreshing = true;
    return this.enqueue(async () => { this.refreshing = false; await this.load(); });
  }

  dispatch(make: Make): Promise<void> {
    if (!this.confirmed) return Promise.resolve();
    if (!this.online) { this.events.notice('Sem internet: os dados estão somente para leitura.'); return Promise.resolve(); }
    this.pending.push(make);
    this.events.change();
    return this.enqueue(async () => {
      try {
        this.requireOnline();
        const op = make(this.confirmed!);
        if (!op) return;
        this.push(this.undos, await this.execute(op));
        this.redos = [];
        this.events.saved?.();
      } finally {
        this.pending.splice(this.pending.indexOf(make), 1);
      }
    });
  }

  undo() { return this.travel(this.undos, this.redos, 'Alteração desfeita', 'Nada a desfazer'); }
  redo() { return this.travel(this.redos, this.undos, 'Alteração refeita', 'Nada a refazer'); }

  private travel(from: Op[], to: Op[], done: string, empty: string) {
    return this.enqueue(async () => {
      this.requireOnline();
      const op = from.at(-1);
      if (!op) return this.events.notice(empty);
      try {
        const inverse = await this.execute(op);
        from.splice(from.indexOf(op), 1);
        this.push(to, inverse);
      } catch (error) {
        // Outro aparelho mexeu no registro: esta alteração não pode mais ser desfeita.
        if (error instanceof ConflictError) from.splice(from.indexOf(op), 1);
        throw error;
      }
      this.events.notice(done);
      this.events.saved?.();
    });
  }
  private push(stack: Op[], op: Op) {
    stack.push(op);
    if (stack.length > LIMIT) stack.shift();
  }
  private requireOnline() { if (!this.online) throw new OfflineError(); }

  /** Uma operação por vez; depois de um erro, volta ao que está no servidor. */
  private enqueue(task: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(async () => {
      if (this.disposed) return;
      try {
        await task();
      } catch (error) {
        if (this.disposed) return;
        if (error instanceof OfflineError) this.online = false;
        this.events.notice(error instanceof ConflictError ? CONFLICT
          : error instanceof OfflineError ? 'Sem internet: a alteração não foi salva.' : `Não foi possível salvar. ${(error as Error).message}`);
        if (this.online) await this.load();
      }
      if (this.disposed) return;
      this.events.change();
      if (this.confirmed) await this.cache?.write(this.confirmed).catch(() => {});
    });
    return this.queue;
  }

  private async load() {
    try {
      const loaded = await this.backend.load();
      if (this.disposed) return;
      this.confirmed = loaded;
      this.online = true;
      this.error = null;
    } catch (error) {
      if (error instanceof OfflineError) this.online = false;
      else this.error = (error as Error).message;
    }
  }

  /** Grava e devolve a operação inversa, já com as versões novas. */
  private async execute(op: Op): Promise<Op> {
    const before = this.confirmed!;
    switch (op.kind) {
      case 'insert': {
        const key = keyOf(op.table, op.row);
        const row = await this.backend.insert(op.table, op.row);
        this.confirmed = put(before, op.table, key, row);
        if (op.was !== undefined) this.remap(op.table, key, op.was, row.version);
        return { kind: 'delete', table: op.table, key, version: row.version };
      }
      case 'update': {
        const old = findRow(before, op.table, op.key);
        if (!old) throw new ConflictError();
        const row = await this.backend.update(op.table, op.key, op.version, op.patch);
        this.confirmed = put(before, op.table, op.key, row);
        this.remap(op.table, op.key, op.version, row.version);
        const patch = Object.fromEntries(Object.keys(op.patch).map(k => [k, old[k as keyof AnyRow]]));
        return { ...op, version: row.version, patch } as Op;
      }
      case 'delete': {
        const old = findRow(before, op.table, op.key);
        if (!old) throw new ConflictError();
        await this.backend.remove(op.table, op.key, op.version);
        this.confirmed = put(before, op.table, op.key, null);
        if (op.table === 'habits') {
          return { kind: 'restore', habit: old as Versioned<HabitRow>, logs: before.habit_logs.filter(l => l.habit_id === op.key.id) };
        }
        const { version, ...row } = old as Versioned<HabitLogRow>;
        return { kind: 'insert', table: 'habit_logs', row, was: version };
      }
      case 'restore': {
        await this.backend.restore(op.habit, op.logs);
        const after = this.confirmed = await this.backend.load();
        const habit = after.habits.find(h => h.id === op.habit.id);
        if (!habit) throw new ConflictError();
        this.follow('habits', [op.habit], after);
        this.follow('habit_logs', op.logs, after);
        return { kind: 'delete', table: 'habits', key: { id: habit.id }, version: habit.version };
      }
      case 'reorder': {
        await this.backend.reorder(op.ids);
        const after = this.confirmed = await this.backend.load();
        this.follow('habits', before.habits, after);
        return { kind: 'reorder', ids: before.habits.map(h => h.id) };
      }
      case 'batch': {
        const inverses: Op[] = [];
        for (const item of op.ops) inverses.unshift(await this.execute(item));
        return { kind: 'batch', ops: inverses };
      }
    }
  }

  /** Depois de reordenar ou restaurar: acompanha a versão nova só do que não mudou de conteúdo. */
  private follow(table: Table, rows: AnyRow[], after: Stored) {
    const content = ({ version: _v, position: _p, created_at: _c, ...rest }: any) => JSON.stringify(Object.entries(rest).sort(([a], [b]) => a < b ? -1 : 1));
    for (const old of rows) {
      const key = keyOf(table, old), now = findRow(after, table, key);
      if (now && now.version !== old.version && content(now) === content(old)) this.remap(table, key, old.version, now.version);
    }
  }
  /** Mudanças desta aba não invalidam o histórico dela; as de outros aparelhos, sim. */
  private remap(table: Table, key: Key, from: number, to: number) {
    const same = (a: Key) => JSON.stringify(a) === JSON.stringify(key);
    const visit = (op: Op): Op => op.kind === 'batch' ? { ...op, ops: op.ops.map(visit) }
      : (op.kind === 'update' || op.kind === 'delete') && op.table === table && op.version === from && same(op.key) ? { ...op, version: to } : op;
    for (const stack of [this.undos, this.redos]) stack.forEach((op, i) => { stack[i] = visit(op); });
  }
}
