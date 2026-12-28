import './search.css';
import { h } from '../../ui/dom';
import { icon } from '../../ui/icons';

const ENGINES = {
  google: { name: 'Google', url: 'https://www.google.com/search' },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/' }
};
type Engine = keyof typeof ENGINES;
// Fica no navegador, não na conta: cada um pode ter o seu buscador.
const CHOICE = 'monk:search';

/** Barra de busca. É criada uma vez e fica fora do que é redesenhado, para não perder o que está sendo digitado. */
export function searchBar(): HTMLFormElement {
  const input = h('input', { type: 'search', name: 'q', autocomplete: 'off', enterkeyhint: 'search' });
  const buttons = (Object.keys(ENGINES) as Engine[]).map(key =>
    h('button', { type: 'button', 'data-engine': key, onclick: () => { choose(key); localStorage.setItem(CHOICE, key); input.focus(); } }, ENGINES[key].name));
  const form = h('form', {
    class: 'search', role: 'search', method: 'get',
    onsubmit: (event: Event) => { input.value = input.value.trim(); if (!input.value) event.preventDefault(); }
  }, h('span', { class: 'search-icon' }, icon('search', 17)), input, h('div', { class: 'search-engines', role: 'group', 'aria-label': 'Buscador' }, buttons));

  function choose(engine: Engine) {
    form.action = ENGINES[engine].url;
    input.placeholder = `Pesquisar no ${ENGINES[engine].name}`;
    input.setAttribute('aria-label', input.placeholder);
    for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.engine === engine));
  }
  const saved = localStorage.getItem(CHOICE);
  choose(saved === 'duckduckgo' ? saved : 'google');
  // Outra aba trocou o buscador.
  window.addEventListener('storage', event => { if (event.key === CHOICE) choose(event.newValue === 'duckduckgo' ? 'duckduckgo' : 'google'); });
  // Ao voltar da pesquisa, a barra começa limpa.
  window.addEventListener('pageshow', event => { if (event.persisted) input.value = ''; });
  return form;
}
