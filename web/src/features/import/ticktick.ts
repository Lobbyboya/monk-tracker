/* Backup do TickTick (ticktick.com > Settings > Account > Backup & Import > Generate Backup).
   O TickTick não publica a especificação: o cabeçalho é achado pelo nome das colunas. */
import { isDate, weekday, type Repeat } from '../../core/dates';
import type { Priority } from '../../core/model';
import { counter, readTable, stableId } from './csv';

export interface TickTickTask {
  id: string; title: string; date: string | null; priority: Priority; done: boolean;
  repeat?: Repeat; repeatDay?: number; list: string; notes?: string; time?: string;
}
export interface TickTickFile { tasks: TickTickTask[]; skipped: number; onceOnly: number }

const DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];

/** Dia e hora no fuso da tarefa: um dia inteiro no Brasil é gravado como 03:00 UTC. */
function when(value: string, zone: string): { date: string; time: string } | null {
  const m = /^(\d{4}-\d\d-\d\d)[T ](\d\d:\d\d)(:\d\d)?(?:\.\d+)?(Z|[+-]\d\d:?\d\d)?$/.exec(value);
  if (!m) return null;
  if (!m[4]) return { date: m[1]!, time: m[2]! };
  const moment = new Date(`${m[1]}T${m[2]}${m[3] ?? ':00'}${m[4].replace(/^([+-]\d\d)(\d\d)$/, '$1:$2')}`);
  if (Number.isNaN(moment.getTime())) return null;
  const local = (timeZone?: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(moment).map(x => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
  try { return local(zone || undefined); } catch { return local(); }
}

/** Só as regras que o app sabe repetir; as outras entram uma vez. */
function readRepeat(rule: string, date: string): { repeat: Repeat; repeatDay?: number } | null {
  const text = rule.replace(/^RRULE:/i, '').trim();
  if (!/^FREQ=/i.test(text)) return null;
  const { FREQ, INTERVAL = '1', BYDAY = '', BYMONTHDAY = '', WKST: _w, ...rest } =
    Object.fromEntries(text.toUpperCase().split(';').filter(Boolean).map(p => p.split('=') as [string, string]));
  if (INTERVAL !== '1' || Object.values(rest).some(Boolean)) return null;
  const days = BYDAY.split(',').filter(Boolean).sort().join();
  if (days === 'FR,MO,TH,TU,WE' && (FREQ === 'WEEKLY' || FREQ === 'DAILY')) return { repeat: 'weekdays' };
  if (FREQ === 'DAILY' && !days && !BYMONTHDAY) return { repeat: 'daily' };
  if (FREQ === 'WEEKLY' && !BYMONTHDAY && (!days || days === DAYS[weekday(date)])) return { repeat: 'weekly' };
  const day = Number(date.slice(8));
  if (FREQ === 'MONTHLY' && !days && (!BYMONTHDAY || Number(BYMONTHDAY) === day)) return { repeat: 'monthly', repeatDay: day };
  return null;
}

export function readTickTick(raw: string): TickTickFile {
  const rows = readTable(raw, ['List Name', 'Title', 'Status'], 'Este não é um backup do TickTick. Escolha o arquivo CSV gerado em Generate Backup.');
  const tasks: TickTickTask[] = [], repeated = counter();
  let skipped = 0, onceOnly = 0;
  for (const get of rows) {
    const title = get('Title').replace(/\s+/g, ' '), status = get('Status') || '0';
    // Notas e tarefas marcadas como "não vou fazer" não são tarefas pendentes nem concluídas.
    if (!title || get('Kind').toUpperCase() === 'NOTE' || status === '-1') { skipped++; continue; }
    const done = status !== '0', zone = get('Timezone');
    const due = when(get('Due Date'), zone) ?? when(get('Start Date'), zone);
    const finished = done ? when(get('Completed Time'), zone) : null;
    const date = due?.date ?? finished?.date ?? null;
    const rule = get('Repeat'), repeat = rule && date && !done ? readRepeat(rule, date) : null;
    if (rule && !done && !repeat) onceOnly++;
    const level = Number(get('Priority').replace(/^p/i, '')) || 0;
    const tags = get('Tags').split(',').map(t => t.trim()).filter(Boolean).map(t => `#${t.replace(/^#/, '')}`).join(' ');
    const notes = [get('Content').replace(/^▫\s*/gm, '☐ ').replace(/^▪\s*/gm, '☑ '), tags].filter(Boolean).join('\n\n');
    // taskId é só a posição no arquivo e muda a cada backup; a data de criação, não.
    const created = get('Created Time');
    tasks.push({
      id: stableId('ticktick', created, title, repeated(created, title)), title, date: date && isDate(date) ? date : null,
      priority: level >= 5 ? 'Alta' : level >= 3 ? 'Média' : 'Baixa', done, ...repeat,
      list: get('List Name') || 'Sem lista', ...(notes && { notes }), ...(due && get('Is All Day').toLowerCase() === 'false' && { time: due.time })
    });
  }
  return { tasks, skipped, onceOnly };
}
