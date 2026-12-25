/* O armazenamento do app contra a API de dados de verdade. */
import { createClient } from '@supabase/supabase-js';
import { createHmac, randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, expect, inject, test, vi } from 'vitest';
import { RemoteBackend } from '../../web/src/core/backend';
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
/** Texto comparável: ignora versões, ordem das chaves e ordem dos registros por dia. */
const canonical = (value: unknown) => JSON.stringify(value, (k, v) => k === 'version' || k === 'created_at' ? undefined
  : v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x < y ? -1 : 1)) : v);
const content = (s: Store) => canonical([s.data!.habits, s.data!.habit_logs.map(canonical).sort()]);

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
