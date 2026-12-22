import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

test('the licence notices name every package the site ships', () => {
  const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };
  const notices = readFileSync('apps/web/public/licenses.txt', 'utf8')
    .split('\n')
    .map((line) => line.trim());
  const missing = Object.keys(dependencies).filter((name) => !notices.includes(name));
  assert.deepEqual(missing, []);
});
