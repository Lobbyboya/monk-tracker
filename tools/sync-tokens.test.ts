import { expect, test } from 'vitest';
import { allowedOrigin, extensionOrigin } from './sync-tokens.mjs';

test('o servidor de tokens só responde à extensão e ao Vite local', () => {
  const extension = extensionOrigin();
  expect(extension).toMatch(/^chrome-extension:\/\/[a-p]{32}$/);
  expect(allowedOrigin(extension, extension)).toBe(true);
  expect(allowedOrigin('http://localhost:5173', extension)).toBe(true);
  expect(allowedOrigin('http://127.0.0.1:4173', extension)).toBe(true);
  for (const other of ['https://exemplo.com', 'http://localhost.exemplo.com:80', 'chrome-extension://abcdefghijklmnopabcdefghijklmnop', 'null']) {
    expect(allowedOrigin(other, extension), other).toBe(false);
  }
});
