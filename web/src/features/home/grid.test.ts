import { expect, test } from 'vitest';
import { add, COLUMNS, fit, order, overlaps, place, read, rows, tile, write, type Layout, type Rect, type Specs } from './grid';
import { LAYOUTS } from './modules';

const r = (x: number, y: number, w: number, h: number): Rect => ({ x, y, w, h });
const valid = (layout: Layout) => {
  const list = [...layout.values()];
  list.forEach((a, i) => {
    expect(a.x >= 0 && a.y >= 0 && a.x + a.w <= COLUMNS).toBe(true);
    for (const b of list.slice(i + 1)) expect(overlaps(a, b)).toBe(false);
  });
};
const base = (): Layout => new Map([['a', r(0, 0, 8, 10)], ['b', r(8, 0, 8, 10)], ['c', r(0, 10, 16, 6)]]);

test('para um espaço vazio, só o módulo arrastado muda e o buraco fica', () => {
  const next = place(base(), 'a', r(16, 3, 8, 10));
  expect(Object.fromEntries(next)).toEqual({ a: r(16, 3, 8, 10), b: r(8, 0, 8, 10), c: r(0, 10, 16, 6) });
});

test('em cima de outro do mesmo tamanho, os dois trocam de lugar', () => {
  const next = place(base(), 'a', r(8, 0, 8, 10));
  expect(next.get('b')).toEqual(r(0, 0, 8, 10));
  expect(next.get('c')).toEqual(r(0, 10, 16, 6));
});

test('trocar na vertical não deixa buraco entre os dois', () => {
  const stack: Layout = new Map([['alto', r(0, 0, 8, 10)], ['baixo', r(0, 10, 8, 4)]]);
  expect(Object.fromEntries(place(stack, 'baixo', r(0, 0, 8, 4)))).toEqual({ baixo: r(0, 0, 8, 4), alto: r(0, 4, 8, 10) });
  expect(Object.fromEntries(place(stack, 'alto', r(0, 4, 8, 10)))).toEqual({ baixo: r(0, 0, 8, 4), alto: r(0, 4, 8, 10) });
});

test('encostar de leve empurra para baixo, em cadeia', () => {
  const next = place(base(), 'b', r(8, 2, 8, 10));
  expect(next.get('c')).toEqual(r(0, 12, 16, 6));
  expect(next.get('a')).toEqual(r(0, 0, 8, 10));
});

test('aumentar um módulo empurra os vizinhos', () => {
  const next = place(base(), 'a', r(0, 0, 12, 14));
  valid(next);
  expect(next.get('a')).toEqual(r(0, 0, 12, 14));
});

test('tamanho e posição respeitam as colunas e o mínimo', () => {
  expect(fit(r(30, -4, 2, 1), [6, 8])).toEqual(r(18, 0, 6, 8));
  expect(fit(r(3.4, 2.6, 99, 9999), [6, 8])).toEqual(r(0, 3, 24, 60));
});

test('milhares de arrastes nunca sobrepõem nem perdem módulos', () => {
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  for (const specs of Object.values(LAYOUTS)) {
    let layout = read(specs, null);
    const ids = [...layout.keys()];
    for (let i = 0; i < 2000; i++) {
      const id = ids[random(ids.length)]!, old = layout.get(id)!;
      layout = place(layout, id, fit(random(3) ? { ...old, x: random(24), y: random(60) } : { ...old, w: random(24), h: random(30) }, specs[id]!.min));
      expect(layout.size).toBe(ids.length);
      valid(layout);
    }
    expect(read(specs, JSON.parse(JSON.stringify(write(specs, layout))))).toEqual(new Map([...layout].sort((a, b) => a[1].y - b[1].y || a[1].x - b[1].x)));
  }
});

test('as posições iniciais são válidas', () => {
  for (const specs of Object.values(LAYOUTS)) {
    const layout = read(specs, null);
    valid(layout);
    for (const [id, spec] of Object.entries(specs)) {
      if (spec.at) expect(layout.get(id)).toEqual(spec.at);
      expect(fit({ x: 0, y: 0, w: spec.size[0], h: spec.size[1] }, spec.min)).toMatchObject({ w: spec.size[0], h: spec.size[1] });
    }
  }
});

test('tiling respeita o tamanho mínimo dos módulos conhecidos', () => {
  for (const specs of Object.values(LAYOUTS)) {
    const layout = read(specs, null);
    const next = tile(layout, specs);
    valid(next);
    for (const [id, rect] of next) {
      expect(rect.w).toBeGreaterThanOrEqual(specs[id]!.min[0]);
      expect(rect.h).toBeGreaterThanOrEqual(specs[id]!.min[1]);
    }
  }
});

test('perfil com valores estranhos, ocultos e módulos novos', () => {
  const specs: Specs = { a: { min: [4, 4], at: r(0, 0, 8, 8), size: [8, 8] }, b: { min: [4, 4], at: r(8, 0, 8, 8), size: [8, 8] }, novo: { min: [4, 4], at: r(0, 8, 8, 8), size: [8, 8] } };
  const layout = read(specs, { a: [2, 0, 8, 8], b: null, antigo: [0, 0, 1, 1] });
  expect(Object.fromEntries(layout)).toEqual({ a: r(2, 0, 8, 8), novo: r(10, 0, 8, 8) });
  valid(read(specs, { a: [0, 0, 8, 8], b: [0, 0, 8, 8], novo: ['x', null, 1, 2] }));
  expect(read(specs, []).size).toBe(3);
  expect(write(specs, layout).b).toBeNull();
});

test('mostrar de novo usa o primeiro espaço livre', () => {
  expect(add(base(), 'd', [8, 10]).get('d')).toEqual(r(16, 0, 8, 10));
  expect(add(base(), 'd', [24, 4]).get('d')).toEqual(r(0, 16, 24, 4));
  expect(order(base())).toEqual(['a', 'b', 'c']);
  expect(rows(base())).toBe(16);
});

test('tiling recompõe os módulos em ordem de leitura sem sobreposição', () => {
  const messy: Layout = new Map([
    ['a', r(10, 20, 8, 10)],
    ['b', r(0, 0, 12, 8)],
    ['c', r(18, 3, 6, 14)]
  ]);
  const next = tile(messy);
  expect(Object.fromEntries(next)).toEqual({
    b: r(0, 0, 12, 8),
    c: r(12, 0, 12, 14),
    a: r(0, 8, 12, 10)
  });
  valid(next);
});

test('tiling é determinístico e mantém tamanho dentro do grid', () => {
  const messy: Layout = new Map([
    ['a', r(20, 40, 12, 70)],
    ['b', r(0, 20, 4, 2)],
    ['c', r(5, 0, 24, 4)]
  ]);
  const first = tile(messy), second = tile(messy);
  expect(second).toEqual(first);
  valid(first);
  for (const rect of first.values()) expect(rect.x + rect.w).toBeLessThanOrEqual(COLUMNS);
});
