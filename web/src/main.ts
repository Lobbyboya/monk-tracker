import './ui/base.css';
import { loginPage } from './auth/login';
import { DemoBackend, RemoteBackend, type Backend } from './core/backend';
import { clearCache, profileCache } from './core/cache';
import { today } from './core/dates';
import type { Stored } from './core/ops';
import { Store } from './core/store';
import { supabase } from './core/supabase';
import { demoProfile } from './features/habits/demo';
import { HabitsPage } from './features/habits/page';
import { closeModal, h, modalOpen, notice, redraw } from './ui/dom';
import { icon } from './ui/icons';

const DEMO = 'monk:demo', MODE = 'monk:mode', USER = 'monk:user';
const header = document.querySelector('header')!, main = document.querySelector('main')!;

interface Session { store: Store; backend: Backend; page: HabitsPage; user: string | null; channel?: BroadcastChannel }
let session: Session | null = null;

function render() {
  if (!session) return;
  const { store, page, user } = session, data = store.data;
  if (!data) {
    if (store.error) redraw(main, message('Não foi possível abrir seus dados', store.error));
    else if (!store.online) redraw(main, message('Sem internet', 'Conecte-se uma vez para baixar seus dados neste aparelho.'));
    return;
  }
  const status = user === null ? h('span', { class: 'badge' }, 'Demonstração')
    : !store.online ? h('span', { class: 'badge is-warning', role: 'status' }, 'Sem internet · somente leitura')
      : store.error ? h('span', { class: 'badge is-warning', role: 'status' }, 'Dados desatualizados') : null;
  const tool = (key: string, label: string, glyph: 'undo' | 'redo', enabled: boolean, onclick: () => void) =>
    h('button', { type: 'button', class: 'round', 'data-key': key, 'aria-label': label, title: label, disabled: !enabled || !store.online, onclick }, icon(glyph, 15));
  redraw(header, ...[h('strong', null, 'Monk Tracker'), status, h('span', { class: 'spacer' }), h('span', { class: 'who' }, data.profile?.name),
    tool('undo', 'Desfazer', 'undo', store.canUndo, () => void store.undo()), tool('redo', 'Refazer', 'redo', store.canRedo, () => void store.redo()),
    user === null && h('button', { type: 'button', class: 'secondary', 'data-key': 'reset', onclick: resetDemo }, 'Reiniciar'),
    h('button', { type: 'button', class: 'secondary', 'data-key': 'leave', onclick: user === null ? leaveDemo : logout }, user === null ? 'Usar minha conta' : 'Sair')]
    .filter(x => !!x));
  if (data.profile) redraw(main, page.draw());
  // Uma atualização em segundo plano não apaga o nome que está sendo digitado.
  else if (!main.querySelector('form.welcome')) redraw(main, welcome());
}

const message = (title: string, text: string) => h('section', { class: 'card' }, h('h1', null, title), h('p', null, text),
  h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'secondary', onclick: logout }, 'Sair'),
    h('button', { type: 'button', class: 'primary', onclick: () => void session?.store.refresh() }, 'Tentar de novo')));

/** Primeiro acesso: a conta existe, mas ainda não tem perfil. */
function welcome() {
  const name = h('input', { type: 'text', required: true, maxlength: 24, pattern: '.*\\S.*', autocomplete: 'given-name' });
  return h('form', {
    class: 'card login welcome', onsubmit: async (event: Event) => {
      event.preventDefault();
      try { await session!.backend.create(name.value.trim()); } catch (error) { notice(`Não foi possível criar o perfil. ${(error as Error).message}`); }
      await session?.store.refresh();
    }
  }, h('h1', null, 'Boas-vindas'), h('label', null, 'Como podemos chamar você?', name), h('div', { class: 'form-actions' }, h('button', { type: 'submit', class: 'primary' }, 'Começar')));
}

function close() {
  session?.store.dispose();
  session?.channel?.close();
  session = null;
  if (modalOpen()) closeModal();
  header.replaceChildren();
  main.replaceChildren();
}

function open(user: string | null, backend: Backend) {
  close();
  // Cache e mensagens entre abas ficam separados por projeto e usuário.
  const key = `${import.meta.env.VITE_SUPABASE_URL}|${user}`, channel = user === null ? undefined : new BroadcastChannel(key);
  const store = new Store(backend, { change: render, notice, saved: () => channel?.postMessage('changed') }, user === null ? undefined : profileCache(key));
  session = { store, backend, user, channel, page: new HabitsPage(store, render) };
  if (channel) channel.onmessage = () => void store.refresh();
  void store.start();
}

function showLogin() {
  close();
  main.replaceChildren(loginPage(supabase, () => { localStorage.setItem(MODE, 'demo'); start(); }));
}

function openDemo() {
  let saved: Stored | null = null;
  try { saved = JSON.parse(localStorage.getItem(DEMO) ?? 'null'); } catch { /* recomeça com os exemplos */ }
  open(null, new DemoBackend(saved ?? demoProfile(today()), s => localStorage.setItem(DEMO, JSON.stringify(s))));
}
function resetDemo() { localStorage.removeItem(DEMO); openDemo(); }
function leaveDemo() { localStorage.removeItem(MODE); start(); }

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

const refresh = () => { if (session?.user) void session.store.refresh(); };
window.addEventListener('focus', refresh);
window.addEventListener('online', refresh);
setInterval(() => { if (session && !session.store.online) refresh(); }, 30_000);

let day = today();
setInterval(() => { if (today() !== day && !modalOpen()) { day = today(); render(); } }, 30_000);

document.addEventListener('keydown', event => {
  if (!session?.store.data?.profile || modalOpen() || event.repeat || event.isComposing || event.altKey) return;
  if ((event.target as Element).matches('input, textarea, select, [contenteditable]')) return;
  const key = event.key.toLowerCase(), command = event.ctrlKey || event.metaKey;
  if (command && key === 'z') void (event.shiftKey ? session.store.redo() : session.store.undo());
  else if (!command && key === 'h') session.page.form();
  else return;
  event.preventDefault();
});

start();
