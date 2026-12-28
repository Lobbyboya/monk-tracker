import { expect, test } from 'vitest';
import { profile } from './fixture';
import { exportFile, importFile, toLegacy, toSnapshot } from './legacy';

test('ida e volta não perde campos, ordem nem campos desconhecidos', () => {
  const { snapshot, issues } = toSnapshot(profile());
  expect(issues).toEqual([]);
  expect(toLegacy(snapshot)).toEqual(profile());
});

test('orçamento zero é diferente de ausente', () => {
  expect(toSnapshot({ name: 'a', financeBudget: 0 }).snapshot.profile.finance_budget).toBe(0);
  const { snapshot, issues } = toSnapshot({ name: 'a' });
  expect(snapshot.profile.finance_budget).toBeNull();
  expect(snapshot.finance_categories.map(c => c.id)).toEqual(['fixed', 'market', 'health', 'other']);
  expect(issues).toEqual([]);
});

test('lê o dados.json antigo e o arquivo exportado', () => {
  const old = importFile('\uFEFF' + JSON.stringify({ version: 1, active: 'demo', demo: { name: 'Sofia' }, personal: profile() }));
  expect(old.snapshot.profile.name).toBe('Ação 🪴');
  expect(importFile(exportFile(old.snapshot))).toEqual(old);
  for (const bad of ['', '{', 'null', '[]', '{}', '{"version":3}', '{"version":1,"personal":{}}', '{"format":"outro","version":2}']) {
    expect(() => importFile(bad)).toThrow();
  }
});

test('a cópia local da agenda do Google fica fora', () => {
  const { snapshot, issues } = toSnapshot({ name: 'a', google: { account: 'x@example.com' } });
  expect(snapshot.profile.extra).toEqual({});
  expect(issues).toEqual([]);
});

test('arquivo malicioso ou corrompido é limpo e tudo aparece na prévia', () => {
  const { snapshot, issues } = toSnapshot({
    name: 'a\0\ud800',
    habits: [null, { id: '"><img>', name: 'x' }, { id: 'h', name: 'x', emoji: '', unit: '', target: 1, created: '2026-01-01', color: 'red;}', log: { ontem: { n: 1, g: 1 } } },
      { id: 'h', name: 'repetido', created: '2026-01-01' }],
    tasks: [{ id: 't', title: 'x', date: '2026-02-30' }],
    media: [{ id: 'm', kind: 'book', title: 'x', remote: 'goodreads:1" onclick="x', current: 1, total: 2 }],
    expenses: [{ id: 'a', title: 'x', amount: 1e15, category: 'sumiu', date: '2026-01-01' }, { id: 'b', title: 'x', amount: 1.005, category: 'mercado', date: '2026-01-01' }]
  });
  expect(snapshot.profile.name).toBe('a\ufffd');
  expect(snapshot.habits.map(h => [h.id, h.color])).toEqual([['h', '#396ee6']]);
  expect(snapshot.tasks).toEqual([]);
  expect(snapshot.media[0]?.remote).toBeNull();
  expect(snapshot.expenses.map(e => [e.category_id, e.amount])).toEqual([['other', 999999999999.99], ['market', 1]]);
  const at = (action: string) => issues.filter(i => i.action === action).map(i => i.path).sort();
  expect(at('ignorado')).toEqual(['habits[0]', 'habits[1]', 'habits[2].log.ontem', 'habits[3]', 'tasks[0].date']);
  expect(at('ajustado')).toEqual(['expenses[0].amount', 'expenses[0].category', 'expenses[1].amount', 'expenses[1].category',
    'habits[2].color', 'media[0].remote', 'name']);
});
