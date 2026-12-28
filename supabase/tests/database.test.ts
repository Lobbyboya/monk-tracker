import { randomUUID } from 'node:crypto';
import { Client } from 'pg';
import { afterAll, beforeAll, beforeEach, expect, inject, test } from 'vitest';
import { profile } from '../../web/src/core/fixture';
import { toLegacy, toSnapshot } from '../../web/src/core/legacy';
import type { Snapshot } from '../../web/src/core/model';

type Stored = { [K in keyof Snapshot]: Snapshot[K] extends (infer R)[] ? (R & { version: number })[] : Snapshot[K] & { version: number } };

const TABLES = ['profiles', 'habits', 'habit_logs', 'moods', 'tasks', 'events', 'finance_categories', 'finance_monthly_budgets',
  'expenses', 'goals', 'media', 'entries', 'wellness'];
const clients: Client[] = [];
let admin: Client;

async function open(role?: 'anon' | 'authenticated', user = '') {
  const client = new Client(inject('databaseUrl'));
  await client.connect();
  clients.push(client);
  if (role) {
    await client.query("select set_config('request.jwt.claim.sub', $1, false)", [user]);
    await client.query(`set role ${role}`);
  }
  return client;
}
async function newUser() {
  const id = randomUUID();
  await admin.query('insert into auth.users values ($1)', [id]);
  return { id, client: await open('authenticated', id) };
}
const load = async (c: Client): Promise<Stored> => (await c.query('select public.get_profile() p')).rows[0].p;
const restore = (c: Client, snapshot: unknown, replace = false) => c.query('select public.import_profile($1, $2)', [JSON.stringify(snapshot), replace]);
const fixture = () => toSnapshot(profile()).snapshot;
const task = (s: Stored, id: string) => s.tasks.find(t => t.id === id)!;

let user: Awaited<ReturnType<typeof newUser>>;
beforeAll(async () => { admin = await open(); });
beforeEach(async () => {
  user = await newUser();
  await restore(user.client, fixture());
});
afterAll(() => Promise.all(clients.map(c => c.end())));

test('JSON → SQL → JSON devolve o perfil idêntico', async () => {
  expect(toLegacy(await load(user.client))).toEqual(profile());
});

test('importar de novo não duplica nem sobrescreve edições', async () => {
  await user.client.query("update public.habits set name = 'Editado' where id = 'h1'");
  const before = await load(user.client);
  await restore(user.client, fixture());
  expect(await load(user.client)).toEqual(before);
});

test('restaurar substitui tudo, inclusive categorias do sistema', async () => {
  await user.client.query("update public.finance_categories set name = 'Outra' where id = 'fixed'");
  await user.client.query("insert into public.moods (day, v) values ('2020-01-01', 1)");
  await restore(user.client, fixture(), true);
  expect(toLegacy(await load(user.client))).toEqual(profile());
});

test('importação com erro não grava nada', async () => {
  const other = await newUser(), broken = fixture();
  broken.expenses[0]!.category_id = 'inexistente';
  await expect(restore(other.client, broken)).rejects.toThrow();
  expect((await load(other.client)).profile).toBeNull();
  expect((await load(other.client)).habits).toEqual([]);
});

test('um usuário não lê, altera nem referencia dados de outro', async () => {
  const intruder = await newUser(), before = await load(user.client);
  for (const t of TABLES) {
    expect((await intruder.client.query(`select * from public.${t}`)).rows, t).toEqual([]);
    if (t !== 'profiles') expect((await intruder.client.query(`delete from public.${t}`)).rowCount, t).toBe(0);
  }
  expect((await intruder.client.query("update public.habits set name = 'x'")).rowCount).toBe(0);
  const denied = (sql: string) => expect(intruder.client.query(sql, [user.id]), sql).rejects.toThrow(/row-level security/);
  await denied("insert into public.moods (user_id, day, v) values ($1, '2026-01-01', 1)");
  await denied("insert into public.moods (user_id, day, v) values ($1, '2026-12-24', 1) on conflict (user_id, day) do update set v = 1");
  await expect(intruder.client.query("insert into public.habit_logs (habit_id, day, n, g) values ('h1', '2026-01-01', 1, 1)")).rejects.toThrow(/foreign key/);
  await expect(intruder.client.query("select public.complete_task('t2', $1)", [task(before, 't2').version])).rejects.toMatchObject({ code: 'PT409' });
  // user_id dentro do arquivo é ignorado.
  await restore(intruder.client, { ...fixture(), moods: [{ user_id: user.id, day: '2000-01-01', v: 1, note: '' }] });
  expect(await load(user.client)).toEqual(before);
});

