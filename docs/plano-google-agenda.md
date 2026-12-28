# Plano: Google Agenda no Monk Tracker (leitura e escrita)

Status: revisão 3, aprovada para construção (council: Gemini APPROVED na 2ª rodada; ajustes finais do Codex incorporados) · 2026-12-28

## Objetivo

Em **Ajustes → Google Agenda**, o usuário conecta uma conta Google **diferente da conta de login** (o login é por link no e-mail, no Supabase Auth) e passa a ver, criar, editar e excluir eventos dessa conta dentro da **Agenda** do app (extensão de nova aba, web e, no futuro, celular), com os mesmos dados.

## Decisões

Do usuário:
- Leitura **e escrita** (criar, editar, excluir).
- Conta Google **separada** do login; a conexão é independente da autenticação do app.
- OAuth e chamadas ao Google numa **Edge Function do Supabase**; o refresh token nunca vai ao navegador.
- Uma conta Google por usuário do app.

Do host, a partir da revisão:
- **Sem desfazer (Ctrl+Z) para eventos do Google no v1.** Excluir pede confirmação. (Recriar não preserva convidados, conferência etc.; o `Store` é tipado para o Postgres.)
- **Acesso ao schema `private`** por funções `security definer` em `public` com `EXECUTE` concedido **somente** a `service_role` (a Edge Function chama via `supabase-js` com a service role). Motivo: o PostgREST não expõe `private` (erro PGRST106 mesmo com service role), e RPC evita driver Postgres e pool na função.
- **Evento é o evento original**, nunca um pedaço por dia. O contrato carrega início e fim completos; a interface é que recorta para exibir. Editar sempre altera o evento inteiro.
- **`calendarId` e `eventId` vão em query string**, não no caminho (IDs do Google têm `@`, `#` e `.`).
- **Retorno do OAuth detectado por polling** de `/status?attempt=<id>` (a cada 2 s, até 3 min) enquanto há uma conexão em andamento, mais `visibilitychange`. `/start` devolve um `attempt` (o próprio id do state, sem o segredo) e `/status?attempt=` responde `attempt: 'pending' | 'done' | 'failed' | 'expired'`, para uma conexão antiga não ser confundida com a tentativa nova. (Uma aba https não consegue `postMessage` para a página da extensão em outra aba.)
- **Google Cloud em Personal mode**, criado logado na conta Google da agenda: sem verificação, sem o limite de 7 dias e sem a tela de app não verificado (fonte: support.google.com/cloud/answer/15549945). Só essa conta consegue autorizar, que é exatamente o caso.

## Arquitetura

```
Navegador (extensão/web)                  Supabase                                   Google
 Ajustes → "Conectar" ── POST /start (JWT) ─▶ Edge Function google-calendar
                      ◀─ { url } ─────────── private_oauth_begin(): state+verifier (10 min, uso único)
 abre nova aba com url ──────────────────────────────────────────────────────────▶ consentimento
 polling GET /status                         GET /callback?code&state ◀──────────── redirect
                                             private_oauth_consume(state) (atômico)
                                             troca code (client secret + PKCE), valida escopos,
                                             id_token e refresh_token; cifra; private_connection_save()
                                             HTML fixo "Conectado. Pode fechar esta aba."
 Agenda: GET /events?from&to&tz ────────────▶ renova access token se preciso ─────────▶ Calendar API v3
 POST /events · PATCH/DELETE /events?calendarId&eventId (If-Match) ──────────────────▶
```

## Contrato (o host escreve `web/src/features/calendar/types.ts` antes dos agentes; a função importa o mesmo arquivo ou uma cópia verificada por teste)

URL base: `${VITE_SUPABASE_URL}/functions/v1/google-calendar` (mesma origem do Supabase: a CSP `connect-src` da extensão já cobre; não usar outra origem).

Todas as rotas, exceto `GET /callback` e `OPTIONS`, exigem `Authorization: Bearer <JWT>`; a função valida com `supabase.auth.getUser(jwt)`. Erros sempre em JSON:

```ts
export type ErrorCode = 'unauthorized' | 'not_connected' | 'reconnect' | 'conflict' | 'not_found'
  | 'forbidden' | 'rate_limited' | 'bad_request' | 'google_unavailable';
export interface ApiError { error: ErrorCode; message: string }   // message em português, pronta para a tela
```

