/* O armazenamento do app contra a API de dados de verdade. */
import { createClient } from '@supabase/supabase-js';
import { createHmac, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, expect, inject, test, vi } from 'vitest';
import { RemoteBackend } from '../../web/src/core/backend';
import { diff } from '../../web/src/core/diff';
import { profile } from '../../web/src/core/fixture';
import { toLegacy, toSnapshot } from '../../web/src/core/legacy';
import type { Snapshot } from '../../web/src/core/model';
import { canonical } from '../../web/src/core/ops';
import { Store } from '../../web/src/core/store';
import { archiveHabit, createHabit, deleteHabit, editHabit, moveHabit, setCount, toggle, type HabitForm } from '../../web/src/features/habits/logic';

const T = '2026-12-25';
const form: HabitForm = { name: 'Água <b>', emoji: '💧', color: '#396ee6', target: 3, unit: 'copos', schedule: { type: 'weekdays', days: [1, 5] } };
let admin: Client;
beforeAll(async () => { admin = new Client(inject('databaseUrl')); await admin.connect(); });
afterAll(() => admin.end());

function backendFor(user: string, wrap: typeof fetch = fetch) {
  const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: user, role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 600 })}`;
  const token = `${body}.${createHmac('sha256', inject('jwtSecret')).update(body).digest('base64url')}`;
  return new RemoteBackend(createClient(inject('apiUrl'), 'chave', {
    accessToken: async () => token,
    global: { fetch: (url, init) => wrap(String(url).replace('/rest/v1', ''), init) }
  }));
}
async function openStore(user: string, wrap?: typeof fetch) {
  const notice = vi.fn(), store = new Store(backendFor(user, wrap), { change() {}, notice });
  await store.start();
  return { store, notice };
}
const content = (s: Store) => canonical([s.data!.habits, s.data!.habit_logs].map(rows => rows.map(({ version: _v, created_at: _c, ...row }: any) => canonical(row)).sort()));
/** O perfil como a tela vê, sem a ordem em que os registros por dia chegaram. */
const legacy = (s: Store): any => toLegacy(s.data as Snapshot);
/** Altera uma cópia do perfil e grava a diferença, como fazem as telas. */
function edit(store: Store, change: (db: any) => void) {
  const base = store.data!, db = legacy(store);
  change(db);
  return store.dispatch(() => diff(base, toSnapshot(db).snapshot));
}

let user = '', app: Awaited<ReturnType<typeof openStore>>;
beforeEach(async () => {
  user = randomUUID();
  await admin.query('insert into auth.users values ($1)', [user]);
  await backendFor(user).create('Renan');
  app = await openStore(user);
  await app.store.dispatch(s => createHabit(s, 'a', T, form));
  await app.store.dispatch(s => createHabit(s, 'b', T, { ...form, name: 'Ler', schedule: null }));
});

test('primeiro acesso cria o perfil com as categorias do sistema', () => {
  expect(app.store.data!.profile).toMatchObject({ name: 'Renan', finance_budget: null });
  expect(app.store.data!.finance_categories).toHaveLength(4);
});

test('cada operação grava, desfaz e refaz igual ao servidor', async () => {
  const { store, notice } = app;
  const steps = [
    () => store.dispatch(s => setCount(s, 'a', T, T, toggle)),
    () => store.dispatch(s => setCount(s, 'a', T, T, toggle)),
    () => store.dispatch(s => setCount(s, 'a', '2026-12-01', T, toggle)),
    () => store.dispatch(s => editHabit(s, 'a', T, { ...form, target: 1, schedule: null })),
    () => store.dispatch(s => moveHabit(s, 'a', 1)),
    () => store.dispatch(s => archiveHabit(s, 'b', T)),
    () => store.dispatch(s => setCount(s, 'a', T, T, () => 0)),
    () => store.dispatch(s => deleteHabit(s, 'a'))
  ];
  const states = [content(store)];
  for (const step of steps) {
    await step();
    states.push(content(store));
    expect(content((await openStore(user)).store)).toBe(states.at(-1));
  }
  expect(new Set(states).size).toBe(steps.length + 1);
  for (let round = 0; round < 2; round++) {
    for (const expected of states.slice(0, -1).reverse()) { await store.undo(); expect(content(store)).toBe(expected); }
    for (const expected of states.slice(1)) { await store.redo(); expect(content(store)).toBe(expected); }
  }
  expect(notice.mock.calls.flat().filter(m => !/^Alteração (desfeita|refeita)$/.test(m))).toEqual([]);
});

test('cliques rápidos somam sem conflito', async () => {
  const { store, notice } = app;
  await Promise.all([1, 2, 3].map(() => store.dispatch(s => setCount(s, 'a', T, T, n => n + 1))));
  expect(store.data!.habit_logs).toMatchObject([{ n: 3, g: 3 }]);
  expect(notice).not.toHaveBeenCalled();
});

test('aba desatualizada é avisada, recarrega e não sobrescreve', async () => {
  const other = await openStore(user);
  await other.store.dispatch(s => editHabit(s, 'a', T, { ...form, name: 'Outra aba' }));
  await app.store.dispatch(s => editHabit(s, 'a', T, { ...form, name: 'Antiga' }));
  expect(app.notice).toHaveBeenCalledWith(expect.stringContaining('mudou em outra aba'));
  expect(app.store.data!.habits[0]!.name).toBe('Outra aba');
});

test('desfazer é recusado quando o registro mudou em outro aparelho', async () => {
  await app.store.dispatch(s => archiveHabit(s, 'a', T));
  const other = await openStore(user);
  await other.store.dispatch(s => editHabit(s, 'a', T, { ...form, name: 'Outro aparelho' }));
  await app.store.undo();
  expect(app.notice).toHaveBeenCalledWith(expect.stringContaining('mudou em outra aba'));
  expect(app.store.data!.habits[0]).toMatchObject({ name: 'Outro aparelho', archived: T });
});

test('sem internet não grava, mostra o que estava salvo e se recupera', async () => {
  let down = false;
  const { store, notice } = await openStore(user, (...args) => down ? Promise.reject(new TypeError('Failed to fetch')) : fetch(...args));
  const before = content(store);
  down = true;
  await store.dispatch(s => archiveHabit(s, 'a', T));
  expect(store.online).toBe(false);
  expect(content(store)).toBe(before);
  await store.dispatch(s => archiveHabit(s, 'a', T));
  expect(notice).toHaveBeenLastCalledWith(expect.stringContaining('somente para leitura'));
  down = false;
  await store.refresh();
  expect(store.online).toBe(true);
  await store.dispatch(s => archiveHabit(s, 'a', T));
  expect(store.data!.habits[0]!.archived).toBe(T);
});

test('respostas atrasadas de uma conta fechada são ignoradas', async () => {
  const change = vi.fn(), cache = { read: async () => null, write: vi.fn(async () => {}) };
  const store = new Store(backendFor(user), { change, notice() {} }, cache), started = store.start();
  store.dispose();
  await started;
  expect(change).not.toHaveBeenCalled();
  expect(cache.write).not.toHaveBeenCalled();
});

test('cada alteração das telas grava, desfaz e refaz igual ao servidor', async () => {
  await admin.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
  await admin.query('select public.import_profile($1, true)', [JSON.stringify(toSnapshot(profile()).snapshot)]);
  const { store, notice } = await openStore(user);
  expect(legacy(store)).toEqual(profile());
  const steps: ((db: any) => void)[] = [
    db => { db.name = 'Outro'; db.homeLayout = 'full'; },
    // Posições dos módulos do painel.
    db => { db.modules = { full: { tasks: [0, 0, 12, 10], mood: null } }; },
    db => { db.modules = { ...db.modules, focus: { tasks: [3, 2, 9, 8] } }; },
    db => { db.financeBudget = 900; delete db.financeBudgets['2026-12']; },
    db => { db.financeBudgets['2026-10'] = 12.34; },
    db => { db.moods[T] = { v: 30, note: 'ok' }; },
    db => { delete db.moods['2026-12-24']; },
    db => { db.wellness['2026-12-20'] = db.wellness[T]; delete db.wellness[T]; },
    db => { db.tasks.push({ id: 'novo', title: 'x', date: T, priority: 'Média', done: false }); },
    // Conclui uma recorrente: a sucessora nasce na mesma operação.
    db => { Object.assign(db.tasks[1], { done: true, nextId: 'prox' }); db.tasks.push({ id: 'prox', title: db.tasks[1].title, date: '2026-03-31', priority: 'Alta', done: false, repeat: 'monthly', repeatDay: 31 }); },
    db => { for (const t of db.tasks) if (!t.done) t.date = '2027-01-01'; },
    db => { db.tasks.find((t: any) => t.id === 'prox').title = 'Editada'; },
    db => { db.expenses.unshift({ id: 'x3', title: 'Café', amount: 7.5, category: 'cat-1', date: T, payment: 'Pix', note: '' }); },
    // Exclui a categoria e move os gastos dela.
    db => { for (const e of db.expenses) if (e.category === 'cat-1') e.category = 'other'; db.financeCategories = db.financeCategories.filter((c: any) => c.id !== 'cat-1'); },
    db => { db.financeCategories.push({ id: 'cat-2', name: 'Pets', color: '#18a472', stripe: '#128d61', dot: '#18a472', budget: 0, system: false, light: false }); },
    db => { db.goals.unshift({ id: 'g3', title: 'Nova', category: 'Pessoal', current: 0, total: 3, deadline: T, next: '' }); },
    db => { db.goals.splice(1, 1); },
    db => { db.media[1].current = 43; },
    db => { db.entries.unshift({ id: 'e9', area: 'journal', title: 'Dia', day: T, quantity: 0, notes: '<b>' }); },
    db => { db.events = []; }
  ];
  const states = [legacy(store)];
  for (const step of steps) {
    const expected = legacy(store);
    step(expected);
    await edit(store, step);
    expect(notice.mock.calls).toEqual([]);
    expect(legacy(store)).toEqual(expected);
    expect(legacy((await openStore(user)).store)).toEqual(expected);
    states.push(expected);
  }
  for (let round = 0; round < 2; round++) {
    for (const expected of states.slice(0, -1).reverse()) { await store.undo(); expect(legacy(store)).toEqual(expected); }
    for (const expected of states.slice(1)) { await store.redo(); expect(legacy(store)).toEqual(expected); }
  }
  expect(new Set(notice.mock.calls.flat())).toEqual(new Set(['Alteração desfeita', 'Alteração refeita']));
  expect(legacy((await openStore(user)).store)).toEqual(states.at(-1));
});

test('alterações seguidas, antes da resposta do servidor, não conflitam entre si', async () => {
  const { store, notice } = app;
  await Promise.all([
    edit(store, db => { db.tasks.push({ id: 't', title: 'a', date: T, priority: 'Alta', done: false }); }),
    edit(store, db => { db.tasks[0].title = 'b'; }),
    edit(store, db => { db.tasks[0].done = true; }),
    edit(store, db => { db.moods[T] = { v: 1, note: '' }; }),
    edit(store, db => { db.moods[T].v = 2; })
  ]);
  expect(notice).not.toHaveBeenCalled();
  expect(legacy((await openStore(user)).store)).toMatchObject({ tasks: [{ title: 'b', done: true }], moods: { [T]: { v: 2 } } });
});

test('formulário aberto sobre um registro que mudou em outro aparelho não o sobrescreve', async () => {
  await edit(app.store, db => { db.tasks.push({ id: 't', title: 'a', date: T, priority: 'Alta', done: false }); });
  const base = app.store.data!, draft = legacy(app.store);
  const other = await openStore(user);
  await edit(other.store, db => { db.tasks[0].title = 'outro aparelho'; });
  await app.store.refresh();
  draft.tasks[0].title = 'antigo';
  await app.store.dispatch(() => diff(base, toSnapshot(draft).snapshot));
  expect(app.notice).toHaveBeenCalledWith(expect.stringContaining('mudou em outra aba'));
  expect(legacy(app.store).tasks[0].title).toBe('outro aparelho');
});

test('uma importação grande grava em poucos pedidos, desfaz e refaz por inteiro', async () => {
  const calls: string[] = [];
  const { store, notice } = await openStore(user, (url, init) => { calls.push(`${init?.method} ${url}`); return fetch(url, init); });
  const start = legacy(store);
  calls.length = 0;
  await edit(store, db => {
    db.financeCategories.push({ id: 'cat-9', name: 'Nova', color: '#18a472', stripe: '#128d61', dot: '#18a472', budget: 0, system: false, light: false });
    for (let i = 0; i < 1201; i++) db.tasks.push({ id: `ticktick-${i}`, title: `T${i}`, date: T, priority: 'Baixa', done: false, list: 'Casa', notes: 'a\nb', ...(i % 2 && { repeat: 'monthly', repeatDay: 25 }) });
    for (let i = 0; i < 12; i++) db.expenses.unshift({ id: `ofx-${i}`, title: 'x', amount: 1.5, category: 'cat-9', date: T, payment: 'Pix', note: '' });
  });
  expect(calls.length).toBeLessThan(8);
  const full = legacy(store);
  expect(full.tasks).toHaveLength(1201);
  expect(full.tasks[7]).toMatchObject({ title: 'T7', list: 'Casa', notes: 'a\nb', repeat: 'monthly' });
  expect(full.expenses[0].id).toBe('ofx-11');
  for (let round = 0; round < 2; round++) {
    await store.undo();
    expect(legacy(store)).toEqual(start);
    expect(legacy((await openStore(user)).store)).toEqual(start);
    await store.redo();
    expect(legacy(store)).toEqual(full);
    expect(legacy((await openStore(user)).store)).toEqual(full);
  }
  expect(new Set(notice.mock.calls.flat())).toEqual(new Set(['Alteração desfeita', 'Alteração refeita']));
  // Outro aparelho editou um item: desfazer não apaga nada.
  const other = await openStore(user);
  await edit(other.store, db => { db.tasks[3].title = 'outro aparelho'; });
  await store.refresh();
  await store.undo();
  expect(notice).toHaveBeenLastCalledWith(expect.stringContaining('mudou em outra aba'));
  expect(legacy(store).tasks).toHaveLength(1201);
}, 60_000);
