/* Destino do link do e-mail: troca o código pela sessão e abre o app.
   É a única página da extensão que outros sites podem abrir, por isso fica separada. */
import './ui/base.css';
import { supabase } from './core/supabase';
import { h } from './ui/dom';

function show(title: string, text: string) {
  document.querySelector('main')!.replaceChildren(h('section', { class: 'card login' }, h('h1', null, title), h('p', null, text),
    h('div', { class: 'form-actions' }, h('a', { class: 'primary', href: 'index.html' }, 'Abrir o Monk Tracker'))));
}

async function finish() {
  // O Supabase devolve os erros na busca ou no fragmento.
  const params = new URLSearchParams(`${location.search.slice(1)}&${location.hash.slice(1)}`), code = params.get('code');
  history.replaceState(null, '', location.pathname);
  if (params.get('error_code') === 'otp_expired') return show('Link vencido ou já usado', 'Peça um novo link e abra o e-mail mais recente.');
  if (!supabase || !code) return show('Não foi possível entrar', 'Peça um novo link na tela de entrada.');
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) return show('Não foi possível entrar', 'Abra o link no mesmo navegador em que você pediu, usando o e-mail mais recente.');
  location.replace('index.html');
}

// Nunca dentro de outra página.
if (window.top === window) void finish();