| HTTP | `error` | Quando |
| --- | --- | --- |
| 401 | `unauthorized` | JWT ausente ou inválido |
| 401 | `reconnect` | Google recusou o refresh token (`invalid_grant`); a conexão é apagada |
| 404 | `not_connected` | Sem conexão Google |
| 409 | `conflict` | Google 412 (etag diferente) |
| 404 | `not_found` | Google 404/410 (evento ou calendário sumiu) |
| 403 | `forbidden` | Sem permissão de escrita no calendário/evento |
| 429 | `rate_limited` | Google 429 ou 403 `rateLimitExceeded` |
| 400 | `bad_request` | Entrada inválida (validação na função) |
| 502 | `google_unavailable` | Google 5xx ou falha de rede |

```ts
export interface Calendar { id: string; summary: string; color: string; primary: boolean; writable: boolean }
export type Attempt = 'pending' | 'done' | 'failed' | 'expired';
export type Status = ({ connected: false } | {
  connected: true; email: string; calendars: Calendar[]; visible: string[]; defaultCalendar: string | null; connectedAt: string })
  & { attempt?: Attempt };   // só quando a consulta traz ?attempt=

export interface CalendarEvent {
  calendarId: string; id: string; etag: string;
  recurringEventId: string | null;   // não nulo = ocorrência de série; edição altera só esta ocorrência
  title: string;
  allDay: boolean;
  startDate: string; endDate: string; // AAAA-MM-DD no fuso pedido. Dia inteiro: endDate INCLUSIVO (a função converte do fim exclusivo do Google)
  start: string | null; end: string | null; // HH:MM no fuso pedido; null quando allDay
  color: string;                     // hex: cor do evento (colorId mapeado pela paleta de colors.get, em cache) > backgroundColor do calendário > '#4285f4'
  writable: boolean;                 // calendário com accessRole owner/writer E eventType === 'default' E !locked
  location: string; description: string;
  htmlLink: string;
}
export interface EventsResponse {
  events: CalendarEvent[];
  failed: { calendarId: string; error: ErrorCode }[];
  truncated: string[];               // calendários que passaram do limite de páginas (a interface avisa)
}

export interface EventInput {        // criar e editar enviam o evento inteiro
  title: string; allDay: boolean;
  startDate: string; endDate: string; // dia inteiro: endDate inclusivo
  start: string | null; end: string | null;
  location: string; description: string;
  tz: string;                        // IANA, ex. America/Fortaleza
}
```

| Rota | Entrada | Saída |
| --- | --- | --- |
| `POST /start` | — | `{ url: string; attempt: string }` |
| `GET /callback?code&state` (pública) | — | HTML fixo (sucesso ou erro genérico) |
| `GET /status[?attempt=…]` | — | `Status` |
| `PUT /settings` | `{ visible: string[]; defaultCalendar: string \| null }` | `Status` |
| `GET /events?from=AAAA-MM-DD&to=AAAA-MM-DD&tz=IANA` | `from` inclusivo, `to` **exclusivo**, até 62 dias | `EventsResponse` |
| `POST /events?calendarId=…` (padrão: `defaultCalendar`) | `EventInput` | `CalendarEvent` |
| `PATCH /events?calendarId=…&eventId=…` + header `If-Match: <etag>` | `EventInput` | `CalendarEvent` |
| `DELETE /events?calendarId=…&eventId=…` + `If-Match` | — | 204 |
| `POST /disconnect` | — | 204 |

## Edge Function `supabase/functions/google-calendar/` (Deno)

OAuth:
- Escopos: `openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.calendarlist.readonly`. Sem `include_granted_scopes`.
- `/start`: `access_type=offline`, `prompt=consent select_account`, `code_challenge` S256, `state` de 32 bytes aleatórios. `private_oauth_begin` apaga estados anteriores do mesmo usuário e os vencidos.
- `/callback`: consome o `state` atomicamente (`delete … where state = $1 and expires_at > now() returning user_id, verifier`) e registra o resultado da tentativa (`done`/`failed`) para o polling. Troca o `code`. Exige: os dois escopos de agenda presentes em `scope`; `id_token` com **assinatura verificada** pelas chaves JWKS do Google (biblioteca `jose` via `npm:`/`jsr:`, com cache das chaves), `iss` do Google, `aud = GOOGLE_CLIENT_ID`, `exp` futuro e `email_verified`. Na primeira conexão, `visible = [id do calendário primary]` e `default_calendar = id do primary`. **Refresh token:** se vier, grava; se não vier e já existe conexão do mesmo e-mail, mantém o anterior; se não vier e não há conexão, recusa e revoga. Qualquer falha de validação ou gravação → revoga o token recebido. Página com mensagens fixas (nunca reflete parâmetros), `Content-Security-Policy: default-src 'none'`, `Cache-Control: no-store`, `Referrer-Policy: no-referrer`.
- Access token cifrado junto da conexão, com validade; renova quando faltar < 60 s. `invalid_grant` → apaga a conexão e responde `reconnect`.
- `/disconnect`: tenta revogar no Google e **apaga a conexão mesmo se a revogação falhar**.

