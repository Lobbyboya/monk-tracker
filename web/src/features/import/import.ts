import './import.css';
import { db, isDemo, notice, save, store, today } from '../../core/app';
import { h, modal } from '../../ui/dom';
import { Finance } from '../finance/finance';
import { Focus } from '../focus/focus';
import { Planner } from '../planner/planner';
import { applyBackup, DAY_LABELS, KINDS, readBackup, type Kind } from './backup';
import { stableId } from './csv';
import { mergeTitle, readGoodreads } from './goodreads';
import { guessCategory, readOfx } from './ofx';
import { readTickTick, type TickTickTask } from './ticktick';
import { readTrakt } from './trakt';

const MAX_SIZE = 25 * 1024 * 1024;
const MAX_ITEMS = 10_000;
const plural = (n: number, one: string, many: string) => `${n.toLocaleString('pt-BR')} ${n === 1 ? one : many}`;
const shortDate = (iso: string) => iso.split('-').reverse().join('/');
const hint = (...children: (Node | string)[]) => h('p', { class: 'connect-copy' }, ...children);
const link = (href: string, label: string) => h('a', { class: 'connect-link', href, target: '_blank', rel: 'noreferrer' }, label);
const steps = (...items: (Node | string)[]) => h('ol', { class: 'import-steps' }, items.map(i => h('li', null, i)));
const summary = (title: string, ...details: (string | false)[]) =>
  h('div', { class: 'connect-preview' }, h('strong', null, title), details.filter(d => d !== false).map(d => h('p', null, d)));

/** Bancos brasileiros ainda exportam em Windows-1252. */
export function decodeText(bytes: ArrayBuffer): string {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('windows-1252').decode(bytes); }
}

function message(title: string, text: string) {
  modal(title, [hint(text)], () => {}, 'Entendi').querySelector('.form-actions .secondary')!.remove();
}
/** Pede o arquivo, lê neste computador e abre a prévia. */
function choose(title: string, accept: string, help: Node[], read: (text: string) => void) {
  if (isDemo) return message(title, 'Você está na demonstração. Em Ajustes, escolha “Usar minha conta” para importar os seus dados.');
  if (!store.online) return message(title, 'Você está sem internet. Conecte-se para importar.');
  const file = h('input', { type: 'file', required: true, accept });
  modal(title, [...help, h('label', null, 'Arquivo', file), hint('O arquivo é lido neste computador. Você confere tudo antes de salvar.')], async () => {
    const chosen = file.files![0]!;
    if (chosen.size > MAX_SIZE) return message(title, 'O arquivo passa de 25 MB. Exporte um período menor.');
    try { read(decodeText(await chosen.arrayBuffer())); } catch (error) { message(title, (error as Error).message); }
  }, 'Conferir').classList.add('connect-dialog');
}

/** Grava e só confirma quando os itens estão no servidor. */
async function finish(table: 'tasks' | 'expenses' | 'media', id: string, text: string) {
  notice('Importando…');
  await save();
  if (store.online && store.data?.[table].some(row => row.id === id && row.version > 0)) notice(text);
}

/* ---------- TickTick ---------- */

