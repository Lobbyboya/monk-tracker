/* Estado de um perfil: leitura com cache, gravação em fila e desfazer por operação. */
import { ConflictError, OfflineError, type Backend } from './backend';
import type { CategoryRow, HabitRow } from './model';
import { canonical, COLLECTIONS, content, findRow, keyOf, put, putMany, reduce, rowsOf, type Key, type Op, type Row, type Stored, type Table, type Versioned } from './ops';

export interface Cache { read(): Promise<Stored | null>; write(s: Stored): Promise<void> }
/** Monta a operação a partir do estado atual; null quando não há nada a fazer. */
export type Make = (s: Stored) => Op | null;

const LIMIT = 30;
const CONFLICT = 'Isto mudou em outra aba ou aparelho. Os dados foram atualizados.';

export class Store {
  /** null = nada carregado ainda. */
  private confirmed: Stored | null = null;
  private pending: Op[] = [];
  private view: { from: Stored | null; pending: Op[]; data: Stored | null } | null = null;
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
    if (this.view?.from !== this.confirmed || this.view.pending !== this.pending) {
      this.view = { from: this.confirmed, pending: this.pending, data: this.confirmed && this.pending.reduce(reduce, this.confirmed) };
    }
    return this.view.data;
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
    if (!this.online) {
      this.events.notice('Sem internet: os dados estão somente para leitura.');
      this.events.change();
      return Promise.resolve();
    }
    const op = make(this.data!);
    if (!op) return Promise.resolve();
    this.pending = [...this.pending, op];
    this.events.change();
    return this.enqueue(async () => {
      try {
        this.requireOnline();
        this.push(this.undos, await this.execute(op));
        this.redos = [];
        this.events.saved?.();
      } finally {
        this.pending = this.pending.filter(o => o !== op);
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
      // Sem novidades, mantém o mesmo objeto: a tela não precisa ser redesenhada.
      if (canonical(loaded) !== canonical(this.confirmed)) this.confirmed = loaded;
      this.online = true;
      this.error = null;
    } catch (error) {
      if (error instanceof OfflineError) this.online = false;
      else this.error = (error as Error).message;
    }
  }

  /** Grava e devolve a operação inversa, já com as versões novas. */
  private async execute(op: Op): Promise<Op> {
    const before = this.confirmed!, api = this.backend;
    switch (op.kind) {
      case 'insert': {
        const key = keyOf(op.table, op.row), row = await api.insert(op.table, op.row);
        this.confirmed = put(before, op.table, key, row);
        this.passed(op.table, key, op.was ?? 0, row.version);
        return { kind: 'delete', table: op.table, key, version: row.version };
      }
      case 'update': {
        const old = this.require(op.table, op.key), version = this.latest(op.table, op.key, op.version);
        const row = await api.update(op.table, op.key, version, op.patch);
        this.confirmed = put(before, op.table, op.key, row);
        this.passed(op.table, op.key, version, row.version);
        return { ...op, version: row.version, patch: Object.fromEntries(Object.keys(op.patch).map(k => [k, old[k]])) };
      }
      case 'delete': {
        const old = this.require(op.table, op.key), version = this.latest(op.table, op.key, op.version);
        await api.remove(op.table, op.key, version);
        this.confirmed = put(before, op.table, op.key, null);
        if (op.table === 'habits') {
          return { kind: 'restore', habit: old as unknown as Versioned<HabitRow>, logs: before.habit_logs.filter(l => l.habit_id === op.key.id) };
        }
        const { version: _v, created_at: _c, ...row } = old;
        return { kind: 'insert', table: op.table, row, was: version };
      }
      case 'insertMany': {
        const rows = await api.insertMany(op.table, op.rows), was = new Map(op.rows.map((r, i) => [(r as Row).id, op.was?.[i] ?? 0]));
        this.confirmed = putMany(before, op.table, rows);
        const refs = rows.map(r => ({ id: String(r.id), version: r.version }));
        for (const r of refs) this.passed(op.table, { id: r.id }, was.get(r.id)!, r.version);
        return { kind: 'deleteMany', table: op.table, refs };
      }
      case 'deleteMany': {
        const now = new Map(rowsOf(before, op.table).map(r => [r.id, r]));
        const refs = op.refs.map(r => ({ id: r.id, version: this.latest(op.table, { id: r.id }, r.version) }));
        // Confere tudo antes, para não apagar só uma parte.
        if (refs.some(r => now.get(r.id)?.version !== r.version)) throw new ConflictError();
        await api.removeMany(op.table, refs);
        this.confirmed = putMany(before, op.table, [], refs);
        const rows = refs.map(r => { const { version: _v, created_at: _c, ...row } = now.get(r.id)!; return row; });
        return { kind: 'insertMany', table: op.table, rows, was: refs.map(r => r.version) };
      }
      case 'restore': {
        await api.restore(op.habit, op.logs);
        await this.reload(reduce(before, op));
        return { kind: 'delete', table: 'habits', key: { id: op.habit.id }, version: this.require('habits', { id: op.habit.id }).version };
      }
      case 'reorder': {
        await api.reorder(op.ids);
        await this.reload(before);
        return { kind: 'reorder', ids: before.habits.map(h => h.id) };
      }
      case 'complete': {
        const key = { id: op.id }, version = this.latest('tasks', key, op.version), { task, next } = await api.complete(op.id, version, op.next);
        this.confirmed = put(before, 'tasks', key, task);
        this.passed('tasks', key, version, task.version);
        if (!next) return { kind: 'update', table: 'tasks', key, version: task.version, patch: { done: false } };
        this.confirmed = put(this.confirmed, 'tasks', { id: op.next.id }, next);
        this.passed('tasks', { id: op.next.id }, op.was ?? 0, next.version);
        return { kind: 'uncomplete', id: op.id, version: task.version, next: op.next, nextVersion: next.version };
      }
      case 'uncomplete': {
        const key = { id: op.id }, nextKey = { id: op.next.id };
        const version = this.latest('tasks', key, op.version), nextVersion = this.latest('tasks', nextKey, op.nextVersion);
        const task = await api.uncomplete(op.id, version, { id: op.next.id, version: nextVersion });
        this.confirmed = put(put(before, 'tasks', nextKey, null), 'tasks', key, task);
        this.passed('tasks', key, version, task.version);
        return { kind: 'complete', id: op.id, version: task.version, next: op.next, was: nextVersion };
      }
      case 'move': {
        const moves = op.moves.map(m => ({ ...m, version: this.latest('tasks', { id: m.id }, m.version) })), rows = await api.move(moves);
        const back = moves.map(m => {
          const key = { id: m.id }, row = rows.find(r => r.id === m.id)!, old = this.require('tasks', key);
          this.confirmed = put(this.confirmed!, 'tasks', key, row);
          this.passed('tasks', key, m.version, row.version);
          return { id: m.id, version: row.version, date: String(old.date) };
        });
        return { kind: 'move', moves: back };
      }
      case 'removeCategory': {
        const key = { id: op.id }, category = this.require('finance_categories', key) as unknown as Versioned<CategoryRow>;
        const expenses = await api.removeCategory(op.id, this.latest('finance_categories', key, op.version));
        await this.reload(reduce(before, op));
        return { kind: 'restoreCategory', category, expenses };
      }
      case 'restoreCategory': {
        const expenses = op.expenses.map(e => ({ id: e.id, version: this.latest('expenses', { id: e.id }, e.version) }));
        await api.restoreCategory(op.category, expenses);
        await this.reload(reduce(before, op));
        return { kind: 'removeCategory', id: op.category.id, version: this.require('finance_categories', { id: op.category.id }).version };
      }
      case 'batch': {
        const inverses: Op[] = [];
        for (const item of op.ops) inverses.unshift(await this.execute(item));
        return { kind: 'batch', ops: inverses };
      }
    }
  }
  private require(table: Table, key: Key): Row {
    const row = findRow(this.confirmed!, table, key);
    if (!row) throw new ConflictError();
    return row;
  }

  /** Funções do banco que não devolvem as linhas: relê e acompanha a versão nova só do que ficou como o esperado. */
  private async reload(expected: Stored) {
    const after = this.confirmed = await this.backend.load();
    for (const table of COLLECTIONS) {
      const now = new Map(rowsOf(after, table).map(r => [canonical(keyOf(table, r)), r]));
      for (const old of rowsOf(expected, table)) {
        const key = keyOf(table, old), row = now.get(canonical(key));
        if (row && row.version !== old.version && content(row) === content(old)) this.passed(table, key, old.version, row.version);
      }
    }
  }

  /* Mudanças desta aba não invalidam o que ela já tinha descrito (fila, histórico, formulário aberto).
     As de outros aparelhos não passam por aqui, e o banco recusa a versão antiga. */
  private trail = new Map<string, number>();
  private passed(table: Table, key: Key, from: number, to: number) { this.trail.set(`${table}${canonical(key)}${from}`, to); }
  private latest(table: Table, key: Key, version: number): number {
    for (let next; (next = this.trail.get(`${table}${canonical(key)}${version}`)) !== undefined;) version = next;
    return version;
  }
}
