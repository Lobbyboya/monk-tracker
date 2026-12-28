import './ui/base.css';
import { loginPage } from './auth/login';
import * as app from './core/app';
import { DemoBackend, RemoteBackend, type Backend } from './core/backend';
import { clearCache, profileCache } from './core/cache';
import { shift, today } from './core/dates';
import { exportFile } from './core/legacy';
import type { Snapshot } from './core/model';
import type { Stored } from './core/ops';
import { Store } from './core/store';
import { supabase } from './core/supabase';
import { Activity } from './features/activity/activity';
import { areaPage, entryForm, preferences, wellnessForm } from './features/areas/areas';
import { Finance } from './features/finance/finance';
import { Focus } from './features/focus/focus';
import { demoProfile } from './features/habits/demo';
import { clearDrafts, dragging, Mood, seed as moods } from './features/habits/mood';
import { HabitsPage } from './features/habits/page';
import { boardDragging } from './features/home/board';
import { home } from './features/home/home';
import { menu } from './features/home/menu';
import { Import } from './features/import/import';
import { Planner } from './features/planner/planner';
import { searchBar } from './features/search/search';
import { afterModal, closeModal, fromHtml, h, modal, modalOpen, notice, redraw } from './ui/dom';
import { icon, type Glyph } from './ui/icons';
import { isDark, onThemeChange, toggleTheme } from './ui/theme';

const DEMO = 'monk:demo-2', MODE = 'monk:mode', USER = 'monk:user';
const header = document.querySelector('header')!, main = document.querySelector('main')!;
const nav = h('nav', { 'aria-label': 'Menu principal' }), tools = h('div', { class: 'tools' });

const search = searchBar();
main.before(search);

interface Session { store: Store; backend: Backend; user: string | null; channel?: BroadcastChannel }
let session: Session | null = null;

/* ---------- desenho ---------- */

/** Um desenho pedido enquanto um módulo estava na mão. */
let pendingDraw = false;

const pages: { [route: string]: () => string | Node } = {
  home, habits: () => app.habits.draw(), mood: Mood.page, tasks: Planner.tasksPage, agenda: Planner.agendaPage, goals: Focus.goalsPage,
  media: Focus.mediaPage, finance: Finance.page, activity: Activity.page, settings: preferences
};

function draw() {
  if (!session) return;
  if (boardDragging()) { pendingDraw = true; return; }
  pendingDraw = false;
  const { store } = session;
  if (!store.data) {
    if (store.error) redraw(main, message('Não foi possível abrir seus dados', store.error));
    else if (!store.online) redraw(main, message('Sem internet', 'Conecte-se uma vez para baixar seus dados neste aparelho.'));
    return;
  }
  // Uma atualização em segundo plano não apaga o nome que está sendo digitado.
  if (!app.db) { if (!main.querySelector('form.welcome')) redraw(main, welcome()); return; }
  Activity.boot(session.user ?? 'demo');
  drawHeader(store);
  search.hidden = app.route !== 'home';
  const { route } = app, content = pages[route] ? pages[route]() : areaPage(route);
  main.className = route === 'home' ? '' : 'details';
  redraw(main, typeof content === 'string' ? fromHtml(content) : content);
}

function drawHeader(store: Store) {
  const active = ['habits', 'mood'].includes(app.route) ? 'health' : app.route;
  if (!nav.isConnected) header.replaceChildren(nav, tools);
  if (nav.dataset.active !== active) {
    nav.dataset.active = active;
    redraw(nav, ...menu.map(([id, title, symbol]) => h('button', { type: 'button', 'data-go': id, 'aria-current': id === active ? 'page' : null }, icon(symbol as Glyph, 12), title)));
    nav.querySelector('[aria-current]')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  }
  const badge = (text: string, warning = false) => h('span', { class: `badge${warning ? ' is-warning' : ''}`, role: 'status' }, text);
  const tool = (key: string, label: string, glyph: Glyph, enabled: boolean, onclick: () => void, className = '') =>
    h('button', { type: 'button', class: `round ${className}`, 'data-key': key, 'aria-label': label, title: label, disabled: !enabled, onclick }, icon(glyph, 14));
  redraw(tools, ...[
    app.isDemo ? badge('Demonstração') : !store.online ? badge('Sem internet · só leitura', true) : store.error ? badge('Dados desatualizados', true) : null,
    tool('undo', 'Desfazer', 'undo', store.canUndo && store.online, () => void store.undo()),
    tool('redo', 'Refazer', 'redo', store.canRedo && store.online, () => void store.redo()),
    tool('theme', isDark() ? 'Usar modo claro' : 'Usar modo escuro', isDark() ? 'sun' : 'moon', true, () => { toggleTheme(); drawHeader(store); }),
    tool('sections', 'Todas as seções', 'layout-grid', true, sections, 'nav-all')
  ].filter(x => x !== null));
}