function ticktick() {
  choose('Importar do TickTick', '.csv,text/csv', [steps(
    h('span', null, 'Entre em ', link('https://ticktick.com/webapp/', 'ticktick.com'), ' pelo navegador. No aplicativo do celular não aparece.'),
    'Clique na sua foto e abra Settings › Account › Backup & Import (Configurações › Conta › Backup).',
    'Clique em Generate Backup (Gerar backup) e escolha aqui o arquivo baixado.')], text => {
    const file = readTickTick(text), known = new Set(db.tasks.map((t: { id: string }) => t.id));
    const fresh = file.tasks.filter(t => !known.has(t.id)), already = file.tasks.length - fresh.length;
    if (!fresh.length) return message('TickTick', already ? 'Todas as tarefas deste arquivo já estão no Monk Tracker.' : 'Nenhuma tarefa encontrada no arquivo.');
    const lists = [...Map.groupBy(fresh, t => t.list)], open = (t: TickTickTask) => !t.done;
    const boxes = lists.map(([name, tasks]) => {
      const box = h('input', { type: 'checkbox', checked: tasks.some(open) });
      return { name, box, row: h('label', { class: 'import-check' }, box, h('span', null, name), h('small', null, plural(tasks.filter(open).length, 'pendente', 'pendentes'))) };
    });
    const undated = h('select', null, h('option', { value: 'today' }, 'Colocar para hoje'), h('option', { value: 'skip' }, 'Não importar'));
    const finished = h('input', { type: 'checkbox' }), total = h('strong', { role: 'status' });
    const picked = () => {
      const chosen = new Set(boxes.filter(b => b.box.checked).map(b => b.name));
      return fresh.filter(t => chosen.has(t.list) && (finished.checked || !t.done) && (t.date || undated.value === 'today'));
    };
    const withoutDate = fresh.filter(t => open(t) && !t.date).length, completed = fresh.filter(t => t.done).length;
    const form = modal('Tarefas do TickTick', [
      h('div', { class: 'connect-preview' }, total,
        already ? h('p', null, `${plural(already, 'já está', 'já estão')} no Monk Tracker e não ${already === 1 ? 'será alterada' : 'serão alteradas'}`) : null,
        file.skipped ? h('p', null, `${plural(file.skipped, 'item ignorado', 'itens ignorados')}: notas, tarefas canceladas ou sem título`) : null,
        file.onceOnly ? h('p', null, `${plural(file.onceOnly, 'tarefa tem repetição', 'tarefas têm repetição')} que o app não faz (por exemplo, a cada 2 semanas) e ${file.onceOnly === 1 ? 'entra' : 'entram'} uma vez só`) : null),
      h('div', { class: 'import-list', role: 'group', 'aria-label': 'Listas do TickTick' }, boxes.map(b => b.row)),
      ...(withoutDate ? [h('label', null, `Sem data no TickTick (${withoutDate})`, undated)] : []),
      ...(completed ? [h('label', { class: 'import-check' }, finished, h('span', null, 'Trazer também as concluídas'), h('small', null, String(completed)))] : []),
      hint('Lembretes não são importados. Nada muda no TickTick, e você pode desfazer depois.')
    ], () => {
      const now = new Set(db.tasks.map((t: { id: string }) => t.id)), tasks = picked().filter(t => !now.has(t.id));
      if (!tasks.length) return;
      db.tasks.push(...tasks.map(t => ({ ...t, date: t.date ?? today() })));
      Planner.showAll();
      void finish('tasks', tasks.at(-1)!.id, `${plural(tasks.length, 'tarefa importada', 'tarefas importadas')} do TickTick`);
    }, 'Importar');
    const update = () => {
      const n = picked().length;
      total.textContent = `${plural(n, 'tarefa', 'tarefas')} para importar`;
      form.querySelector<HTMLButtonElement>('[type=submit]')!.disabled = !n || n > MAX_ITEMS;
      if (n > MAX_ITEMS) total.textContent += ` · o limite é ${MAX_ITEMS.toLocaleString('pt-BR')} por vez`;
    };
    form.addEventListener('change', update);
    update();
  });
}

/* ---------- extrato do banco ---------- */

const money = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

function bank() {
  choose('Importar extrato do banco', '.ofx,application/x-ofx', [hint('No site ou aplicativo do banco, abra o extrato ou a fatura e exporte em OFX. Alguns bancos chamam esse formato de Money.')], text => {
    const file = readOfx(text), known = new Set(db.expenses.map((e: { id: string }) => e.id));
    const fresh = file.expenses.filter(e => !known.has(e.id)).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0), already = file.expenses.length - fresh.length;
    if (!fresh.length) return message('Extrato do banco', already ? 'Todos os gastos deste extrato já estão no Monk Tracker.' : 'Nenhum gasto encontrado neste extrato.');
    if (fresh.length > MAX_ITEMS) return message('Extrato do banco', `O extrato tem ${fresh.length.toLocaleString('pt-BR')} gastos. Exporte um período menor.`);
    const same = new Set(db.expenses.map((e: { date: string; amount: number }) => `${e.date} ${e.amount}`));
    const rows = fresh.map(e => {
      const similar = same.has(`${e.date} ${e.amount}`), box = h('input', { type: 'checkbox', checked: !similar, 'aria-label': `Importar ${e.title}` });
      const guess = guessCategory(e.title, db.expenses);
      const category = h('select', { 'aria-label': `Categoria de ${e.title}` }, db.financeCategories.map((c: { id: string; name: string }) => h('option', { value: c.id, selected: c.id === guess }, c.name)));
      return { e, box, category, row: h('div', { class: 'import-row' }, box,
        h('div', null, h('b', null, e.title), h('small', null, `${shortDate(e.date)} · ${e.payment}${similar ? ' · parecido com um gasto que você já tem' : ''}`)), h('span', null, money(e.amount)), category) };
    });
    const total = h('strong', { role: 'status' });
    const form = modal('Gastos do extrato', [
      h('div', { class: 'connect-preview' }, total,
        already ? h('p', null, `${plural(already, 'já importado', 'já importados')} antes`) : null,
        file.received ? h('p', null, `${plural(file.received, 'entrada de dinheiro ignorada', 'entradas de dinheiro ignoradas')}`) : null,
        file.skipped ? h('p', null, `${plural(file.skipped, 'lançamento ilegível', 'lançamentos ilegíveis')}`) : null),
      hint('Desmarque o que não é gasto, como transferências entre contas suas e o pagamento da fatura do cartão.'),
      h('div', { class: 'import-list' }, rows.map(r => r.row))
    ], () => {
      const now = new Set(db.expenses.map((e: { id: string }) => e.id));
      const expenses = rows.filter(r => r.box.checked && !now.has(r.e.id)).map(r => ({ ...r.e, category: r.category.value, note: '' }));
      if (!expenses.length) return;
      db.expenses.unshift(...expenses);
      Finance.show(expenses[0]!.date.slice(0, 7));
      void finish('expenses', expenses[0]!.id, `${plural(expenses.length, 'gasto importado', 'gastos importados')}`);
    }, 'Importar');
    form.classList.add('connect-dialog');
    const update = () => {
      const chosen = rows.filter(r => r.box.checked);
      total.textContent = `${plural(chosen.length, 'gasto', 'gastos')} · ${money(chosen.reduce((sum, r) => sum + r.e.amount, 0))}`;
      form.querySelector<HTMLButtonElement>('[type=submit]')!.disabled = !chosen.length;
    };
    form.addEventListener('change', update);
    update();
  });
}

