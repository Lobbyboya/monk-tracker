import { readFileSync } from 'node:fs';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { darkMode } from './tools/dark';

/** Junta à página o manifest, o ícone e o script de segundo plano da extensão. */
function extension(supabaseUrl: string | undefined): Plugin {
  if (!supabaseUrl) throw new Error('Defina VITE_SUPABASE_URL em web/.env.local antes de gerar a extensão.');
  return {
    name: 'extension',
    generateBundle() {
      const manifest = JSON.parse(readFileSync('extension/manifest.json', 'utf8'));
      // A página só executa os próprios scripts e conversa com Supabase, GitHub GraphQL e o sync local de tokens.
      manifest.content_security_policy = {
        extension_pages: `script-src 'self'; object-src 'none'; connect-src 'self' ${new URL(supabaseUrl).origin} https://api.github.com http://127.0.0.1:47821`
      };
      this.emitFile({ type: 'asset', fileName: 'manifest.json', source: JSON.stringify(manifest, null, 2) });
      for (const file of ['background.js', 'icon.png']) this.emitFile({ type: 'asset', fileName: file, source: readFileSync(`extension/${file}`) });
    }
  };
}

export default defineConfig(({ mode }) => {
  const ext = mode === 'extension';
  return {
    root: 'web',
    base: ext ? './' : '/',
    plugins: ext ? [extension(loadEnv(mode, 'web').VITE_SUPABASE_URL)] : [],
    css: { postcss: { plugins: [darkMode as never] } },
    build: {
      // Navegadores com light-dark(), usado no modo escuro.
      cssTarget: ['chrome123', 'firefox120', 'safari17.5'],
      outDir: ext ? '../dist/extension' : '../dist/web',
      emptyOutDir: true,
      rolldownOptions: { input: ['web/index.html', 'web/callback.html'] }
    }
  };
});
