import { expect, test } from 'vitest';
import { goodreads, merge, traktFile } from './library';

test('CSV preserva campos entre aspas e ignora IDs repetidos', () => {
  const { items, skipped } = goodreads('\uFEFFBook Id,Title,Author,Exclusive Shelf,Number of Pages,My Rating,My Review\r\n13,"Um, ""dois""",C.,read,300,4,"a\nb"\r\n13,Outro,C.,read,300,,\r\n14,Livro,B.,currently-reading,,,\r\n');
  expect(skipped).toBe(1);
  expect(items.map(i => [i.title, i.total, i.current, i.info])).toEqual([['Livro', 0, 0, 'Lendo'], ['Um, "dois"', 300, 300, 'Lido · 4 ★']]);
  for (const bad of ['title,book\nx,y', 'Book Id,Title,Exclusive Shelf\n1,"aberto,read', 'Book Id,Title,Exclusive Shelf\n1,a']) {
    expect(() => goodreads(bad)).toThrow();
  }
});

test('episódios não se repetem entre histórico e lista de vistos', () => {
  const show = { title: 'Série', ids: { trakt: 11 }, aired_episodes: 8 };
  const { items } = traktFile(JSON.stringify([
    { show, seasons: [{ number: 1, episodes: [{ number: 1, plays: 2 }, { number: 2 }, { number: 3, plays: 0 }] }] },
    ...[[1, 2], [0, 1], [2, 1]].map(([season, number]) => ({ show, episode: { season, number } }))
  ]), true);
  expect(items).toHaveLength(1);
  expect(items[0]).toMatchObject({ current: 3, total: 8, remote: 'trakt:series:11' });
});

test('duração do filme, total desconhecido e lista para assistir', () => {
  const raw = '[{"movie":{"title":"A","ids":{"trakt":1},"runtime":110}},{"movie":{"title":"B","ids":{"trakt":2}}}]';
  expect(traktFile(raw, true).items.map(i => [i.current, i.complete])).toEqual([[110, true], [0, true]]);
  expect(traktFile(raw, false).items[0]!.current).toBe(0);
  expect(() => traktFile('{}', true)).toThrow();
});

test('reimportar mantém id, tempo e o maior progresso', () => {
  const [incoming] = goodreads('Book Id,Title,Exclusive Shelf,Number of Pages\n1,A,currently-reading,300').items;
  expect(merge({ id: 'x', current: 120, total: 300, time: 45, creator: 'C' }, incoming!, () => 'novo'))
    .toMatchObject({ id: 'x', current: 120, time: 45, creator: 'C', complete: false });
});
