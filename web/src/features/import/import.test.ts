import { readTrakt } from './trakt';
import { expect, test } from 'vitest';
import { readCsv } from './csv';
import { mergeTitle, readGoodreads } from './goodreads';
import { guessCategory, readOfx } from './ofx';
import { readTickTick } from './ticktick';

const HEADER = ['Folder Name', 'List Name', 'Title', 'Kind', 'Tags', 'Content', 'Is Check list', 'Start Date', 'Due Date', 'Reminder', 'Repeat', 'Priority', 'Status',
  'Created Time', 'Completed Time', 'Order', 'Timezone', 'Is All Day', 'Is Floating', 'Column Name', 'Column Order', 'View Mode', 'taskId', 'parentId'];
const quote = (row: string[]) => row.map(f => `"${f.replaceAll('"', '""')}"`).join(',');
let id = 0;
const line = (fields: { [column: string]: string }) => quote(HEADER.map(c => ({
  'List Name': 'Casa', Kind: 'TEXT', Priority: '0', Status: '0', 'Created Time': '2026-12-01T10:00:00+0000', Timezone: 'America/Fortaleza', 'Is All Day': 'true', taskId: String(++id), ...fields
} as { [c: string]: string })[c] ?? ''));
const backup = (...rows: { [column: string]: string }[]) =>
  `\uFEFF"Date: 2026-12-25+0000"\r\n"Version: 7.2"\r\n"Status: \n0 Normal\n1 Completed\n2 Archived"\r\n${[quote(HEADER), ...rows.map(line)].join('\r\n')}\r\n`;
const one = (fields: { [column: string]: string }) => readTickTick(backup({ Title: 'x', ...fields })).tasks[0]!;

test('CSV com aspas, vírgulas e quebras de linha', () => {
  expect(readCsv('a,"b ""c"", d","e\nf"\r\n\r\n1,,3')).toEqual([['a', 'b "c", d', 'e\nf'], ['1', '', '3']]);
  expect(() => readCsv('a,"b')).toThrow('incompleto');
});

test('TickTick: dia inteiro no fuso da tarefa, prioridade, notas e lista', () => {
  expect(one({ Title: 'Pagar "luz", água', 'Due Date': '2026-12-27T03:00:00+0000', Priority: '5', Tags: 'conta, casa', Content: 'Ver site\n▫Luz\n▪Água' })).toMatchObject({
    title: 'Pagar "luz", água', date: '2026-12-27', priority: 'Alta', done: false, list: 'Casa', notes: 'Ver site\n☐ Luz\n☑ Água\n\n#conta #casa'
  });
  expect(one({ 'Due Date': '2026-12-28T01:30:00+0000', 'Is All Day': 'false' })).toMatchObject({ date: '2026-12-27', time: '22:30' });
  expect(one({ 'Due Date': '2026-12-27T03:00:00+0000' })).not.toHaveProperty('time');
  expect(['0', '1', '3', 'p5'].map(Priority => one({ Priority }).priority)).toEqual(['Baixa', 'Baixa', 'Média', 'Alta']);
  expect(one({}).date).toBeNull();
  expect(one({ 'Start Date': '2026-12-30T03:00:00+0000', Timezone: 'Fuso/Errado' }).date).toMatch(/^2026-12-(29|30)$/);
});

test('TickTick: situação de cada item', () => {
  const file = readTickTick(backup({ Title: 'a', Status: '2', 'Completed Time': '2026-12-20T15:00:00+0000' }, { Title: 'b', Status: '-1' }, { Title: 'c', Kind: 'NOTE' }, { Title: '' }, { Title: 'd', Status: '1' }));
  expect(file.tasks.map(t => [t.title, t.done, t.date])).toEqual([['a', true, '2026-12-20'], ['d', true, null]]);
  expect(file.skipped).toBe(3);
});

test('TickTick: repetições que o app conhece; as outras entram uma vez', () => {
  const Due = { 'Due Date': '2026-12-31T03:00:00+0000' }; // quinta-feira
  const repeat = (Repeat: string) => { const t = one({ ...Due, Repeat }); return [t.repeat, t.repeatDay]; };
  expect(repeat('RRULE:FREQ=DAILY;INTERVAL=1')).toEqual(['daily', undefined]);
  expect(repeat('RRULE:FREQ=WEEKLY;INTERVAL=1;WKST=SU;BYDAY=TH')).toEqual(['weekly', undefined]);
  expect(repeat('RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR')).toEqual(['weekdays', undefined]);
  expect(repeat('RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=31')).toEqual(['monthly', 31]);
  const others = ['RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TH', 'RRULE:FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TH', 'RRULE:FREQ=MONTHLY;INTERVAL=1;BYDAY=1MO',
    'RRULE:FREQ=MONTHLY;BYMONTHDAY=-1', 'RRULE:FREQ=YEARLY;INTERVAL=1', 'RRULE:FREQ=DAILY;COUNT=3', 'RRULE:FREQ=DAILY;TT_SKIP=WEEKEND', 'ERULE:NAME=CUSTOM;BYDATE=20261231'];
  for (const rule of others) expect(repeat(rule)).toEqual([undefined, undefined]);
  expect(readTickTick(backup(...others.map(Repeat => ({ Title: 'x', ...Due, Repeat })))).onceOnly).toBe(others.length);
});

