// Roda antes da primeira pintura, para a página não piscar em branco no modo escuro.
try { document.documentElement.dataset.theme = localStorage.getItem('monk:theme') === 'dark' ? 'dark' : 'light'; } catch { /* fica claro */ }
