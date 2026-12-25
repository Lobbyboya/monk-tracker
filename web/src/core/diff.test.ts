import { expect, test } from 'vitest';
import { diff } from './diff';
import { profile } from './fixture';
import { toLegacy, toSnapshot } from './legacy';
import type { Snapshot } from './model';
import type { Stored } from './ops';

const { profile: row, ...tables } = toSnapshot(profile()).snapshot;
const base = { profile: { ...row, version: 1 }, ...Object.fromEntries(Object.entries(tables).map(([k, rows]) => [k, rows.map(r => ({ ...r, version: 1 }))])) } as Stored;
const edit = (change: (db: any) => void) => {
  const db = toLegacy(base as Snapshot);
  change(db);
  return diff(base, toSnapshot(db).snapshot);
};

test('sem mudança, nada é gravado', () => expect(edit(() => {})).toBeNull());

test('só as colunas alteradas vão para o banco', () => {
  expect(edit(db => { db.goals[0].current++; })).toEqual({ kind: 'update', table: 'goals', key: { id: 'g2' }, version: 1, patch: { current: 13 } });
});

test('itens novos entram no começo ou no fim sem renumerar os outros', () => {
  const positions = (change: (db: any) => void) => {
    const op = edit(change)!;
    return (op.kind === 'batch' ? op.ops : [op]).map(o => o.kind === 'insert' && (o.row as { position: number }).position);
  };
  const goal = (id: string) => ({ id, title: 'x', category: 'x', current: 0, total: 1, deadline: '2026-01-01' });
  expect(positions(db => db.goals.unshift(goal('a'), goal('b')))).toEqual([-2, -1]);
  expect(positions(db => db.goals.push(goal('a'), goal('b')))).toEqual([2, 3]);
});

test('operações que o banco faz em uma transação', () => {
  expect(edit(db => { for (const t of db.tasks) t.date = '2027-01-01'; })).toMatchObject({ kind: 'move', moves: [{ id: 't1' }, { id: 't2' }, { id: 't0' }] });
  expect(edit(db => {
    db.expenses[0].category = 'other';
    db.financeCategories.shift();
  })).toEqual({ kind: 'removeCategory', id: 'cat-1', version: 1 });
  expect(edit(db => {
    Object.assign(db.tasks[1], { done: true, nextId: 'n' });
    db.tasks.push({ id: 'n', title: 'x', date: '2026-03-31', priority: 'Alta', done: false, repeat: 'monthly', repeatDay: 31 });
  })).toEqual({ kind: 'complete', id: 't2', version: 1, next: { id: 'n', date: '2026-03-31', repeat_day: 31 } });
});
