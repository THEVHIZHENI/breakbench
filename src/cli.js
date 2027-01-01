#!/usr/bin/env node
import { access, mkdir, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { attacks } from './attacks.js';
import { generate } from './generate.js';
import { updateReadme } from './report.js';
import { runApp } from './runner.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const help = `breakbench: which AI writes web apps that survive real users?

  breakbench run [name]                   Attack every app, or just one
      --clips                             Record a video of each attack
      --only <attack>                     Run one attack (result is not saved)
  breakbench generate <name> --model <id> Ask a model to build the app
  breakbench report                       Rebuild the README leaderboard
  breakbench list                         Show the attacks`;

const { values, positionals: [command, name] } = parseArgs({
  allowPositionals: true,
  options: { clips: { type: 'boolean' }, only: { type: 'string' }, model: { type: 'string' }, help: { type: 'boolean' } },
});
if (name && !/^[\w.-]+$/.test(name)) throw new Error('Names may use letters, digits, dot, dash and underscore');
const exists = (p) => access(p).then(() => true, () => false);

async function findApps() {
  const found = [];
  for (const [kind, base] of [['reference', 'apps/checkout'], ['model', 'submissions/checkout']]) {
    for (const d of await readdir(path.join(root, base), { withFileTypes: true }).catch(() => [])) {
      const dir = path.join(root, base, d.name);
      if (d.isDirectory() && await exists(path.join(dir, 'server.js'))) found.push({ name: d.name, kind, dir });
    }
  }
  return found;
}

async function run() {
  if (values.only && !attacks.some((a) => a.id === values.only)) throw new Error(`No attack called ${values.only}`);
  const apps = (await findApps()).filter((a) => !name || a.name === name);
  if (!apps.length) throw new Error(`No app called ${name}`);
  await mkdir(path.join(root, 'results/checkout'), { recursive: true });
  for (const { dir, ...app } of apps) {
    console.log(`\n${app.name}`);
    const r = await runApp(dir, {
      only: values.only,
      clips: values.clips && path.join(root, 'clips', app.name),
      onResult: (x) => console.log(`  ${x.survived ? 'survived' : x.survived === false ? 'BROKE   ' : 'ERROR   '}  ${x.title}: ${x.detail}`),
    });
    console.log(r.qualified ? `  score: ${r.score}/${r.outOf}` : `  did not qualify: ${r.reason}`);
    if (!values.only) await writeFile(path.join(root, `results/checkout/${app.name}.json`), `${JSON.stringify({ ...app, ...r }, null, 2)}\n`);
  }
}

try {
  if (command === 'run') await run();
  else if (command === 'report') await updateReadme(root);
  else if (command === 'list') for (const a of attacks) console.log(`${a.id.padEnd(20)}${a.story}`);
  else if (command === 'generate' && name && values.model) console.log(`Saved to ${await generate(root, name, values.model)}`);
  else { console.log(help); if (command && !values.help) process.exitCode = 1; }
} catch (e) { console.error(`Error: ${e.message}`); process.exitCode = 1; }