/** Dados novos da gravação ou do servidor. Espera um formulário aberto ou um arraste terminar. */
let waiting = false;
let shown = '';
function change() {
  if (!session) return;
  if (modalOpen() && app.db) return afterModal(change);
  if (dragging() || boardDragging()) { waiting = true; return; }
  waiting = false;
  const { store } = session, status = [store.online, store.error, store.canUndo, store.canRedo].join();
  if (app.sync() || status !== shown || !app.db) { shown = status; draw(); }
}
for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => setTimeout(() => { if (waiting) change(); if (pendingDraw) draw(); }));

const message = (title: string, text: string) => h('section', { class: 'card message' }, h('h1', null, title), h('p', null, text),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'secondary', onclick: logout }, 'Sair'),
    h('button', { type: 'button', class: 'primary', onclick: () => void session?.store.refresh() }, 'Tentar de novo')));

/** Primeiro acesso: a conta existe, mas ainda não tem perfil. */
function welcome() {
  const name = h('input', { type: 'text', required: true, maxlength: 24, pattern: '.*\\S.*', autocomplete: 'given-name' });
  return h('form', {
    class: 'card message welcome', onsubmit: async (event: Event) => {
      event.preventDefault();
      try { await session!.backend.create(name.value.trim()); } catch (error) { notice(`Não foi possível criar o perfil. ${(error as Error).message}`); }
      await session?.store.refresh();
    }
  }, h('h1', null, 'Boas-vindas'), h('label', null, 'Como podemos chamar você?', name), h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'primary' }, 'Começar')));
}

/* ---------- sessão ---------- */

function close() {
  session?.store.dispose();
  session?.channel?.close();
  session = null;
  if (modalOpen()) closeModal();
  clearDrafts();
  delete nav.dataset.active;
  shown = '';
  search.hidden = false;
  header.replaceChildren();
  main.replaceChildren();
}

function open(user: string | null, backend: Backend) {
  close();
  // Cache e mensagens entre abas ficam separados por projeto e usuário.
  const key = `${import.meta.env.VITE_SUPABASE_URL}|${user}`, channel = user === null ? undefined : new BroadcastChannel(key);
  const store = new Store(backend, { change, notice, saved: () => channel?.postMessage('changed') }, user === null ? undefined : profileCache(key));
  session = { store, backend, user, channel };
  app.attach({ store, isDemo: user === null, draw, habits: new HabitsPage(store, draw, () => app.go('habits')) });
  if (channel) channel.onmessage = () => void store.refresh();
  void store.start();
}

function showLogin() {
  close();
  main.className = 'details';
  main.replaceChildren(loginPage(supabase, enterDemo));
}

function openDemo() {
  let saved: Stored | null = null;
  try { saved = JSON.parse(localStorage.getItem(DEMO) ?? 'null'); } catch { /* recomeça com os exemplos */ }
  const t = today(), examples = () => demoProfile(t, { moods: moods(), ...Planner.seed(), ...Finance.seed(), ...Focus.seed(), wellness: { [t]: { steps: 4600, sleep: 7.5 }, [shift(t, -1)]: { steps: 6200, sleep: 7 } } });
  open(null, new DemoBackend(saved ?? examples(), s => localStorage.setItem(DEMO, JSON.stringify(s))));
}
function enterDemo() { localStorage.setItem(MODE, 'demo'); start(); }
function resetDemo() { localStorage.removeItem(DEMO); openDemo(); }
function leaveDemo() { localStorage.removeItem(MODE); close(); start(); }

async function forget() {
  localStorage.removeItem(USER);
  await clearCache().catch(() => {});
}
async function logout() {
  close();
  await forget();
  await supabase?.auth.signOut({ scope: 'local' });
  start();
}

function enter(user: string) {
  if (session?.user === user) return;
  const previous = localStorage.getItem(USER);
  localStorage.setItem(USER, user);
  if (previous && previous !== user) void clearCache().catch(() => {}).then(() => open(user, new RemoteBackend(supabase!)));
  else open(user, new RemoteBackend(supabase!));
}

