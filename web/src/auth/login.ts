import type { AuthError, SupabaseClient } from '@supabase/supabase-js';
import { h } from '../ui/dom';

function explain(error: AuthError): string {
  if (error.status === 429) return 'Muitos e-mails pedidos. O limite é baixo; tente de novo daqui a uma hora.';
  if (error.code === 'signup_disabled' || error.code === 'otp_disabled') return 'Este e-mail não tem acesso.';
  if (error.code === 'email_address_not_authorized') return 'O Supabase só envia para o e-mail da sua conta do Supabase. Use aquele.';
  if (error.name === 'AuthRetryableFetchError') return 'Sem conexão com o servidor. Verifique a internet.';
  return `Não foi possível entrar. ${error.message}`;
}

/** Entrada por link: o e-mail abre callback.html, e a sessão chega aqui por onAuthStateChange. */
export function loginPage(client: SupabaseClient | null, onDemo: () => void): HTMLElement {
  const card = h('section', { class: 'card login' });
  const demo = () => h('button', { type: 'button', class: 'secondary', onclick: onDemo }, 'Ver demonstração');

  function askEmail(value = '') {
    const email = h('input', { type: 'email', name: 'email', required: true, autocomplete: 'email', placeholder: 'voce@exemplo.com', value });
    const problem = h('p', { class: 'form-error', role: 'alert' }), button = h('button', { type: 'submit', class: 'primary' }, 'Enviar link');
    card.replaceChildren(h('h1', null, 'Monk Tracker'), h('form', {
      onsubmit: async (event: Event) => {
        event.preventDefault();
        button.disabled = true;
        problem.textContent = '';
        const address = email.value.trim();
        const { error } = await client!.auth.signInWithOtp({ email: address, options: { emailRedirectTo: new URL('callback.html', location.href).href } });
        button.disabled = false;
        if (error) problem.textContent = explain(error);
        else sent(address);
      }
    }, h('p', null, 'Entre com seu e-mail. Você recebe um link, sem precisar de senha.'), h('label', null, 'E-mail', email), problem,
      h('div', { class: 'form-actions' }, demo(), button)));
  }
  function sent(email: string) {
    card.replaceChildren(h('h1', null, 'Confira seu e-mail'),
      h('p', { role: 'status' }, `Enviamos um link para ${email}. Abra-o neste mesmo navegador. Se não chegar, olhe o spam.`),
      h('div', { class: 'form-actions' }, h('button', { type: 'button', class: 'secondary', onclick: () => askEmail(email) }, 'Voltar')));
  }

  if (client) askEmail();
  else card.append(h('h1', null, 'Monk Tracker'), h('p', null, 'Falta configurar a conexão com o Supabase em web/.env.local.'), demo());
  return card;
}