/* ---------- Goodreads ---------- */

function goodreads() {
  choose('Importar do Goodreads', '.csv,text/csv', [steps(
    h('span', null, 'Abra a ', link('https://www.goodreads.com/review/import', 'página de exportação do Goodreads'), '.'),
    'Clique em Export Library e espere o link do arquivo aparecer.', 'Baixe o arquivo e escolha-o aqui.')], text => {
    const { books, skipped } = readGoodreads(text);
    if (!books.length) return message('Goodreads', 'Nenhum livro encontrado no arquivo.');
    if (books.length > MAX_ITEMS) return message('Goodreads', `O arquivo tem mais de ${MAX_ITEMS.toLocaleString('pt-BR')} livros.`);
    const mine = () => new Map<string, any>(db.media.filter((m: any) => m.remote).map((m: any) => [m.remote, m]));
    const known = mine(), updates = books.filter(b => known.has(b.remote)).length;
    modal('Livros do Goodreads', [
      summary(plural(books.length, 'livro', 'livros'), `${plural(books.length - updates, 'novo', 'novos')} · ${plural(updates, 'já importado', 'já importados')}`,
        skipped > 0 && plural(skipped, 'linha ignorada', 'linhas ignoradas')),
      h('div', { class: 'connect-list' }, books.slice(0, 8).map(b => h('div', null, h('b', null, b.title), h('small', null, b.info))),
        books.length > 8 ? h('small', null, `e mais ${books.length - 8}`) : null),
      hint('Livros já importados mantêm o maior progresso, e nenhum título é excluído.')
    ], () => {
      const current = mine(), fresh = [];
      for (const book of books) {
        const old = current.get(book.remote);
        if (old) Object.assign(old, mergeTitle(old, book));
        else fresh.push({ ...book, id: stableId('goodreads', book.remote) });
      }
      // Um id pode ter sobrado de um livro cujo vínculo foi removido.
      const ids = new Set(db.media.map((m: any) => m.id)), added = fresh.filter(b => !ids.has(b.id));
      db.media.unshift(...added);
      db.importedAt = { ...db.importedAt, goodreads: today() };
      const id = added[0]?.id ?? current.get(books[0]!.remote)?.id;
      Focus.showLibrary('book');
      void finish('media', id, `Goodreads: ${plural(added.length, 'livro novo', 'livros novos')}`);
    }, 'Importar').classList.add('connect-dialog');
  });
}

/* ---------- Trakt ---------- */

