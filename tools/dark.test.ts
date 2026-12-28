import { expect, test } from 'vitest';
import { dark } from './dark';

const lightness = (css: string) => Number(/oklch\(([\d.]+)/.exec(css)![1]);

test('fundos claros escurecem e textos escuros clareiam', () => {
  expect(lightness(dark('background', '#fff'))).toBeLessThan(.3);
  expect(lightness(dark('color', '#111216'))).toBeGreaterThan(.85);
  expect(lightness(dark('border', '1px solid #e4e5e8'))).toBeLessThan(.4);
});

test('cores de destaque, sombras, imagens e variáveis ficam como estão', () => {
  for (const [prop, value] of [['background', '#007cf7'], ['color', '#fff'], ['box-shadow', '0 1px 2px #14243503'], ['background', 'url(#fff)'], ['background', 'var(--white)'], ['width', '1px'], ['background', '#151a263b'], ['background', '#ffe600']] as const) {
    expect(dark(prop, value)).toBe(value);
  }
});

test('não converte duas vezes', () => {
  const once = dark('background', 'linear-gradient(#fff,#f4f5f7aa)');
  expect(once.match(/light-dark/g)).toHaveLength(2);
  expect(dark('background', once)).toBe(once);
});