test('TickTick: o mesmo item tem o mesmo id em outro backup, e repetidos continuam separados', () => {
  const a = readTickTick(backup({ Title: 'a' }, { Title: 'a' }, { Title: 'b' })), b = readTickTick(backup({ Title: 'b', Priority: '5' }, { Title: 'a' }, { Title: 'a' }));
  expect(new Set(a.tasks.map(t => t.id)).size).toBe(3);
  expect(a.tasks.map(t => t.id).sort()).toEqual(b.tasks.map(t => t.id).sort());
  for (const t of a.tasks) expect(t.id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  expect(() => readTickTick('a,b\n1,2')).toThrow('não é um backup');
});

const row = (amount: string, memo: string, fitid = memo) => `<STMTTRN>\n<TRNTYPE>DEBIT\n<DTPOSTED>20261220120000[-3:BRT]\n<TRNAMT>${amount}\n<FITID>${fitid}\n<MEMO>${memo}\n</STMTTRN>`;
const ofx = (...rows: string[]) => `OFXHEADER:100\nCHARSET:1252\n\n<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><BANKACCTFROM><ACCTID>123\n</BANKACCTFROM><BANKTRANLIST>${rows.join('\n')}</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('OFX: só as saídas viram gastos', () => {
  const file = readOfx(ofx(row('-1234.56', 'PIX ENVIADO JOAO &amp; CIA'), row('500.00', 'SALARIO'), row('-10,5', 'Padaria'), row('abc', 'Quebrado')));
  expect(file.expenses).toMatchObject([
    { title: 'PIX ENVIADO JOAO & CIA', amount: 1234.56, date: '2026-12-20', payment: 'Pix' }, { title: 'Padaria', amount: 10.5, payment: 'Débito' }]);
  expect(file).toMatchObject({ received: 1, skipped: 1 });
  expect(() => readOfx('oi')).toThrow('OFX');
});

test('OFX: formatos de valor, cartão em XML e lançamentos iguais', () => {
  const amounts = (...v: string[]) => readOfx(ofx(...v.map((x, i) => row(x, `m${i}`)))).expenses.map(e => e.amount);
  expect(amounts('-1.234,56', '-1,234.56', '-1.234', '-7', '-0.05', '-.5', '-12.3', '-1234567.89')).toEqual([1234.56, 1234.56, 1234, 7, 0.05, 0.5, 12.3, 1234567.89]);
  const card = readOfx('<?xml version="1.0"?><OFX><CCSTMTRS><STMTTRN><DTPOSTED>20261201</DTPOSTED><TRNAMT>-30.00</TRNAMT><FITID>1</FITID><NAME>UBER</NAME><MEMO>Viagem</MEMO></STMTTRN></CCSTMTRS></OFX>');
  expect(card.expenses).toMatchObject([{ title: 'UBER · Viagem', payment: 'Crédito', date: '2026-12-01' }]);
  const same = readOfx(ofx(row('-5', 'Café'), row('-5', 'Café'))).expenses;
  expect(same[0]!.id).not.toBe(same[1]!.id);
  expect(readOfx(ofx(row('-5', 'Café'))).expenses[0]!.id).toBe(same[0]!.id);
});

test('categoria: o histórico vale mais que a dica pelo nome', () => {
  expect(guessCategory('SUPERMERCADO SAO LUIZ 12/12', [])).toBe('market');
  expect(guessCategory('SUPERMERCADO SAO LUIZ 12/12', [{ title: 'Supermercado Sao Luiz 05/11', category: 'cat-1' }])).toBe('cat-1');
  expect(guessCategory('XPTO', [])).toBe('other');
});

test('Goodreads: lê a biblioteca e atualiza sem perder progresso', () => {
  const { books, skipped } = readGoodreads('Book Id,Title,Author,Exclusive Shelf,Number of Pages,My Rating,Date Read\n13,"Um, dois",C.,read,300,4,2020/01/01\n13,Outro,C.,read,300,,\n14,Livro,B.,currently-reading,,,\n');
  expect(skipped).toBe(1);
  expect(books).toMatchObject([{ remote: 'goodreads:14', current: 0, total: 0, info: 'Lendo' }, { title: 'Um, dois', current: 300, complete: true, info: 'Lido · 4 ★' }]);
  const old = { id: 'm', current: 80, total: 200, time: 9, creator: 'B.' };
  expect(mergeTitle(old, books[0]!)).toMatchObject({ id: 'm', current: 80, total: 200, time: 9, complete: false });
  expect(mergeTitle(old, { ...books[0]!, complete: true })).toMatchObject({ current: 200, complete: true });
});

test('episódios não se repetem entre histórico e lista de vistos', () => {
  const show = { title: 'Série', ids: { trakt: 11 }, aired_episodes: 8 };
  const { titles } = readTrakt(JSON.stringify([
    { show, seasons: [{ number: 1, episodes: [{ number: 1, plays: 2 }, { number: 2 }, { number: 3, plays: 0 }] }] },
    ...[[1, 2], [0, 1], [2, 1]].map(([season, number]) => ({ show, episode: { season, number } }))
  ]), true);
  expect(titles).toHaveLength(1);
  expect(titles[0]).toMatchObject({ current: 3, total: 8, remote: 'trakt:series:11' });
});

test('duração do filme, total desconhecido e lista para assistir', () => {
  const raw = '[{"movie":{"title":"A","ids":{"trakt":1},"runtime":110}},{"movie":{"title":"B","ids":{"trakt":2}}}]';
  expect(readTrakt(raw, true).titles.map(i => [i.current, i.complete])).toEqual([[110, true], [0, true]]);
  expect(readTrakt(raw, false).titles[0]!.current).toBe(0);
  expect(() => readTrakt('{}', true)).toThrow();
});