function trakt() {
  const list = h('select', null, h('option', { value: 'watched' }, 'Já assisti'), h('option', { value: 'watchlist' }, 'Para assistir'));
  choose('Importar do Trakt', '.json,application/json', [steps(
    h('span', null, 'Abra os ', link('https://app.trakt.tv/settings/data', 'dados da sua conta no Trakt'), ' e peça a exportação.'),
    'Extraia o arquivo baixado e escolha aqui uma lista de filmes ou séries em JSON.'), h('label', null, 'O que há nesta lista', list)], text => {
    const { titles, skipped } = readTrakt(text, list.value === 'watched');
    if (!titles.length) return message('Trakt', 'Nenhum filme ou série encontrado no arquivo.');
    if (titles.length > MAX_ITEMS) return message('Trakt', `O arquivo tem mais de ${MAX_ITEMS.toLocaleString('pt-BR')} títulos.`);
    const mine = () => new Map<string, any>(db.media.filter((m: any) => m.remote).map((m: any) => [m.remote, m]));
    const known = mine(), updates = titles.filter(t => known.has(t.remote)).length, films = titles.filter(t => t.kind === 'film').length;
    modal('Filmes e séries do Trakt', [
      summary(`${plural(films, 'filme', 'filmes')} · ${plural(titles.length - films, 'série', 'séries')}`, `${plural(titles.length - updates, 'novo', 'novos')} · ${plural(updates, 'já importado', 'já importados')}`,
        skipped > 0 && plural(skipped, 'item ignorado', 'itens ignorados')),
      h('div', { class: 'connect-list' }, titles.slice(0, 8).map(t => h('div', null, h('b', null, t.title), h('small', null, t.info))),
        titles.length > 8 ? h('small', null, `e mais ${titles.length - 8}`) : null),
      hint('Títulos já importados mantêm o maior progresso, e nenhum é excluído.')
    ], () => {
      const current = mine(), ids = new Set(db.media.map((m: any) => m.id)), added = [];
      for (const title of titles) {
        const old = current.get(title.remote), id = stableId('trakt', title.remote);
        if (old) Object.assign(old, mergeTitle(old, title));
        else if (!ids.has(id)) added.push({ ...title, id });
      }
      db.media.unshift(...added);
      db.importedAt = { ...db.importedAt, trakt: today() };
      const id = added[0]?.id ?? current.get(titles[0]!.remote)?.id;
      Focus.showLibrary(titles[0]!.kind);
      void finish('media', id, `Trakt: ${plural(added.length, 'título novo', 'títulos novos')}`);
    }, 'Importar').classList.add('connect-dialog');
  });
}

/* ---------- backup do app antigo ---------- */

function backup() {
  choose('Importar backup', '.json,application/json', [steps(
    h('span', null, 'No app antigo (para computador), o arquivo fica em ', h('code', null, '~/.local/share/ritmo/dados.json'), '. Na janela de escolha, digite esse caminho ou mostre os arquivos ocultos com Ctrl+H.'),
    'Também serve o arquivo baixado em “Cópia dos seus dados”.')], text => {
    const preview = readBackup(text, db);
    const kinds = KINDS.filter(([kind]) => preview.fresh[kind].length > 0);
    const extraDays = Object.values(preview.days).reduce((a, b) => a + b, 0);
    if (!kinds.length && !preview.logs && !extraDays) return message('Backup', 'Tudo o que está neste arquivo já está na sua conta.');
    const boxes = kinds.map(([kind, one, many]) => {
      const items = preview.fresh[kind], box = h('input', { type: 'checkbox', checked: true });
      const sample = items.slice(0, 3).map(i => i.title ?? i.name ?? '').filter(Boolean).join(' · ');
      return { kind, box, row: h('label', { class: 'import-check' }, box, h('span', null, plural(items.length, one, many)), h('small', null, sample + (items.length > 3 ? '…' : ''))) };
    });
    const logs = h('input', { type: 'checkbox', checked: true }), days = h('input', { type: 'checkbox', checked: true });
    const dayText = Object.entries(preview.days).filter(([, n]) => n).map(([key, n]) => `${n} de ${DAY_LABELS[key]}`).join(', ');
    modal(`Backup de ${preview.name || 'perfil sem nome'}`, [
      summary('O que ainda não está na sua conta', preview.issues > 0 && `${plural(preview.issues, 'campo inválido foi ignorado', 'campos inválidos foram ignorados')}`),
      h('div', { class: 'import-list', role: 'group', 'aria-label': 'O que importar' }, boxes.map(b => b.row),
        preview.logs ? h('label', { class: 'import-check' }, logs, h('span', null, 'Dias marcados em hábitos que você já tem'), h('small', null, String(preview.logs))) : null,
        extraDays ? h('label', { class: 'import-check' }, days, h('span', null, 'Outros registros por dia'), h('small', null, dayText)) : null),
      hint('Só acrescenta: nada que já está na conta é alterado ou apagado. Você pode desfazer depois.')
    ], () => {
      const chosen = new Set<Kind>(boxes.filter(b => b.box.checked).map(b => b.kind));
      const added = applyBackup(db, preview, chosen, { logs: !!preview.logs && logs.checked, days: !!extraDays && days.checked });
      if (!added) return;
      notice('Importando…');
      void save().then(() => { if (store.online) notice(`Backup: ${plural(added, 'item importado', 'itens importados')}`); });
    }, 'Importar').classList.add('connect-dialog');
  });
}

export const Import = { ticktick, bank, goodreads, trakt, backup };