test('sem login não há acesso a tabelas nem funções', async () => {
  const anon = await open('anon');
  for (const t of TABLES) await expect(anon.query(`select * from public.${t}`), t).rejects.toMatchObject({ code: '42501' });
  for (const call of ['get_profile()', "import_profile('{}')", "complete_task('a', 1)", "undo_complete_task('a', 1)", "move_tasks('[]')",
    "delete_category('a', 1)", "restore_category('{}', '[]')", "reorder('habits', '{}')"]) {
    await expect(anon.query(`select public.${call}`), call).rejects.toMatchObject({ code: '42501' });
  }
});

test('toda tabela pública tem RLS e o schema private é fechado', async () => {
  const { rows } = await admin.query("select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'");
  expect(rows.map(r => r.relname).sort()).toEqual([...TABLES].sort());
  expect(rows.every(r => r.relrowsecurity)).toBe(true);
  await expect(user.client.query('select * from private.row_version')).rejects.toMatchObject({ code: '42501' });
});

test('chaves, dono e versão não podem ser escolhidos pelo cliente', async () => {
  for (const set of ["id = 'z'", 'user_id = gen_random_uuid()', 'version = 1']) {
    await expect(user.client.query(`update public.habits set ${set}`), set).rejects.toMatchObject({ code: '42501' });
  }
  const old = (await load(user.client)).habits[0]!;
  const save = () => user.client.query('update public.habits set name = $1 where id = $2 and version = $3', ['Novo', old.id, old.version]);
  expect((await save()).rowCount).toBe(1);
  expect((await save()).rowCount).toBe(0);
});

test('duas abas concluindo a mesma tarefa criam uma só sucessora', async () => {
  const other = await open('authenticated', user.id);
  const { version } = task(await load(user.client), 't2');
  const complete = (c: Client, id: string) =>
    c.query('select public.complete_task($1, $2, $3) r', ['t2', version, JSON.stringify({ id, date: '2026-03-31', repeat_day: 31 })]);

  // A primeira aba segura a trava; a segunda tem de esperar e depois ser recusada.
  await user.client.query('begin');
  await complete(user.client, 'n1');
  const second = complete(other, 'n2').then(() => 'ok', e => e.code);
  await expect.poll(async () => (await admin.query("select 1 from pg_stat_activity where wait_event_type = 'Lock'")).rowCount).toBe(1);
  await user.client.query('commit');
  expect(await second).toBe('PT409');

  // Repetir o mesmo pedido depois de uma queda devolve o resultado já gravado.
  const { r } = (await complete(user.client, 'n1')).rows[0];
  expect(r.next).toMatchObject({ id: 'n1', date: '2026-03-31', repeat: 'monthly', repeat_day: 31, done: false });
  const after = await load(user.client);
  expect(after.tasks).toHaveLength(4);
  expect(task(after, 't2')).toMatchObject({ done: true, next_id: 'n1' });
});

test('reabrir e concluir de novo não recria a sucessora, nem se ela foi excluída', async () => {
  const c = user.client;
  await c.query("delete from public.tasks where id = 't2'");
  await c.query("update public.tasks set done = false where id = 't1'");
  const { version } = task(await load(c), 't1');
  await c.query('select public.complete_task($1, $2, $3)', ['t1', version, JSON.stringify({ id: 'n', date: '2026-03-31' })]);
  expect((await load(c)).tasks.map(t => t.id)).toEqual(['t1', 't0']);
});

