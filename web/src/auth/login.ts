import type { AuthError, SupabaseClient } from '@supabase/supabase-js';
import { h } from '../ui/dom';

function explain(error: AuthError): string {
  if (error.status === 429) return 'Muitos códigos pedidos. Aguarde alguns minutos e tente de novo.';
  if (error.code === 'otp_expired') return 'Código incorreto ou vencido. Confira o e-mail mais recente ou peça outro.';
  if (error.code === 'signup_disabled' || error.code === 'otp_disabled') return 'Este e-mail não tem acesso.';
  if (error.code === 'email_address_not_authorized') return 'O envio para este e-mail não está liberado no projeto do Supabase.';
  if (error.name === 'AuthRetryableFetchError') return 'Sem conexão com o servidor. Verifique a internet.';
  return `Não foi possível entrar. ${error.message}`;
}

/** Entrada por código: primeiro o e-mail, depois os números recebidos. A sessão chega por onAuthStateChange. */
export function loginPage(client: SupabaseClient | null, onDemo: () => void): HTMLElement {
  const card = h('section', { class: 'card login' });
  const demo = () => h('button', { type: 'button', class: 'secondary', onclick: onDemo }, 'Ver demonstração');

  function step(text: string, field: HTMLInputElement, label: string, action: string, submit: () => Promise<AuthError | null>, extra: Node) {
    const problem = h('p', { class: 'form-error', role: 'alert' });
    const button = h('button', { type: 'submit', class: 'primary' }, action);
    const form = h('form', {
      onsubmit: async (event: Event) => {
        event.preventDefault();
        button.disabled = true;
        problem.textContent = '';
        const error = await submit();
        button.disabled = false;
        if (error) problem.textContent = explain(error);
      }
    }, h('p', null, text), h('label', null, label, field), problem, h('div', { class: 'form-actions' }, extra, button));
    card.replaceChildren(h('h1', null, 'Monk Tracker'), form);
    if (card.isConnected) field.focus();
  }

  function askEmail(value = '') {
    const email = h('input', { type: 'email', name: 'email', required: true, autocomplete: 'email', placeholder: 'voce@exemplo.com', value });
    step('Entre com seu e-mail. Você recebe um código, sem precisar de senha.', email, 'E-mail', 'Enviar código', async () => {
      const { error } = await client!.auth.signInWithOtp({ email: email.value.trim() });
      if (!error) askCode(email.value.trim());
      return error;
    }, demo());
  }
  function askCode(email: string) {
    const code = h('input', { type: 'text', name: 'code', required: true, inputmode: 'numeric', autocomplete: 'one-time-code', pattern: '\\s*[0-9]{6}\\s*', maxlength: 8, title: 'Os 6 números do e-mail' });
    step(`Enviamos um código para ${email}. Confira também o spam.`, code, 'Código de 6 números', 'Entrar',
      async () => (await client!.auth.verifyOtp({ email, token: code.value.trim(), type: 'email' })).error,
      h('button', { type: 'button', class: 'secondary', onclick: () => askEmail(email) }, 'Voltar'));
  }

  if (client) askEmail();
  else card.append(h('h1', null, 'Monk Tracker'), h('p', null, 'Falta configurar a conexão com o Supabase em web/.env.local.'), demo());
  return card;
}
