/* Heatmaps integrados de GitHub e Gastos de Tokens de IA (painel inicial, página Atividade e Ajustes). */
import './activity.css';
import { confirmAction, db, esc, go, icon, isDemo, modal, notice, render, save, store, today } from '../../core/app';
import {
  clearGitHubLocal, fetchGitHubCalendar, getGitHubToken, isGitHubCacheStale,
  readGitHubCache, setGitHubToken
} from './github';
import {
  buildHeatmapGrid, computeLevels, computeStats, demoGitHubCalendar, demoTokenUsage,
  formatCost, formatDatePt, formatTokens, mergeTokenUsage, normalizeTokenUsage,
  relativeTimePt, SOURCE_LABELS, summarizeSources, tokenDayValues,
  type GitHubCalendar, type Level, type TokenUsageData
} from './model';
import { fetchLatestLocalTokens, fetchLocalDaemonTokens } from './tokens';

const state = {
  ghLoading: false,
  ghError: '',
  tokLoading: false,
  tokFilter: 'all',
  selectedDay: '' as string,
  localTokens: null as TokenUsageData | null,
  bootedKey: ''
};

let tooltipEl: HTMLDivElement | null = null;

function ensureTooltip(): HTMLDivElement {
  if (!tooltipEl) {
    tooltipEl = document.createElement('div');
    tooltipEl.id = 'dev-tooltip';
    tooltipEl.setAttribute('role', 'tooltip');
    document.body.appendChild(tooltipEl);
  }
  return tooltipEl;
}

function hideTooltip() {
  tooltipEl?.classList.remove('is-open');
}

function showTooltip(target: HTMLElement) {
  const title = target.dataset.tipTitle;
  const sub = target.dataset.tipSub;
  if (!title) return;
  const tip = ensureTooltip();
  tip.innerHTML = `<strong>${esc(title)}</strong>${sub ? `<span>${esc(sub)}</span>` : ''}`;
  const rect = target.getBoundingClientRect();
  const x = Math.min(window.innerWidth - 140, Math.max(140, rect.left + rect.width / 2));
  const y = Math.max(46, rect.top - 8);
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
  tip.classList.add('is-open');
}

/* ---------- leitura de dados atuais ---------- */

function configuredLogin(): string {
  return typeof db?.githubUser === 'string' ? db.githubUser.trim() : '';
}

function currentGitHub(): GitHubCalendar | null {
  if (isDemo) return demoGitHubCalendar(today());
  return readGitHubCache(configuredLogin() || undefined);
}

function currentTokens(): TokenUsageData | null {
  if (isDemo) return demoTokenUsage(today());
  const stored = normalizeTokenUsage(db?.tokenUsage);
  if (stored && state.localTokens) {
    return state.localTokens.syncedAt > stored.syncedAt ? mergeTokenUsage(stored, state.localTokens) : stored;
  }
  return stored ?? state.localTokens;
}

/* ---------- ações de sincronização ---------- */

async function refreshGitHub(silent = false) {
  if (isDemo || state.ghLoading) return;
  const pat = getGitHubToken();
  const login = configuredLogin();
  if (!pat) {
    if (!silent) openGitHubModal();
    return;
  }
  state.ghLoading = true;
  state.ghError = '';
  render();
  try {
    const cal = await fetchGitHubCalendar(login, pat, today());
    if (db && cal.login && cal.login !== configuredLogin()) {
      db.githubUser = cal.login;
      save();
    }
    if (!silent) notice(`GitHub atualizado · ${cal.total.toLocaleString('pt-BR')} contribuições`);
  } catch (err) {
    state.ghError = (err as Error).message;
    if (!silent) notice(state.ghError);
  } finally {
    state.ghLoading = false;
    render();
  }
}

async function syncTokensFromLocal(silent = false) {
  if (isDemo || state.tokLoading) return;
  state.tokLoading = true;
  if (!silent) render();
  try {
    const result = silent ? await fetchLatestLocalTokens() : (await fetchLocalDaemonTokens().then(d => d ? { data: d, origin: 'daemon' as const } : null)) ?? await fetchLatestLocalTokens();
    if (!result) {
      if (!silent) {
        notice('Servidor local não detectado. Rode "pnpm sync:tokens:serve" ou importe o JSON.');
        openTokensModal();
      }
      return;
    }
    const stored = normalizeTokenUsage(db?.tokenUsage);
    const hasNewer = !stored || result.data.syncedAt > stored.syncedAt || Object.keys(result.data.days).length !== Object.keys(stored.days).length;
    state.localTokens = result.data;
    if (db && hasNewer && store?.online) {
      db.tokenUsage = mergeTokenUsage(stored, result.data);
      save();
    }
    if (!silent) {
      const days = Object.keys(result.data.days).length;
      notice(result.origin === 'daemon'
        ? `Tokens atualizados ao vivo · ${days} dias lidos`
        : `Tokens carregados do snapshot local · ${days} dias`);
    }
  } finally {
    state.tokLoading = false;
    render();
  }
}

