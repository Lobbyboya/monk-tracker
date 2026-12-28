/* Modo claro ou escuro, guardado neste navegador. O primeiro valor é aplicado por public/theme.js. */
const KEY = 'monk:theme', root = document.documentElement;

export const isDark = () => root.dataset.theme === 'dark';
export function toggleTheme() {
  root.dataset.theme = isDark() ? 'light' : 'dark';
  localStorage.setItem(KEY, root.dataset.theme);
}
/** Acompanha a troca feita em outra aba. */
export function onThemeChange(callback: () => void) {
  window.addEventListener('storage', event => {
    if (event.key !== KEY) return;
    root.dataset.theme = event.newValue === 'dark' ? 'dark' : 'light';
    callback();
  });
}
