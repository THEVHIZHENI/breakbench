import { readdir, readFile, writeFile } from 'node:fs/promises';
import { attacks } from './attacks.js';

const START = '<!-- leaderboard:start -->';
const END = '<!-- leaderboard:end -->';
const mark = (r) => (r?.survived === true ? 'survived' : r?.survived === false ? '**broke**' : 'no result');

export function table(all) {
  const sorted = [...all].sort((a, b) => (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name));
  const head = ['Attack', ...sorted.map((r) => r.name)];
  const rows = [
    ['**Score**', ...sorted.map((r) => (r.qualified ? `**${r.score}/${r.outOf}**` : 'did not qualify'))],
    ...attacks.map((a) => [a.title, ...sorted.map((r) => mark(r.results.find((x) => x.id === a.id)))]),
  ];
  return [head, head.map(() => '---'), ...rows].map((r) => `| ${r.join(' | ')} |`).join('\n');
}

export async function updateReadme(root) {
  const dir = `${root}/results/checkout`;
  const files = (await readdir(dir)).filter((f) => f.endsWith('.json'));
  const all = await Promise.all(files.map(async (f) => JSON.parse(await readFile(`${dir}/${f}`, 'utf8'))));
  const models = all.filter((r) => r.kind === 'model');
  const refs = all.filter((r) => r.kind === 'reference');
  const text = [
    '### AI models', '',
    ...(models.length ? ['One attempt each, so treat these as early results. Each folder in [submissions](submissions/checkout) has the unedited code and how it was made.', ''] : []),
    models.length ? table(models) : '_No models scored yet. [Add the first one.](CONTRIBUTING.md)_', '',
    '### Reference apps', '',
    'Control apps written to check the benchmark itself. They are not model results.', '',
    refs.length ? table(refs) : '_Not run yet._',
  ].join('\n');
  const file = `${root}/README.md`;
  const md = await readFile(file, 'utf8');
  const [a, b] = [md.indexOf(START), md.indexOf(END)];
  if (a < 0 || b < a) throw new Error('README leaderboard markers are missing');
  await writeFile(file, `${md.slice(0, a + START.length)}\n${text}\n${md.slice(b)}`);
}