function boot(sessionKey: string) {
  if (state.bootedKey === sessionKey) return;
  state.bootedKey = sessionKey;
  state.ghError = '';
  state.tokFilter = 'all';
  if (isDemo) return;
  const cached = currentGitHub();
  if (getGitHubToken() && isGitHubCacheStale(cached)) void refreshGitHub(true);
  void syncTokensFromLocal(true);
}

/* ---------- modais ---------- */

function openGitHubModal() {
  if (isDemo) {
    notice('Entre na sua conta pessoal para conectar seu GitHub.');
    return;
  }
  const login = configuredLogin();
  const hasPat = !!getGitHubToken();
  const form = modal(
    'Conectar GitHub',
    `<p class="dev-note">Use um Personal Access Token (Classic com escopo <b>read:user</b> ou Fine-grained) para exibir contribuições públicas e privadas direto pela API GraphQL do GitHub.
      <a class="dev-inline-link" href="https://github.com/settings/tokens/new?scopes=read:user&description=Monk+Tracker" target="_blank" rel="noopener noreferrer">Gerar token no GitHub</a></p>
    <label>Usuário do GitHub (opcional se usar seu próprio token)
      <input name="login" type="text" maxlength="64" placeholder="ex: Lobbyboya" value="${esc(login)}" autocomplete="username" spellcheck="false">
    </label>
    <label>Token pessoal (PAT)
      <input name="pat" type="password" maxlength="255" placeholder="${hasPat ? 'Deixe em branco para manter o token salvo' : 'ghp_... ou github_pat_...'}" autocomplete="off" spellcheck="false" ${hasPat ? '' : 'required'}>
    </label>
    <p class="dev-note">O token fica salvo <b>somente neste navegador</b> e nunca é enviado para o Supabase nem para backups JSON. Se você usa GitHub CLI, pode copiar com <code>gh auth token</code>.</p>
    ${hasPat || login ? '<button type="button" class="hab-link is-danger" data-dev-gh-disconnect>Desconectar conta do GitHub</button>' : ''}`,
    values => {
      const nextLogin = String(values.login || '').trim().replace(/^@/, '');
      const nextPat = String(values.pat || '').trim();
      if (nextPat) setGitHubToken(nextPat);
      if (db && nextLogin !== configuredLogin()) {
        db.githubUser = nextLogin;
        save();
      }
      void refreshGitHub(false);
    },
    'Salvar e atualizar'
  );
  form.querySelector('[data-dev-gh-disconnect]')?.addEventListener('click', () => {
    confirmAction('Desconectar GitHub?', 'O token local e o cache de contribuições serão removidos deste navegador.', () => {
      clearGitHubLocal();
      if (db?.githubUser) {
        delete db.githubUser;
        save();
      }
      state.ghError = '';
      notice('GitHub desconectado.');
      render();
    });
  });
}

function openTokensModal() {
  if (isDemo) {
    notice('Entre na sua conta pessoal para importar seus gastos de tokens.');
    return;
  }
  const current = currentTokens();
  const count = current ? Object.keys(current.days).length : 0;
  const form = modal(
    'Sincronizar gastos de tokens',
    `<p class="dev-note">O scanner local lê automaticamente logs do <b>Claude Code</b>, <b>Codex</b>, <b>OpenCode</b> e <b>Gemini CLI</b> na sua máquina e gera <code>~/.local/share/monk-tracker/tokens.json</code>.</p>
    <div class="dev-cmd"><code>pnpm sync:tokens</code><button type="button" data-dev-copy="pnpm sync:tokens">${icon('copy', 12)} Copiar</button></div>
    <p class="dev-note">Para atualizar em 1 clique direto daqui, mantenha o sync local ativo:</p>
    <div class="dev-cmd"><code>pnpm sync:tokens:serve</code><button type="button" data-dev-copy="pnpm sync:tokens:serve">${icon('copy', 12)} Copiar</button></div>
    <label>Ou importe o arquivo tokens.json
      <input name="file" type="file" accept=".json,application/json">
    </label>
    ${count ? `<p class="dev-note">Histórico atual: <b>${count} dias</b> sincronizados${current?.syncedAt ? ` (${relativeTimePt(current.syncedAt)})` : ''}.</p>` : ''}`,
    async () => {
      const input = form.querySelector<HTMLInputElement>('input[name="file"]');
      const file = input?.files?.[0];
      if (!file) {
        void syncTokensFromLocal(false);
        return;
      }
      try {
        const text = await file.text();
        const parsed = normalizeTokenUsage(JSON.parse(text));
        if (!parsed || !Object.keys(parsed.days).length) {
          notice('Arquivo JSON sem registros diários de tokens válidos.');
          return;
        }
        const merged = mergeTokenUsage(normalizeTokenUsage(db?.tokenUsage), parsed);
        state.localTokens = merged;
        if (db) {
          db.tokenUsage = merged;
          save();
        }
        notice(`Tokens importados · ${Object.keys(parsed.days).length} dias`);
      } catch {
        notice('Não foi possível ler o arquivo JSON.');
      }
    },
    'Importar / Sincronizar'
  );
}

