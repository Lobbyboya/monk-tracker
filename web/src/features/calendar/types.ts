/* Contrato entre o app e a Edge Function google-calendar (docs/plano-google-agenda.md).
   A função tem uma cópia em supabase/functions/google-calendar/types.ts; um teste compara as duas. */

export const FUNCTION_PATH = '/functions/v1/google-calendar';

export type ErrorCode = 'unauthorized' | 'not_connected' | 'reconnect' | 'conflict' | 'not_found'
  | 'forbidden' | 'rate_limited' | 'bad_request' | 'google_unavailable';

/** Corpo de toda resposta de erro. `message` já vem em português, pronta para a tela. */
export interface ApiError { error: ErrorCode; message: string }

export interface Calendar {
  id: string;
  summary: string;
  /** Hex, ex. #4285f4. */
  color: string;
  primary: boolean;
  /** accessRole owner ou writer. */
  writable: boolean;
}

/** Andamento de uma conexão iniciada por POST /start, consultado em GET /status?attempt=. */
export type Attempt = 'pending' | 'done' | 'failed' | 'expired';

export type Status = ({ connected: false } | {
  connected: true;
  email: string;
  calendars: Calendar[];
  visible: string[];
  defaultCalendar: string | null;
  /** ISO 8601. */
  connectedAt: string;
}) & { attempt?: Attempt };

export interface StartResponse { url: string; attempt: string }

export interface Settings { visible: string[]; defaultCalendar: string | null }

export interface CalendarEvent {
  calendarId: string;
  id: string;
  etag: string;
  /** Não nulo: ocorrência de uma série. Editar ou excluir altera só esta ocorrência. */
  recurringEventId: string | null;
  title: string;
  allDay: boolean;
  /** AAAA-MM-DD no fuso pedido. */
  startDate: string;
  /** AAAA-MM-DD no fuso pedido. Em dia inteiro é INCLUSIVO (a função converte do fim exclusivo do Google). */
  endDate: string;
  /** HH:MM no fuso pedido; null quando allDay. */
  start: string | null;
  end: string | null;
  /** Hex: cor do evento > cor do calendário > #4285f4. */
  color: string;
  /** Calendário gravável, eventType 'default' e evento não bloqueado. */
  writable: boolean;
  location: string;
  description: string;
  htmlLink: string;
}

export interface EventsResponse {
  events: CalendarEvent[];
  /** Calendários que não puderam ser lidos; os outros vêm normalmente. */
  failed: { calendarId: string; error: ErrorCode }[];
  /** Calendários que passaram do limite de páginas: a lista deles está incompleta. */
  truncated: string[];
}

/** Criar e editar enviam o evento inteiro. */
export interface EventInput {
  title: string;
  allDay: boolean;
  startDate: string;
  /** Em dia inteiro, inclusivo. */
  endDate: string;
  start: string | null;
  end: string | null;
  location: string;
  description: string;
  /** IANA, ex. America/Fortaleza. */
  tz: string;
}

/* Rotas (base: VITE_SUPABASE_URL + FUNCTION_PATH). Todas, exceto /callback e OPTIONS, com Authorization: Bearer <JWT>.
   POST   /start                                   → StartResponse
   GET    /callback?code&state  (pública)          → HTML
   GET    /status[?attempt=…]                      → Status
   PUT    /settings             (Settings)         → Status
   GET    /events?from&to&tz    (to exclusivo)     → EventsResponse
   POST   /events?calendarId=…  (EventInput)       → CalendarEvent
   PATCH  /events?calendarId=…&eventId=… + If-Match (EventInput) → CalendarEvent
   DELETE /events?calendarId=…&eventId=… + If-Match → 204
   POST   /disconnect                              → 204 */
