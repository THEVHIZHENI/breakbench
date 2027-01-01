import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import { parseMoney } from '../src/attacks.js';
import { extractCode } from '../src/generate.js';
import { runApp } from '../src/runner.js';

const app = (n) => fileURLToPath(new URL(`../apps/checkout/${n}`, import.meta.url));

test('parses money', () => {
  assert.equal(parseMoney('$12.50'), 12.5);
  assert.equal(parseMoney('$-37.50'), -37.5);
  assert.equal(parseMoney('-$1,037.50'), -1037.5);
});
test('extracts code with or without a fence', () => {
  assert.equal(extractCode('Here:\n```js\nlet a = 1;\n```\nDone'), 'let a = 1;\n');
  assert.equal(extractCode('let a = 1;'), 'let a = 1;\n');
});
test('every attack breaks the fragile app', async () => {
  const r = await runApp(app('reference-fragile'));
  assert.deepEqual(r.results.filter((x) => x.survived !== false), []);
  assert.equal(r.outOf, 8);
});
test('the solid app survives every attack', async () => {
  const r = await runApp(app('reference-solid'));
  assert.deepEqual(r.results.filter((x) => x.survived !== true), []);
  assert.equal(r.score, 8);
});
test('an app that does not work is not scored', async () => {
  const dir = await mkdtemp(`${os.tmpdir()}/bb-`);
  await writeFile(`${dir}/server.js`, 'process.exit(1)');
  assert.equal((await runApp(dir)).qualified, false);
});