function openManualTokenModal(presetDay?: string) {
  if (isDemo) {
    notice('Entre na sua conta pessoal para registrar tokens manualmente.');
    return;
  }
  const day = presetDay || today();
  const existing = currentTokens()?.days[day];
  modal(
    'Registrar tokens do dia',
    `<label>Data<input name="day" type="date" required max="${today()}" value="${day}"></label>
    <label>Total de tokens<input name="total" type="number" min="1" step="1" required placeholder="ex: 2500000" value="${existing?.total ?? ''}"></label>
    <label>Custo estimado (US$, opcional)<input name="cost" type="number" min="0" step="0.01" placeholder="ex: 1.85" value="${existing?.cost ? existing.cost.toFixed(2) : ''}"></label>
    <label>Ferramenta
      <select name="source">
        <option value="claude">Claude Code</option>
        <option value="codex">Codex</option>
        <option value="opencode">OpenCode</option>
        <option value="gemini">Gemini</option>
        <option value="manual" selected>Manual / Outro</option>
      </select>
    </label>`,
    v => {
      const total = Math.max(1, Math.round(Number(v.total) || 0));
      const cost = Math.max(0, Math.round((Number(v.cost) || 0) * 10000) / 10000);
      const source = v.source || 'manual';
      const base = normalizeTokenUsage(db?.tokenUsage) ?? state.localTokens ?? { version: 1, syncedAt: new Date().toISOString(), days: {}, models: {} };
      const next: TokenUsageData = {
        ...base,
        syncedAt: new Date().toISOString(),
        days: {
          ...base.days,
          [v.day]: {
            total,
            input: Math.round(total * 0.15),
            output: Math.round(total * 0.05),
            cache: Math.max(0, total - Math.round(total * 0.2)),
            cost,
            sources: { [source]: total },
            manual: true
          }
        }
      };
      state.localTokens = next;
      if (db) {
        db.tokenUsage = next;
        save();
      }
      notice(`Tokens salvos para ${formatDatePt(v.day)}`);
    }
  );
}

/* ---------- renderização das grades ---------- */

function renderGrid(
  kind: 'gh' | 'tok',
  grid: ReturnType<typeof buildHeatmapGrid>,
  levelOf: (date: string) => Level,
  tipOf: (date: string) => { title: string; sub: string },
  selectedDay: string
): string {
  const months = grid.months
    .map(m => `<span style="--col:${m.col + 2}">${m.label}</span>`)
    .join('');

  const weeks = grid.cells.map(col => `<div class="dev-week">${col.map(cell => {
    if (cell.future) return '<span class="dev-cell is-future" aria-hidden="true"></span>';
    const level = levelOf(cell.date);
    const tip = tipOf(cell.date);
    const sel = selectedDay === cell.date ? ' is-selected' : '';
    return `<button type="button" class="dev-cell${sel}" data-dev-cell="${cell.date}" data-dev-kind="${kind}" data-level="${level}" data-tip-title="${esc(tip.title)}" data-tip-sub="${esc(tip.sub)}" aria-label="${esc(`${tip.title} — ${tip.sub}`)}"></button>`;
  }).join('')}</div>`).join('');

  return `<div class="dev-grid-wrap" data-dev-scroll>
    <div class="dev-grid-inner" style="--weeks:${grid.weeks}">
      <div class="dev-months">${months}</div>
      <div class="dev-matrix">
        <div class="dev-weekdays" aria-hidden="true"><span></span><span>Seg</span><span></span><span>Qua</span><span></span><span>Sex</span><span></span></div>
        ${weeks}
      </div>
    </div>
  </div>`;
}

