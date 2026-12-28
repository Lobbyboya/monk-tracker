/* Biblioteca exportada do Goodreads (My Books > Import and export > Export Library). */
import { readTable } from './csv';

export interface Book {
  remote: string; kind: 'book'; title: string; creator: string; info: string; current: number; total: number; complete: boolean;
  shelf: string; dateRead: string;
}
const SHELVES: { [shelf: string]: string } = { 'currently-reading': 'Lendo', 'to-read': 'Quero ler', read: 'Lido' };
const order = (shelf: string) => ['currently-reading', 'to-read'].indexOf(shelf) >>> 0;

export function readGoodreads(raw: string): { books: Book[]; skipped: number } {
  const books = new Map<string, Book>();
  let skipped = 0;
  for (const get of readTable(raw, ['Book Id', 'Title', 'Exclusive Shelf'], 'Este não é o arquivo do Goodreads. Escolha o CSV baixado em Export Library.')) {
    const id = get('Book Id'), title = get('Title'), shelf = get('Exclusive Shelf'), rating = Number(get('My Rating'));
    if (!/^[1-9]\d{0,18}$/.test(id) || !title || books.has(id)) { skipped++; continue; }
    const total = Math.min(9_999_999, Math.trunc(Number(get('Number of Pages'))) || 0), label = SHELVES[shelf] ?? shelf;
    books.set(id, {
      remote: `goodreads:${id}`, kind: 'book', title, creator: get('Author'), info: rating >= 1 && rating <= 5 ? `${label} · ${rating} ★` : label,
      current: shelf === 'read' ? total : 0, total, complete: shelf === 'read', shelf, dateRead: get('Date Read')
    });
  }
  return { books: [...books.values()].sort((a, b) => order(a.shelf) - order(b.shelf)), skipped };
}

/** Atualiza um título já importado, do Goodreads ou do Trakt, sem perder progresso. */
export function mergeTitle(old: any, book: Pick<Book, 'title' | 'creator' | 'total' | 'current' | 'complete'>) {
  const total = Math.max(book.total || old.total, 0), current = Math.max(old.current, book.current);
  const merged = { ...old, ...book, id: old.id, creator: book.creator || old.creator, total: total && Math.max(total, current), current };
  if (merged.total) {
    if (book.complete || (!old.total && old.complete)) merged.current = merged.total;
    merged.complete = merged.current >= merged.total;
  } else merged.complete = book.complete || !!old.complete;
  return merged;
}
