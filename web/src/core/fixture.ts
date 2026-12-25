/** Perfil no formato do dados.json que passa por todos os campos e casos de borda válidos. */
export const profile = () => ({
  name: 'Ação 🪴', homeLayout: 'focus', financeBudget: 0, importedAt: { goodreads: '2026-12-01' }, futuro: { a: [1, null, 'x'] },
  habits: [
    { id: 'h2', name: 'Água', emoji: '💧', color: '#396ee6', target: 8, unit: 'copos', created: '2026-01-31',
      log: { '2026-02-01': { n: 4, g: 6 }, '2026-02-02': { n: 8, g: 8 } } },
    { id: 'h1', name: 'Correr', emoji: '🏃‍♀️', color: '#E45824', target: 1, unit: '', created: '2026-01-01', log: {},
      schedule: { type: 'weekdays', days: [1, 3, 0] }, archived: '2026-03-01', novo: true },
    { id: 'h3', name: 'Ler', emoji: '📚', color: '#396ee6', target: 1, unit: '', created: '2026-01-01', log: {}, schedule: { type: 'weekly', times: 3 } }
  ],
  moods: { '2026-12-24': { v: 0, note: '' }, '2024-02-29': { v: 100, note: 'Péssimo' } },
  tasks: [
    { id: 't1', title: "<b onclick='x'>", date: '2026-01-31', priority: 'Alta', done: true, repeat: 'monthly', repeatDay: 31, nextId: 't2' },
    { id: 't2', title: "<b onclick='x'>", date: '2026-02-28', priority: 'Alta', done: false, repeat: 'monthly', repeatDay: 31 },
    { id: 't0', title: 'Simples', date: '0001-01-01', priority: 'Baixa', done: true, nextId: 'excluida' }
  ],
  events: [{ id: 'e1', title: 'Reunião', date: '9999-12-31', start: '09:00', end: '23:59', color: 'pink' }],
  financeCategories: [
    { id: 'cat-1', name: 'Lazer', color: '#7c5cf6', stripe: '#6847e0', dot: '#7c5cf6', budget: 150.55, system: false, light: false },
    { id: 'fixed', name: 'Casa', color: '#e45824', stripe: '#d04b19', dot: '#ea5822', budget: 0, system: true, light: false },
    { id: 'market', name: 'Mercado', color: '#256ef0', stripe: '#1a5cd8', dot: '#256ef0', budget: 0, system: true, light: false },
    { id: 'health', name: 'Saúde', color: '#f0bc41', stripe: '#dea82d', dot: '#f0bc41', budget: 0, system: true, light: false },
    { id: 'other', name: 'Outros', color: '#f6f7f9', stripe: '#e2e4ea', dot: '#cfd2d8', budget: 0, system: true, light: true }
  ],
  financeBudgets: { '2026-12': 0, '2026-11': 5450.9 },
  expenses: [
    { id: 'x2', title: 'Almoço', amount: 30.5, category: 'cat-1', date: '2026-12-02', payment: 'Pix', note: '' },
    { id: 'x1', title: 'Teto', amount: 999999999999.99, category: 'other', date: '2026-12-02' }
  ],
  goals: [
    { id: 'g2', title: 'Ler', category: 'Crescimento', current: 12, total: 24, deadline: '2026-12-31', next: 'Comprar luminária' },
    { id: 'g1', title: 'Outra', category: 'Pessoal', current: 0, total: 1, deadline: '2026-01-01' }
  ],
  media: [
    { id: 'm1', kind: 'book', title: 'Dois, livros', creator: 'C.', info: 'Lido', current: 0, total: 0, time: 0, complete: true,
      remote: 'goodreads:13', shelf: 'read', dateRead: '2020/01/01' },
    { id: 'm2', kind: 'film', title: 'Vidas Passadas', current: 42, total: 105 },
    { id: 'm3', kind: 'series', title: 'Série', creator: '', info: '', current: 3, total: 8, time: 84, complete: false, remote: 'trakt:series:11', year: 2020 }
  ],
  entries: [
    { id: 'j2', area: 'journal', title: 'Dia', day: '2026-12-25', quantity: 0, notes: 'linha 1\nlinha 2' },
    { id: 'j1', area: 'house', title: 'Louça', day: '2026-12-25', quantity: 0, notes: '', done: false }
  ],
  wellness: { '2026-12-25': { steps: 0, sleep: 7.25 } }
});
