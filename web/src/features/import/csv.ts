/** Lê um CSV com aspas, inclusive com quebras de linha dentro dos campos. */
export function readCsv(raw: string): string[][] {
  const rows: string[][] = [], text = raw.replace(/^\uFEFF/, '');
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (c === '"' && !field) quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (quoted) throw new Error('O arquivo está incompleto. Baixe-o de novo.');
  if (field || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(f => f.trim()));
}

/** Linhas como objetos, a partir da linha de cabeçalho que tem todas as colunas pedidas. */
export function readTable(raw: string, required: string[], error: string): ((column: string) => string)[] {
  const rows = readCsv(raw), at = rows.findIndex(r => required.every(name => r.some(f => f.trim() === name)));
  if (at < 0) throw new Error(error);
  const index = new Map(rows[at]!.map((name, i) => [name.trim(), i]));
  return rows.slice(at + 1).map(r => column => (r[index.get(column) ?? -1] ?? '').trim());
}

/** Identificador estável: o mesmo conteúdo gera sempre o mesmo id, e por isso não entra duas vezes. */
export function stableId(prefix: string, ...parts: string[]): string {
  // cyrb53, com duas sementes para 106 bits.
  const text = JSON.stringify(parts), half = (seed: number) => {
    let a = 0xdeadbeef ^ seed, b = 0x41c6ce57 ^ seed;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  };
  return `${prefix}-${half(1)}-${half(2)}`;
}
/** Conta repetições exatas dentro do arquivo, para que duas linhas iguais continuem sendo duas. */
export function counter() {
  const seen = new Map<string, number>();
  return (...parts: string[]) => {
    const key = JSON.stringify(parts), n = seen.get(key) ?? 0;
    seen.set(key, n + 1);
    return String(n);
  };
}