Cifra: AES-256-GCM (WebCrypto), IV aleatório de 12 bytes por cifragem, armazenado como `key_version (1 byte) || iv || ciphertext+tag` em `bytea`, com `user_id` como dado adicional autenticado. Chave em `GOOGLE_TOKEN_KEY` (base64, 32 bytes); `GOOGLE_TOKEN_KEY_OLD` opcional permite rotação (decifra com a antiga, recifra com a nova). Falha ao decifrar → `reconnect`.

Usuário: um único helper `authenticate(req)` devolve o `user_id` de `getUser(jwt)`; **nenhuma rota aceita `user_id` vindo do cliente** (corpo ou query). Teste: um usuário não lê, altera nem apaga a conexão de outro.

Calendar API:
- `GET /events`: `calendarList.list` uma vez por requisição; por calendário visível, `events.list` com `singleEvents=true`, `orderBy=startTime`, `timeMin`/`timeMax` em RFC3339 calculados de `from`/`to` no fuso `tz` **com folga de 1 dia para cada lado** (dia inteiro é avaliado no fuso do calendário, como em `src/google.rs`) e depois filtrados para `[from, to)`; `maxResults=250`, no máximo 10 páginas por calendário (passou disso → calendário em `truncated`); `fields=nextPageToken,items(id,etag,status,summary,start(date,dateTime,timeZone),end(date,dateTime,timeZone),originalStartTime(date,dateTime,timeZone),recurringEventId,attendees(self,responseStatus),eventType,locked,location,description,htmlLink,colorId)`. Descarta `status=cancelled`, `eventType=workingLocation` e convites recusados por você (`self` com `declined`), como o app Rust. Um calendário com 404/410/403 entra em `failed` sem derrubar os outros.
- Conversão de horários com o fuso `tz` (portar a lógica e os testes de `src/google.rs`). Dia inteiro: Google `end.date` exclusivo ↔ contrato `endDate` inclusivo, sem passar por meia-noite local.
- `PATCH`: envia `start`/`end` completos e zera o outro formato ao alternar: para dia inteiro `{ date, dateTime: null, timeZone: null }`; para horário `{ dateTime, timeZone: tz, date: null }`.
- Sempre `If-Match` em `PATCH`/`DELETE`; sem etag → `bad_request`. Mapeamento de erros conforme a tabela.
- Escrita recusada (`forbidden`) se o calendário não for `writable` ou o evento não for editável.
- CORS (só nas rotas da API; `GET /callback` é navegação vinda do Google e não passa por essa checagem): `ALLOWED_ORIGINS` separado por vírgula, cada item sem espaços e comparado por igualdade exata (extensão `chrome-extension://nbmakkcchjdailncjgdlbgmhgcdoiddg`, `http://localhost:5173` e a web publicada); `OPTIONS` → 204 com `Access-Control-Allow-Headers: authorization, content-type, if-match, apikey, x-client-info`, `Access-Control-Allow-Methods: GET, POST, PUT, PATCH, DELETE, OPTIONS`, `Vary: Origin`; origem fora da lista → 403; rota da API sem `Origin` continua exigindo o JWT (ausência de `Origin` nunca dispensa autenticação).
- `supabase/config.jsonc`: `functions.google-calendar.verify_jwt = false` (o `/callback` não tem JWT; as outras rotas validam no código), para não depender de lembrar `--no-verify-jwt` no deploy.
- `fetch` injetável para os testes; nada de eventos do Google gravado no Postgres.