function renderGitHubBand(grid: ReturnType<typeof buildHeatmapGrid>, compact: boolean): string {
  const cal = currentGitHub();
  const hasToken = isDemo || !!getGitHubToken();
  const values: Record<string, number> = {};
  if (cal) for (const [d, info] of Object.entries(cal.days)) values[d] = info.count;
  const stats = computeStats(values, grid.start, grid.end);

  const gridHtml = renderGrid(
    'gh',
    grid,
    d => cal?.days[d]?.level ?? 0,
    d => {
      const c = cal?.days[d]?.count ?? 0;
      return {
        title: formatDatePt(d),
        sub: !cal ? 'GitHub não conectado' : c === 0 ? 'Nenhuma contribuição' : c === 1 ? '1 contribuição' : `${c.toLocaleString('pt-BR')} contribuições`
      };
    },
    state.selectedDay
  );

  const login = cal?.login || configuredLogin();
  const statusCopy = isDemo
    ? 'Exemplo do modo demonstração'
    : cal?.fetchedAt
      ? `Atualizado ${relativeTimePt(cal.fetchedAt)}${cal.restricted ? ` · inclui ${cal.restricted.toLocaleString('pt-BR')} privadas` : ''}`
      : 'Conecte para sincronizar contribuições públicas e privadas';

  return `<div class="dev-band is-gh${!cal ? ' is-muted' : ''}">
    <div class="dev-head">
      <div class="dev-title">
        <span class="dev-icon is-gh">${icon('github', 15)}</span>
        <h2>GitHub</h2>
        ${login ? `<a class="dev-handle" href="https://github.com/${encodeURIComponent(login)}" target="_blank" rel="noopener noreferrer">@${esc(login)}</a>` : ''}
        ${cal ? `<span class="dev-summary"><strong>${stats.total.toLocaleString('pt-BR')}</strong> contribuições no último ano</span>` : ''}
      </div>
      <div class="dev-meta">
        ${cal ? `<span class="dev-pill">Hoje <strong>${stats.today}</strong></span>
          <span class="dev-pill">${icon('flame', 12)} <strong>${stats.currentStreak}d</strong></span>` : ''}
        <div class="dev-actions">
          ${hasToken && !isDemo ? `<button type="button" class="round${state.ghLoading ? ' dev-spin' : ''}" data-dev-gh-sync aria-label="Atualizar GitHub" title="Atualizar GitHub">${icon('refresh-cw', 13)}</button>` : ''}
          ${!isDemo ? `<button type="button" class="round" data-dev-gh-config aria-label="Configurar GitHub" title="Configurar GitHub">${icon('sliders-horizontal', 13)}</button>` : ''}
          ${compact ? `<button type="button" class="dev-link" data-go="activity">Detalhes</button>` : ''}
        </div>
      </div>
    </div>
    ${state.ghError ? `<div class="dev-error">${esc(state.ghError)}</div>` : ''}
    ${!cal && !isDemo ? `<div class="dev-empty-bar">
      <p>Conecte sua conta do GitHub com um token pessoal (PAT) para acompanhar suas contribuições públicas e privadas aqui no painel.</p>
      <div class="dev-cta-group"><button type="button" class="primary" data-dev-gh-config>${icon('github', 14)} Conectar GitHub</button></div>
    </div>` : ''}
    ${gridHtml}
    <div class="dev-foot">
      <span>${esc(statusCopy)}</span>
      <span class="dev-legend">Menos <i data-level="0"></i><i data-level="1"></i><i data-level="2"></i><i data-level="3"></i><i data-level="4"></i> Mais</span>
    </div>
  </div>`;
}