function start() {
  if (localStorage.getItem(MODE) === 'demo') return openDemo();
  if (!supabase) return showLogin();
  // Quem não saiu da conta vê o cache na hora; as gravações esperam a primeira leitura.
  const remembered = localStorage.getItem(USER);
  if (remembered) enter(remembered);
  void supabase.auth.getSession().then(({ data, error }) => {
    if (localStorage.getItem(MODE) === 'demo') return;
    if (data.session) enter(data.session.user.id);
    // Sem internet a sessão pode não renovar: mantém a leitura do cache.
    else if (!remembered || !(error?.name === 'AuthRetryableFetchError' || !navigator.onLine)) void forget().then(showLogin);
  });
}

supabase?.auth.onAuthStateChange((event, current) => {
  if (localStorage.getItem(MODE) === 'demo') return;
  // Fora do callback: chamadas ao cliente aqui dentro travariam a autenticação.
  setTimeout(() => {
    if (event === 'SIGNED_IN' && current) enter(current.user.id);
    if (event === 'SIGNED_OUT' && session) void forget().then(showLogin);
  });
});

/* ---------- ações ---------- */

function sections() {
  const form = modal('Todas as seções', [h('div', { class: 'menu-grid' }, menu.map(([id, title, symbol]) =>
    h('button', { type: 'button', 'data-go': id }, icon(symbol as Glyph), title)))], () => {});
  form.querySelector('.form-actions')!.remove();
}
function focusSearch() {
  if (app.route !== 'home') app.go('home');
  search.querySelector('input')!.focus();
}
function shortcuts() {
  const list = [['Arrastar', 'Mover um módulo do painel'], ['N', 'Nova tarefa'], ['H', 'Novo hábito'], ['D', 'Escrever no diário'], ['/', 'Pesquisar na web'], ['Ctrl + Z', 'Desfazer'], ['Ctrl + Shift + Z', 'Refazer'], ['Esc', 'Voltar ou fechar'], ['?', 'Ver os atalhos']];
  modal('Atalhos de teclado', list.map(([key, label]) => h('p', { class: 'shortcut' }, h('kbd', null, key), label)), () => {}, 'Entendi');
}
function download() {
  const link = h('a', { href: URL.createObjectURL(new Blob([exportFile(session!.store.data as Snapshot)], { type: 'application/json' })), download: `monk-tracker-${today()}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}
const actions: { [name: string]: () => void } = {
  task: Planner.addTask, event: Planner.addEvent, expense: () => Finance.add(), journal: () => entryForm('journal'), wellness: () => wellnessForm(today()),
  rename: () => void modal('Editar perfil', [h('label', null, 'Nome', h('input', { type: 'text', name: 'name', required: true, maxlength: 24, value: app.db.name }))],
    data => { app.db.name = data.name; app.save(); }),
  'import-ticktick': Import.ticktick, 'import-bank': Import.bank, 'import-goodreads': Import.goodreads, 'import-trakt': Import.trakt, 'import-backup': Import.backup,
  shortcuts, export: download, 'open-demo': enterDemo, 'leave-demo': leaveDemo, 'reset-demo': resetDemo, logout: () => void logout()
};
document.addEventListener('click', event => {
  const data = (event.target as Element).closest('button')?.dataset;
  if (!data || !app.db) return;
  if (data.go) app.go(data.go);
  if (data.do) actions[data.do]?.();
});
document.addEventListener('keydown', event => {
  if (!session || !app.db || modalOpen() || event.repeat || event.isComposing || event.altKey) return;
  if ((event.target as Element).matches('input, textarea, select, [contenteditable]')) return;
  const key = event.key.toLowerCase(), { store } = session;
  const command = event.ctrlKey || event.metaKey ? key === 'z' ? () => void (event.shiftKey ? store.redo() : store.undo()) : null
    : { n: Planner.addTask, h: () => app.habits.form(), d: actions.journal, '/': focusSearch, '?': shortcuts, escape: () => app.go('home') }[key];
  if (!command) return;
  event.preventDefault();
  command();
});
header.addEventListener('wheel', event => {
  if (nav.scrollWidth <= nav.clientWidth || !event.deltaY) return;
  nav.scrollLeft += event.deltaY;
  event.preventDefault();
}, { passive: false });

const refresh = () => { if (session?.user) void session.store.refresh(); };
window.addEventListener('focus', refresh);
onThemeChange(() => { if (session?.store.data && app.db) drawHeader(session.store); });
window.addEventListener('online', refresh);
let day = today();
setInterval(() => {
  if (session && !session.store.online) refresh();
  if (today() !== day && !modalOpen()) { day = today(); draw(); }
}, 30_000);

start();
