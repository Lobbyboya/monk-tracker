import { expect, test } from 'vitest';
import { isDate, nextRepeatDate, shift } from './dates';

test('valida datas do calendário', () => {
  for (const ok of ['0001-01-01', '2024-02-29', '9999-12-31']) expect(isDate(ok)).toBe(true);
  for (const bad of ['0000-01-01', '2026-02-29', '2026-13-01', '2026-1-1', '', null, 20260101]) expect(isDate(bad)).toBe(false);
});

test('soma dias atravessando mês e ano', () => {
  expect(shift('2026-12-31', 1)).toBe('2027-01-01');
  expect(shift('2024-03-01', -1)).toBe('2024-02-29');
});

test('série mensal preserva o dia original', () => {
  expect(nextRepeatDate('2026-01-31', 'monthly', '2026-01-31', 31)).toBe('2026-02-28');
  expect(nextRepeatDate('2026-02-28', 'monthly', '2026-02-28', 31)).toBe('2026-03-31');
  expect(nextRepeatDate('2026-01-31', 'monthly', '2026-06-15', 31)).toBe('2026-06-30');
  expect(nextRepeatDate('2026-01-10', 'monthly', '2026-06-15')).toBe('2026-07-10');
});

test('tarefas atrasadas recomeçam a partir de hoje', () => {
  expect(nextRepeatDate('2026-12-01', 'daily', '2026-12-25')).toBe('2026-12-25');
  // 25/12/2026 é sexta-feira.
  expect(nextRepeatDate('2026-12-25', 'weekdays', '2026-12-25')).toBe('2026-12-28');
  expect(nextRepeatDate('2026-12-01', 'weekly', '2026-12-25')).toBe('2026-12-29');
  expect(nextRepeatDate('2026-12-25', 'weekly', '2026-12-25')).toBe('2027-01-01');
});

test('não passa do ano 9999', () => {
  for (const repeat of ['daily', 'weekdays', 'weekly', 'monthly'] as const) {
    expect(nextRepeatDate('9999-12-31', repeat, '9999-12-31')).toBeNull();
  }
});