function renderTokensBand(grid: ReturnType<typeof buildHeatmapGrid>, compact: boolean): string {
  const data = currentTokens();
  const sources = summarizeSources(data, grid.start, grid.end);
  if (state.tokFilter !== 'all' && !sources.some(s => s.key === state.tokFilter)) state.tokFilter = 'all';

  const values = tokenDayValues(data, state.tokFilter);
  const levels = computeLevels(values);
  const stats = computeStats(values, grid.start, grid.end);

  let totalCost = 0;
  if (data) {
    for (const [day, info] of Object.entries(data.days)) {
      if (day < grid.start || day > grid.end) continue;
      if (state.tokFilter === 'all') totalCost += info.cost;
      else if (info.total > 0 && info.sources[state.tokFilter]) {
        totalCost += info.cost * (info.sources[state.tokFilter]! / info.total);
      }
    }
  }

  const gridHtml = renderGrid(
    'tok',
    grid,
    d => levels[d] ?? 0,
    d => {
      const info = data?.days[d];
      const val = values[d] || 0;
      if (!data) return { title: formatDatePt(d), sub: 'Sem dados de tokens sincronizados' };
      if (!val || !info) return { title: formatDatePt(d), sub: '0 tokens' };
      const ratio = state.tokFilter === 'all' ? 1 : val / Math.max(1, info.total);
      const cost = info.cost * ratio;
      const parts = Object.entries(info.sources)
        .filter(([k]) => state.tokFilter === 'all' || k === state.tokFilter)
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${SOURCE_LABELS[k] ?? k}: ${formatTokens(v)}`)
        .join(' · ');
      return {
        title: `${formatDatePt(d)} · ${formatTokens(val)} tokens`,
        sub: `${cost > 0 ? `${formatCost(cost)} · ` : ''}${parts}`
      };
    },
    state.selectedDay
  );

  const filterBar = sources.length > 1
    ? `<div class="dev-filters" role="group" aria-label="Filtrar por agente">
        <button type="button" data-dev-tok-filter="all" aria-pressed="${state.tokFilter === 'all'}">Todos</button>
        ${sources.map(s => `<button type="button" data-dev-tok-filter="${esc(s.key)}" aria-pressed="${state.tokFilter === s.key}">${esc(s.label)}</button>`).join('')}
      </div>`
    : '';

  const footLeft = isDemo
    ? 'Exemplo do modo demonstração · Claude Code e Codex'
    : data?.syncedAt
      ? `Sincronizado ${relativeTimePt(data.syncedAt)} · ${sources.map(s => s.label).join(', ') || 'Local'}`
      : 'Rode pnpm sync:tokens para ler Claude Code, Codex, OpenCode e Gemini';

  return `<div class="dev-band is-tok${!data || !stats.activeDays ? ' is-muted' : ''}">
    <div class="dev-head">
      <div class="dev-title">
        <span class="dev-icon is-tok">${icon('sparkles', 15)}</span>
        <h2>Gastos de Tokens</h2>
        ${stats.total > 0 ? `<span class="dev-summary"><strong>${formatTokens(stats.total)}</strong> tokens${totalCost > 0 ? ` · ${formatCost(totalCost)}` : ''}</span>` : ''}
        ${filterBar}
      </div>
      <div class="dev-meta">
        ${stats.total > 0 ? `<span class="dev-pill">Hoje <strong>${formatTokens(stats.today)}</strong></span>
          <span class="dev-pill">30d <strong>${formatTokens(stats.last30)}</strong></span>` : ''}
        <div class="dev-actions">
          ${!isDemo ? `<button type="button" class="round${state.tokLoading ? ' dev-spin' : ''}" data-dev-tok-sync aria-label="Sincronizar tokens locais" title="Sincronizar tokens locais">${icon('refresh-cw', 13)}</button>
            <button type="button" class="round" data-dev-tok-modal aria-label="Importar ou configurar tokens" title="Importar JSON / instruções">${icon('upload', 13)}</button>
            <button type="button" class="round" data-dev-tok-add aria-label="Registrar tokens manualmente" title="Registrar dia manualmente">${icon('plus', 13)}</button>` : ''}
          ${compact ? `<button type="button" class="dev-link" data-go="activity">Ver tudo</button>` : ''}
        </div>
      </div>
    </div>
    ${!stats.activeDays && !isDemo ? `<div class="dev-empty-bar">
      <p>Sincronize seus logs locais de IA (Claude Code, Codex, OpenCode, Gemini) com <code>pnpm sync:tokens</code> ou importe o arquivo <code>tokens.json</code>.</p>
      <div class="dev-cta-group">
        <button type="button" class="primary" data-dev-tok-sync>${icon('refresh-cw', 13)} Sincronizar local</button>
        <button type="button" class="secondary" data-dev-tok-modal>${icon('upload', 13)} Importar JSON</button>
      </div>
    </div>` : ''}
    ${gridHtml}
    <div class="dev-foot">
      <span>${esc(footLeft)}</span>
      <span class="dev-legend">Menos <i data-level="0"></i><i data-level="1"></i><i data-level="2"></i><i data-level="3"></i><i data-level="4"></i> Mais</span>
    </div>
  </div>`;
}

function scrollGridsToLatest() {
  requestAnimationFrame(() => {
    for (const wrap of document.querySelectorAll<HTMLElement>('[data-dev-scroll]')) {
      if (wrap.scrollWidth > wrap.clientWidth && wrap.dataset.devScrolled !== '1') {
        wrap.scrollLeft = wrap.scrollWidth;
        wrap.dataset.devScrolled = '1';
      }
    }
  });
}

/** Módulos do painel inicial. */
function card(label: string, band: typeof renderGitHubBand): string {
  scrollGridsToLatest();
  return `<section class="card dev-card" aria-label="${label}">${band(buildHeatmapGrid(today(), 53), true)}</section>`;
}
const githubCard = () => card('GitHub', renderGitHubBand);
const tokensCard = () => card('Gastos de tokens', renderTokensBand);

/** Página completa de Atividade Dev (heatmaps + inspetor do dia + ferramentas e modelos). */
function page(): string {
  const end = today();
  const grid = buildHeatmapGrid(end, 53);
  scrollGridsToLatest();
  const cal = currentGitHub();
  const tok = currentTokens();

  const ghValues: Record<string, number> = {};
  if (cal) for (const [d, info] of Object.entries(cal.days)) ghValues[d] = info.count;
  const ghStats = computeStats(ghValues, grid.start, grid.end);

  const tokValues = tokenDayValues(tok, 'all');
  const tokStats = computeStats(tokValues, grid.start, grid.end);
  const sources = summarizeSources(tok, grid.start, grid.end);

  let totalCost = 0;
  if (tok) {
    for (const [d, info] of Object.entries(tok.days)) if (d >= grid.start && d <= grid.end) totalCost += info.cost;
  }

  // Dia selecionado no inspetor: clique do usuário ou dia mais recente com atividade.
  if (!state.selectedDay || state.selectedDay < grid.start || state.selectedDay > grid.end) {
    const latestTok = tok ? Object.keys(tok.days).filter(d => d <= end).sort().at(-1) : undefined;
    state.selectedDay = (ghValues[end] || tokValues[end]) ? end : (latestTok || ghStats.peakDay || end);
  }
  const day = state.selectedDay;
  const dayGh = cal?.days[day]?.count ?? 0;
  const dayTok = tok?.days[day];

  const models = Object.entries(tok?.models ?? {})
    .sort((a, b) => b[1].total - a[1].total)
    .slice(0, 6);
  const maxModel = models[0]?.[1].total || 1;
  const totalSources = sources.reduce((s, x) => s + x.total, 0) || 1;

  return `<div class="dev-page">
    <div class="dev-page-head">
      <div>
        <h1>Atividade Dev</h1>
        <p>Contribuições do GitHub e consumo diário de tokens de IA lado a lado.</p>
      </div>
      ${!isDemo ? `<div class="dev-page-actions">
        <button type="button" class="secondary" data-dev-gh-config>${icon('github', 14)} ${cal ? `@${esc(cal.login)}` : 'Conectar GitHub'}</button>
        <button type="button" class="secondary" data-dev-tok-sync>${icon('refresh-cw', 14)} Sincronizar tokens</button>
        <button type="button" class="primary" data-dev-tok-modal>${icon('upload', 14)} Importar JSON</button>
      </div>` : ''}
    </div>

    <div class="dev-kpis">
      <div class="card dev-kpi">
        <span>GitHub (12 meses)</span>
        <strong>${cal ? ghStats.total.toLocaleString('pt-BR') : '–'}</strong>
        <small>${cal ? `Sequência ${ghStats.currentStreak}d · recorde ${ghStats.longestStreak}d` : 'Conecte sua conta'}</small>
      </div>
      <div class="card dev-kpi">
        <span>Tokens de IA (12 meses)</span>
        <strong>${tokStats.total > 0 ? formatTokens(tokStats.total) : '–'}</strong>
        <small>${totalCost > 0 ? `Custo estimado ${formatCost(totalCost)}` : 'Nenhum dado sincronizado'}</small>
      </div>
      <div class="card dev-kpi">
        <span>Últimos 30 dias</span>
        <strong>${tokStats.last30 > 0 ? formatTokens(tokStats.last30) : '0'}</strong>
        <small>${cal ? `${ghStats.last30.toLocaleString('pt-BR')} contribuições no GitHub` : 'Tokens nos últimos 30 dias'}</small>
      </div>
      <div class="card dev-kpi">
        <span>Dias ativos</span>
        <strong>${tokStats.activeDays || ghStats.activeDays}</strong>
        <small>${tokStats.peakDay ? `Pico IA: ${formatTokens(tokStats.peakValue)} (${formatDatePt(tokStats.peakDay)})` : ghStats.peakDay ? `Pico GitHub: ${ghStats.peakValue} (${formatDatePt(ghStats.peakDay)})` : 'Sem registros ainda'}</small>
      </div>
    </div>

    <div class="card dev-card">
      ${renderGitHubBand(grid, false)}
      ${renderTokensBand(grid, false)}
    </div>

    <div class="dev-detail-grid">
      <section class="card dev-panel">
        <h3>Resumo de ${esc(formatDatePt(day))}</h3>
        <div class="dev-day-split">
          <div class="dev-day-box">
            <span>GitHub</span>
            <strong>${cal ? dayGh.toLocaleString('pt-BR') : '–'}</strong>
            <small>${!cal ? 'Conta não conectada' : dayGh === 1 ? '1 contribuição registrada' : `${dayGh.toLocaleString('pt-BR')} contribuições registradas`}</small>
          </div>
          <div class="dev-day-box">
            <span>Tokens de IA</span>
            <strong>${dayTok ? formatTokens(dayTok.total) : '0'}</strong>
            <small>${dayTok
              ? `${dayTok.cost > 0 ? `${formatCost(dayTok.cost)} · ` : ''}In ${formatTokens(dayTok.input)} · Out ${formatTokens(dayTok.output)} · Cache ${formatTokens(dayTok.cache)}`
              : 'Nenhum gasto de token registrado neste dia'}</small>
          </div>
        </div>
        ${dayTok ? `<div class="dev-bars">${Object.entries(dayTok.sources).sort((a, b) => b[1] - a[1]).map(([src, val]) => {
          const pct = Math.round((val / Math.max(1, dayTok.total)) * 100);
          return `<div class="dev-bar-row">
            <div class="dev-bar-top"><b>${esc(SOURCE_LABELS[src] ?? src)}</b><span>${formatTokens(val)} (${pct}%)</span></div>
            <div class="dev-bar-track"><div class="dev-bar-fill" style="width:${pct}%"></div></div>
          </div>`;
        }).join('')}</div>` : ''}
        <p class="dev-note">Clique em qualquer quadrado dos heatmaps acima para inspecionar aquele dia nas duas métricas.${!isDemo ? ` <button type="button" class="hab-link" data-dev-tok-add="${day}">Editar tokens deste dia</button>` : ''}</p>
      </section>

      <section class="card dev-panel">
        <h3>Agentes e modelos</h3>
        ${sources.length ? `<div class="dev-bars">${sources.map(s => {
          const pct = Math.max(2, Math.round((s.total / totalSources) * 100));
          return `<div class="dev-bar-row">
            <div class="dev-bar-top"><b>${esc(s.label)}</b><span>${formatTokens(s.total)} · ${pct}%</span></div>
            <div class="dev-bar-track"><div class="dev-bar-fill" style="width:${pct}%"></div></div>
          </div>`;
        }).join('')}</div>` : '<p class="dev-note">Nenhum agente sincronizado ainda.</p>'}
        ${models.length ? `<h3>Principais modelos</h3><div class="dev-bars">${models.map(([name, m]) => {
          const pct = Math.max(3, Math.round((m.total / maxModel) * 100));
          return `<div class="dev-bar-row">
            <div class="dev-bar-top"><b>${esc(name)}</b><span>${formatTokens(m.total)}${m.cost > 0 ? ` · ${formatCost(m.cost)}` : ''}</span></div>
            <div class="dev-bar-track"><div class="dev-bar-fill" style="width:${pct}%;background:#396ee6"></div></div>
          </div>`;
        }).join('')}</div>` : ''}
      </section>
    </div>

    ${!isDemo ? `<section class="card dev-panel">
      <h3>Sincronização automática de tokens locais</h3>
      <div class="dev-sync-box">
        <p class="dev-note">Execute no terminal dentro do projeto para escanear Claude Code, Codex, OpenCode e Gemini CLI:</p>
        <div class="dev-cmd"><code>pnpm sync:tokens</code><button type="button" data-dev-copy="pnpm sync:tokens">${icon('copy', 12)} Copiar</button></div>
        <p class="dev-note">Ou deixe o endpoint local rodando em segundo plano para o botão <b>Sincronizar</b> atualizar em 1 clique:</p>
        <div class="dev-cmd"><code>pnpm sync:tokens:serve</code><button type="button" data-dev-copy="pnpm sync:tokens:serve">${icon('copy', 12)} Copiar</button></div>
      </div>
    </section>` : ''}
  </div>`;
}

/** Linhas de integração exibidas em Ajustes. */
function settings(): string {
  if (isDemo) return '';
  const cal = currentGitHub();
  const login = cal?.login || configuredLogin();
  const tok = currentTokens();
  const tokDays = tok ? Object.keys(tok.days).length : 0;
  const tokTotal = tok ? Object.values(tok.days).reduce((s, d) => s + d.total, 0) : 0;
  const ghDetail = cal
    ? `Conectado como @${cal.login} · ${cal.total.toLocaleString('pt-BR')} contribuições (${relativeTimePt(cal.fetchedAt)})`
    : login
      ? `@${login} salvo · informe o token pessoal para sincronizar`
      : 'Veja seu heatmap de contribuições públicas e privadas no painel inicial.';
  const tokDetail = tokDays
    ? `${tokDays} dias · ${formatTokens(tokTotal)} tokens (${relativeTimePt(tok!.syncedAt)})`
    : 'Acompanhe o heatmap diário de Claude Code, Codex, OpenCode e Gemini.';

  return `<div class="setting">
      <div><h3>GitHub</h3><p>${esc(ghDetail)}</p></div>
      <button class="secondary" data-dev-gh-config>${cal ? 'Configurar' : 'Conectar'}</button>
    </div>
    <div class="setting">
      <div><h3>Gastos de tokens (IA)</h3><p>${esc(tokDetail)}</p></div>
      <button class="secondary" data-dev-tok-modal>${tokDays ? 'Atualizar' : 'Configurar'}</button>
    </div>`;
}

/* ---------- eventos globais ---------- */

document.addEventListener('click', event => {
  const target = (event.target as Element).closest<HTMLElement>('[data-dev-gh-config],[data-dev-gh-sync],[data-dev-tok-sync],[data-dev-tok-modal],[data-dev-tok-add],[data-dev-tok-filter],[data-dev-cell],[data-dev-copy]');
  if (!target || !db) return;

  if ('devGhConfig' in target.dataset) return openGitHubModal();
  if ('devGhSync' in target.dataset) return void refreshGitHub(false);
  if ('devTokSync' in target.dataset) return void syncTokensFromLocal(false);
  if ('devTokModal' in target.dataset) return openTokensModal();
  if (target.dataset.devTokAdd !== undefined) return openManualTokenModal(target.dataset.devTokAdd || undefined);
  if (target.dataset.devTokFilter) {
    state.tokFilter = target.dataset.devTokFilter;
    render();
    return;
  }
  if (target.dataset.devCell) {
    state.selectedDay = target.dataset.devCell;
    hideTooltip();
    if (!document.querySelector('.dev-page')) go('activity');
    else render();
    return;
  }
  if (target.dataset.devCopy) {
    navigator.clipboard?.writeText(target.dataset.devCopy).then(() => notice('Comando copiado.'), () => notice(target.dataset.devCopy!));
  }
});

// Sincroniza rolagem horizontal entre os dois heatmaps empilhados em telas estreitas.
document.addEventListener('scroll', event => {
  const wrap = event.target as HTMLElement;
  if (!wrap?.matches?.('[data-dev-scroll]')) return;
  const card = wrap.closest('.dev-card');
  if (!card) return;
  for (const peer of card.querySelectorAll<HTMLElement>('[data-dev-scroll]')) {
    if (peer !== wrap && Math.abs(peer.scrollLeft - wrap.scrollLeft) > 1) peer.scrollLeft = wrap.scrollLeft;
  }
}, true);

document.addEventListener('pointerover', event => {
  const cell = (event.target as Element).closest<HTMLElement>('.dev-cell:not(.is-future)');
  if (cell) showTooltip(cell);
});
document.addEventListener('pointerout', event => {
  const cell = (event.target as Element).closest<HTMLElement>('.dev-cell');
  if (cell && !cell.contains(event.relatedTarget as Node | null)) hideTooltip();
});
document.addEventListener('focusin', event => {
  const cell = (event.target as Element).closest<HTMLElement>('.dev-cell:not(.is-future)');
  if (cell) showTooltip(cell);
});
document.addEventListener('focusout', event => {
  if ((event.target as Element).closest?.('.dev-cell')) hideTooltip();
});
window.addEventListener('scroll', hideTooltip, { passive: true });

export const Activity = { githubCard, tokensCard, page, settings, boot };
