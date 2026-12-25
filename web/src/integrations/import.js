/* Botões e formulários para importar arquivos do Goodreads e do Trakt. Nada sai do navegador além do que é salvo no perfil. */
import { db, esc, go, icon, isDemo, modal, notice, save, store, today, uid } from '../core/app';
import { goodreads, merge, traktFile } from './library';

const MAX_FILE = 25 * 1024 * 1024;
const providers = { goodreads: 'Goodreads', trakt: 'Trakt' };

export const importButtons = () => `<div class="connect-group">${Object.entries(providers).map(([key, name]) =>
  `<button class="secondary connect-button" data-connect="${key}">
    <span class="connect-mark ${key}">${key === 'trakt' ? icon('play', 14) : 'g'}</span>${name}</button>`).join('')}</div>`;

const link = (href, label) => `<a class="connect-link" href="${href}" target="_blank" rel="noopener noreferrer">${label} ${icon('arrow-up-right', 13)}</a>`;
const message = (title, text) => modal(title, `<p class="connect-copy">${esc(text)}</p>`, () => {}, 'Fechar');

function fromFile(provider) {
  const books = provider === 'goodreads';
  const form = modal(books ? 'Importar do Goodreads' : 'Importar do Trakt', `
    <p class="connect-copy">${books ? 'No Goodreads, escolha Export Library e baixe o CSV. O arquivo é lido neste computador.' : 'Extraia o arquivo baixado do Trakt e escolha uma lista JSON de filmes ou séries.'}</p>
    ${books ? link('https://www.goodreads.com/review/import', 'Abrir exportação do Goodreads') : link('https://app.trakt.tv/settings/data', 'Abrir dados do Trakt')}
    <label>${books ? 'Biblioteca CSV' : 'Arquivo JSON'}<input name="library" type="file" required accept="${books ? '.csv,text/csv' : '.json,application/json'}"></label>
    ${books ? '' : '<label>Tipo de lista<select name="mode"><option value="watched">Histórico de exibição</option><option value="watchlist">Para assistir</option></select></label>'}
    <p class="connect-copy">Até 25 MB por arquivo. Você poderá revisar antes de importar.</p>`, () => {}, 'Revisar');
  form.classList.add('connect-dialog');
  // O formulário comum entrega só textos; o arquivo é lido direto do campo.
  const input = form.querySelector('[type=file]'), mode = form.querySelector('select');
  let file;
  input.addEventListener('change', () => { file = input.files[0]; });
  form.addEventListener('submit', async () => {
    const chosen = file, watched = mode?.value === 'watched';
    if (!chosen) return;
    // Espera o formulário atual fechar antes de abrir o próximo.
    await Promise.resolve();
    if (!chosen.size || chosen.size > MAX_FILE) return message('Arquivo inválido', 'Escolha um arquivo preenchido de até 25 MB.');
    try {
      const raw = await chosen.text();
      preview(provider, books ? goodreads(raw) : traktFile(raw, watched));
    } catch (error) {
      message(providers[provider], error.message);
    }
  });
}

function preview(provider, { items, skipped }) {
  if (!items.length) return message(providers[provider], 'Nenhum título encontrado.');
  const count = kind => items.filter(x => x.kind === kind).length;
  const summary = provider === 'goodreads' ? `${count('book')} livros` : `${count('film')} filmes · ${count('series')} séries`;
  const known = new Set(db.media.map(m => m.remote));
  const updated = items.filter(x => known.has(x.remote)).length;
  const form = modal(providers[provider], `<div class="connect-preview"><strong>${summary}</strong>
    <p>${items.length - updated} novos · ${updated} já importados · ${skipped} ignorados</p></div>
    <div class="connect-list">${items.slice(0, 8).map(x => `<div><b>${esc(x.title)}</b><small>${esc(x.info)}</small></div>`).join('')}
    ${items.length > 8 ? `<small>e mais ${items.length - 8} títulos</small>` : ''}</div>
    <p class="connect-copy">A atualização mantém o maior progresso e não exclui títulos. Você pode desfazer com Ctrl + Z.</p>`, () => {
    if (!store.online) return notice('Sem internet: a importação não foi salva.');
    // O perfil pode ter mudado enquanto a prévia estava aberta.
    const current = new Map(db.media.filter(m => m.remote).map(m => [m.remote, m]));
    const fresh = [];
    for (const row of items) {
      const local = current.get(row.remote), merged = merge(local, row, uid);
      if (local) Object.assign(local, merged);
      else fresh.push(merged);
    }
    db.media = fresh.concat(db.media);
    db.importedAt = { ...db.importedAt, [provider]: today() };
    save();
    go('media');
    notice(`Salvando ${items.length} títulos do ${providers[provider]}…`);
  }, 'Importar');
  form.classList.add('connect-dialog');
}

document.addEventListener('click', event => {
  const provider = event.target.closest('button[data-connect]')?.dataset.connect;
  if (!provider) return;
  if (isDemo) return message('Perfil pessoal', 'Entre no seu perfil para importar títulos. A demonstração fica separada.');
  fromFile(provider);
});