Secrets: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_TOKEN_KEY`, `GOOGLE_TOKEN_KEY_OLD` (opcional), `ALLOWED_ORIGINS`. `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` vêm do ambiente da função.

## Migração `supabase/migrations/20261228000000_google_calendar.sql`

- `private.google_connections (user_id uuid pk references auth.users on delete cascade, email text not null, refresh_token_enc bytea not null, access_token_enc bytea, access_expires_at timestamptz, scopes text not null, visible text[] not null default '{}', default_calendar text, connected_at timestamptz not null default now())`.
- `private.google_oauth_states (state text pk, attempt text not null unique, user_id uuid not null references auth.users on delete cascade, verifier text not null, expires_at timestamptz not null, result text)` + índice em `expires_at` e em `user_id`. O state consumido vira `result = 'done' | 'failed'` com `verifier` apagado (o polling lê o resultado), e linhas com mais de 1 dia são apagadas por `private_oauth_begin`.
- Os tokens cifrados trafegam nas RPCs como `text` em base64 (`encode`/`decode(…, 'base64')` no SQL), para não depender da serialização de `bytea` do PostgREST.
- Funções `public.private_oauth_begin`, `public.private_oauth_consume`, `public.private_connection_get`, `public.private_connection_save`, `public.private_connection_update_tokens`, `public.private_connection_settings`, `public.private_connection_delete`: `security definer`, `set search_path = ''`, `revoke all … from public, anon, authenticated`, `grant execute … to service_role`. Cada uma recebe o `user_id` explicitamente (a função Edge é quem autentica).
- Teste de banco (no padrão de `supabase/tests/database.test.ts`): `authenticated` e `anon` não executam nenhuma dessas funções nem leem `private.*`; `state` consumido duas vezes falha na segunda; estado vencido não é consumido.

## Interface (web)

- `web/src/features/calendar/api.ts`: cliente tipado das rotas, com o JWT da sessão; converte `ApiError` em estados (`reconnect` → desconectado com aviso; `conflict` → "O evento mudou no Google. Recarreguei a agenda."; `not_found` → recarrega).
- `web/src/features/calendar/state.ts`, API mínima usada pelo resto do app: `Calendar.init(session)` (chamado uma vez por `main.ts` ao abrir a sessão pessoal), `Calendar.reset()` (logout, troca de usuário, demonstração), `Calendar.connect()` (abre a aba e faz o polling), `Calendar.week(from)` (eventos da semana, do cache e depois da rede), `Calendar.status()`, `Calendar.onChange(fn)` (para redesenhar).
- **Ajustes** (`areas.js`, cartão novo): Conectar (abre a URL em nova aba e liga o polling) · e-mail conectado · calendários visíveis (checkbox com a cor) · calendário padrão para novos eventos · Desconectar (com confirmação). No perfil de demonstração, explica que exige o perfil pessoal.
- **Agenda** (`planner.js`): o recorte de eventos por dia é feito aqui (evento que termina às 00:00 não ocupa o dia seguinte; testado no Vitest); busca a semana visível (`from` = início da semana, `to` = início da seguinte); junta os blocos do app com os eventos do Google; **dia inteiro separado antes da ordenação** (hoje `eventsOn` faz `a.start.localeCompare(b.start)` e quebraria com `null`); evento de vários dias aparece em cada dia com indicação "continua". Clicar num evento do Google abre o formulário do evento inteiro: título, dia inteiro, data/hora de início e fim, local, descrição; ocorrência de série mostra "Altera só esta ocorrência"; não editável mostra os dados só para leitura e "Abrir no Google". Excluir pede confirmação.
- **Novo**: "+ Bloco" ganha a escolha de destino: "Monk Tracker" ou um calendário gravável (padrão de Ajustes).
- **Cache**: object store novo `calendar` em `cache.ts`; o IndexedDB sobe para a versão 2 com `onupgradeneeded` que cria `calendar` e preserva `profiles` (teste de upgrade de um banco versão 1). Chave: `userId|from|tz|visible ordenados`. `clearCache()` limpa os dois stores. Offline: mostra o cache, só leitura, com aviso.
- **Ciclo de vida** (`main.ts`): `close()`/`logout()`/entrar na demonstração chamam `Calendar.reset()`; ao voltar o foco (`visibilitychange`) recarrega a semana se a última busca tiver mais de 5 min.

## Testes

- Deno (`supabase/functions/google-calendar/*_test.ts`), Google mockado: conversão (fuso, dia inteiro com fim exclusivo e recorte no período, evento que cruza a meia-noite e vários dias, filtros de ruído), portando `timed_events_use_the_local_zone_and_split_at_midnight`, `recurrences_stay_and_noise_is_dropped`, `events_url_encodes_the_period` e `all_day_end_is_exclusive_and_range_is_clipped` de `src/google.rs`; `PATCH` alternando dia inteiro ↔ horário; regras do refresh token; validação do `id_token` e dos escopos; cifra com IV único, AAD e rotação; 412/404/410/403/429/5xx → tabela de erros; erro parcial por calendário; CORS (origem estranha → 403, `OPTIONS`); rotas sem JWT → 401; limite de páginas.
- Vitest: `api.ts` (cada `ErrorCode` → estado), junção blocos + Google (dia inteiro, vários dias), formulário (início < fim, dia inteiro), `reset()` no logout/demo, `clearCache()` limpa o store `calendar`.
- CI: job novo com `denoland/setup-deno@v2` (versão fixa), `deno check` e `deno test` em `supabase/functions/google-calendar`.

## O que o usuário faz (fora do código)

1. Google Cloud, **logado na conta Google da agenda** (não em outra):
   - Criar um projeto novo em **Personal mode** (é uma escolha única e não dá para trocar depois; projetos já existentes como Externo não viram Personal). Sem verificação, sem expiração de 7 dias e sem tela de app não verificado; só essa conta consegue autorizar.
   - Ativar a Google Calendar API.
   - Criar um cliente OAuth do tipo **Aplicativo da Web** com a URI de redirecionamento `https://<projeto>.supabase.co/functions/v1/google-calendar/callback`.
   - Alternativa, se o Personal mode não estiver disponível para a conta: público Externo publicado em produção sem verificação (aviso de app não verificado e limite de 100 usuários; distribuir para outras pessoas exigiria pedir verificação do escopo sensível).
2. Supabase:
   - `supabase secrets set GOOGLE_CLIENT_ID=… GOOGLE_CLIENT_SECRET=… GOOGLE_TOKEN_KEY=$(openssl rand -base64 32) ALLOWED_ORIGINS=chrome-extension://nbmakkcchjdailncjgdlbgmhgcdoiddg,http://localhost:5173`
   - Aplicar a migração: `supabase db push`.
   - Publicar a função: `supabase functions deploy google-calendar`.

## Divisão do trabalho (lista exata; nenhum agente edita arquivo fora da sua lista)

| Parte | Quem | Arquivos |
| --- | --- | --- |
| Contrato, revisão, integração final, `main.ts` | Host | `web/src/features/calendar/types.ts`, `web/src/main.ts` |
| Função, migração, testes Deno e de banco, CI, config | Codex (tem shell e roda `deno test`) | `supabase/functions/google-calendar/**`, `supabase/migrations/20261228000000_google_calendar.sql`, `supabase/tests/google_calendar.test.ts`, `supabase/config.jsonc`, `.github/workflows/ci.yml` |
| Cliente, estado, Ajustes, Agenda, cache, testes Vitest | Claude Code | `web/src/features/calendar/api.ts`, `web/src/features/calendar/state.ts`, `web/src/features/calendar/*.test.ts`, `web/src/features/planner/planner.js`, `web/src/features/planner/planner.css`, `web/src/features/areas/areas.js`, `web/src/core/cache.ts` |

Contra o contrato, o Claude Code usa um backend falso (fixtures em `web/src/features/calendar/`) para testar sem a função real. A função tem a própria cópia dos tipos em `supabase/functions/google-calendar/types.ts` (Deno não deve importar código do Vite); um teste Vitest compara as duas cópias campo a campo.

## Fora do v1

Desfazer em eventos do Google; editar a série inteira de um evento recorrente; convidados e respostas; lembretes; várias contas Google; sincronização por webhook e `syncToken` incremental; criar evento a partir de uma tarefa.

## Riscos

- O `/callback` é público: a proteção vem do `state` de uso único, ligado ao usuário e com validade curta, mais o PKCE e o client secret.
- O escopo `calendar.events` permite escrever em todos os calendários da conta. Mitigação: o app só escreve no calendário escolhido, sempre com `If-Match`, pede confirmação antes de excluir, e os testes usam o Google mockado.
- Cotas da Calendar API: busca só da semana visível, com cache e limite de páginas.
