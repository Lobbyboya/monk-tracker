/* Extrato OFX do banco. Aceita a versão 1 (SGML, sem fechar as tags) e a 2 (XML). */
import { isDate } from '../../core/dates';
import { counter, stableId } from './csv';

export interface BankExpense { id: string; title: string; amount: number; date: string; payment: string }
export interface OfxFile { expenses: BankExpense[]; received: number; skipped: number }

const ENTITIES: { [name: string]: string } = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s: string) => s.replace(/&(?:#(\d{1,6})|(\w+));/g, (all, code, name) => {
  if (!code) return ENTITIES[name] ?? all;
  return Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : all;
}).replace(/\s+/g, ' ').trim();
const tag = (block: string, name: string) => decode(new RegExp(`<${name}>([^<\\r\\n]*)`, 'i').exec(block)?.[1] ?? '');

/** -1234.56, -1234,56, -1.234,56 e -1,234.56. */
function money(raw: string): number {
  const s = raw.replace(/\s/g, ''), decimal = Math.max(s.lastIndexOf(','), s.lastIndexOf('.'));
  const cents = decimal >= 0 && s.length - decimal - 1 !== 3 ? s.slice(decimal + 1) : '';
  const whole = (cents || decimal === s.length - 1 ? s.slice(0, decimal) : s).replace(/[.,]/g, '');
  return /^[+-]?\d*$/.test(whole) && /^\d*$/.test(cents) && /\d/.test(s) ? Math.round(Number(`${whole || 0}.${cents || 0}`.replace(/^([+-])\./, '$10.')) * 100) / 100 : NaN;
}

function payment(title: string, card: boolean): string {
  if (card) return 'Crédito';
  if (/\bpix\b/i.test(title)) return 'Pix';
  if (/boleto|pagamento de t[ií]tulo|pag(to|amento)? conta/i.test(title)) return 'Boleto';
  if (/saque/i.test(title)) return 'Dinheiro';
  return 'Débito';
}

export function readOfx(raw: string): OfxFile {
  if (!/<OFX>/i.test(raw)) throw new Error('Este não é um extrato OFX. No site do banco, escolha exportar em OFX (às vezes chamado de Money).');
  const expenses: BankExpense[] = [], repeated = counter();
  let received = 0, skipped = 0;
  for (const statement of raw.split(/(?=<(?:CC)?STMTRS>)/i).slice(1)) {
    const card = /^<CC/i.test(statement), account = tag(statement, 'ACCTID');
    for (const block of statement.split(/<STMTTRN>/i).slice(1)) {
      const amount = money(tag(block, 'TRNAMT')), day = tag(block, 'DTPOSTED');
      const date = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6, 8)}`;
      if (!Number.isFinite(amount) || !amount || !isDate(date)) { skipped++; continue; }
      if (amount > 0) { received++; continue; }
      const name = tag(block, 'NAME'), memo = tag(block, 'MEMO');
      const title = (name && memo && !memo.includes(name) && !name.includes(memo) ? `${name} · ${memo}` : memo.length > name.length ? memo : name) || 'Gasto sem descrição';
      // Há bancos que repetem o FITID; por isso o valor, a data e o texto entram no id.
      const key = [account, tag(block, 'FITID'), date, String(amount), title];
      expenses.push({ id: stableId('ofx', ...key, repeated(...key)), title: title.slice(0, 80), amount: -amount, date, payment: payment(title, card) });
    }
  }
  return { expenses, received, skipped };
}

const HINTS: [RegExp, string][] = [
  [/mercad|supermerc|atacad|hortifr|padaria|a[cç]ougue|carrefour|assa[ií]/i, 'market'],
  [/farm[aá]c|drogar|drogasil|pague menos|hospital|cl[ií]nica|laborat|odonto|unimed|hapvida/i, 'health'],
  [/aluguel|condom[ií]n|energia|enel|coelce|cagece|internet|telecom|\bvivo\b|\bclaro\b|\btim\b/i, 'fixed']
];
const plain = (s: string) => s.toLowerCase().replace(/[\d*/.-]+/g, ' ').replace(/\s+/g, ' ').trim();
/** Repete a categoria usada antes para a mesma descrição; sem histórico, tenta pelo nome. */
export function guessCategory(title: string, history: { title: string; category: string }[]): string {
  const key = plain(title);
  return history.find(e => plain(e.title) === key)?.category ?? HINTS.find(([pattern]) => pattern.test(title))?.[1] ?? 'other';
}
