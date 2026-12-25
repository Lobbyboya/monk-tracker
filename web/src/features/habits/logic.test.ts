import { expect, test } from 'vitest';
import { DemoBackend } from '../../core/backend';
import type { Schedule } from '../../core/model';
import { Store } from '../../core/store';
import { demoProfile } from './demo';
import { activeOn, deleteHabit, due, editHabit, mark, moveHabit, setCount, stats, toggle, weekCount, withLogs, type Habit } from './logic';

const T = '2026-12-25'; // sexta-feira; a semana começou na segunda, dia 21
const habit = (schedule: Schedule | null, created: string, days: string[]): Habit => ({
  id: 'h', position: 0, extra: {}, version: 1, name: 'x', emoji: '', color: '#000000', target: 1, unit: '', archived: null, schedule, created,
  log: new Map(days.map(day => [day, { habit_id: 'h', day, n: 1, g: 1, version: 1 }]))
});

test('dias da semana: um dia não programado não quebra a sequência', () => {
  const h = habit({ type: 'weekdays', days: [3, 5] }, '2026-12-23', ['2026-12-23']);
  expect(stats(h, T)).toEqual({ current: 1, best: 1, rate: 50, total: 1 });
  expect(due(h, T)).toBe(true);
  expect(due(h, '2026-12-24')).toBe(false);
  expect(stats({ ...h, schedule: null }, T).current).toBe(0);
});

test('meta semanal: a semana em aberto não quebra a sequência', () => {
  const weeks = ['2026-11-30', '2026-12-01', '2026-12-07', '2026-12-08', '2026-12-14', '2026-12-15'];
  const h = habit({ type: 'weekly', times: 2 }, '2026-11-30', weeks);
  expect(stats(h, T)).toEqual({ current: 3, best: 3, rate: 100, total: 6 });
  const now = habit(h.schedule, h.created, [...weeks, '2026-12-21', T]);
  expect(stats(now, T).current).toBe(4);
  expect(weekCount(now, T, T)).toBe(2);
  // Continua no painel no dia em que bateu a meta, e sai no seguinte.
  expect([due(now, T), due(now, '2026-12-26')]).toEqual([true, false]);
});

test('arquivado não conta no dia', () => {
  const h = habit(null, '2026-01-01', [T]);
  expect(activeOn([h, { ...h, archived: T }], T)).toHaveLength(1);
});

test('demonstração: marcar, meta da época, reordenar e excluir com desfazer', async () => {
  const store = new Store(new DemoBackend(demoProfile(T)), { change() {}, notice() {} });
  await store.start();
  const [water, read] = store.data!.habits as [Habit, Habit], start = JSON.stringify(withLogs(store.data!).map(h => [h.name, [...h.log.values()].map(l => [l.day, l.n, l.g]).sort()]));
  const log = (day: string) => store.data!.habit_logs.find(l => l.habit_id === water.id && l.day === day);
  await store.dispatch(s => setCount(s, water.id, T, T, toggle));
  expect(log(T)).toMatchObject({ n: 2, g: 8 });
  await store.dispatch(s => setCount(s, water.id, '2026-12-26', T, mark));
  expect(log('2026-12-26')).toBeUndefined();
  await store.dispatch(s => editHabit(s, water.id, T, { ...water, target: 1 }));
  expect([log(T)!.g, log(T)!.n, log('2026-12-24')!.g]).toEqual([1, 1, 8]);
  await store.dispatch(s => moveHabit(s, water.id, 1));
  expect(store.data!.habits.map(h => h.name).slice(0, 2)).toEqual([read.name, water.name]);
  await store.dispatch(s => deleteHabit(s, water.id));
  expect(store.data!.habit_logs.some(l => l.habit_id === water.id)).toBe(false);
  while (store.canUndo) await store.undo();
  expect(JSON.stringify(withLogs(store.data!).map(h => [h.name, [...h.log.values()].map(l => [l.day, l.n, l.g]).sort()]))).toBe(start);
});