test('desfazer a conclusão remove a sucessora, exceto se ela mudou', async () => {
  const c = user.client;
  const complete = async () => (await c.query('select public.complete_task($1, $2, $3) r',
    ['t2', task(await load(c), 't2').version, JSON.stringify({ id: 'n1', date: '2026-03-31' })])).rows[0].r;
  const undo = (r: { task: { version: number }; next: { version: number } }) =>
    c.query('select public.undo_complete_task($1, $2, $3)', ['t2', r.task.version, r.next.version]);

  await undo(await complete());
  const undone = await load(c);
  expect(undone.tasks).toHaveLength(3);
  expect(task(undone, 't2')).toMatchObject({ done: false, next_id: null });

  const again = await complete();
  await c.query("update public.tasks set title = 'Editada' where id = 'n1'");
  await expect(undo(again)).rejects.toMatchObject({ code: 'PT409' });
  expect(task(await load(c), 't2').done).toBe(true);
});

test('mover tarefas vale para todas ou nenhuma', async () => {
  const c = user.client, before = await load(c);
  const moves = ['t1', 't2'].map(id => ({ id, version: task(before, id).version, date: '2026-12-25' }));
  await expect(c.query('select public.move_tasks($1)', [JSON.stringify([moves[0], { ...moves[1], version: 0 }])])).rejects.toMatchObject({ code: 'PT409' });
  expect(await load(c)).toEqual(before);
  const moved = (await c.query('select public.move_tasks($1) r', [JSON.stringify(moves)])).rows[0].r as { id: string; version: number }[];
  const back = moved.map(m => ({ ...m, date: task(before, m.id).date }));
  await c.query('select public.move_tasks($1)', [JSON.stringify(back)]);
  expect(toLegacy(await load(c))).toEqual(profile());
});

test('excluir categoria move os gastos e pode ser desfeito', async () => {
  const c = user.client;
  const version = async (id: string) => (await load(c)).finance_categories.find(x => x.id === id)!.version;
  const remove = async (id: string) => (await c.query('select public.delete_category($1, $2) r', [id, await version(id)])).rows[0].r;
  const undo = (r: { category: unknown; expenses: unknown }) =>
    c.query('select public.restore_category($1, $2)', [JSON.stringify(r.category), JSON.stringify(r.expenses)]);

  await expect(remove('fixed')).rejects.toMatchObject({ code: '42501' });
  expect((await c.query("delete from public.finance_categories where id = 'fixed'")).rowCount).toBe(0);

  const removed = await remove('cat-1');
  expect((await load(c)).expenses.map(e => e.category_id)).toEqual(['other', 'other']);
  await undo(removed);
  expect(toLegacy(await load(c))).toEqual(profile());

  const again = await remove('cat-1');
  await c.query("update public.expenses set title = 'Editado' where id = 'x2'");
  await expect(undo(again)).rejects.toMatchObject({ code: 'PT409' });
  expect((await load(c)).finance_categories.some(x => x.id === 'cat-1')).toBe(false);
});

test('reordenar exige a lista completa', async () => {
  const c = user.client;
  const reorder = (table: string, ids: string[]) => c.query('select public.reorder($1, $2)', [table, ids]);
  await reorder('habits', ['h1', 'h3', 'h2']);
  expect((await load(c)).habits.map(h => h.id)).toEqual(['h1', 'h3', 'h2']);
  await expect(reorder('habits', ['h1', 'h3'])).rejects.toMatchObject({ code: 'PT409' });
  await expect(reorder('habits', ['h1', 'h1', 'h3'])).rejects.toMatchObject({ code: 'PT409' });
  await expect(reorder('profiles', [])).rejects.toMatchObject({ code: '22023' });
});
