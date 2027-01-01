import { mkdir, readFile, writeFile } from 'node:fs/promises';

export const extractCode = (text) => {
  const block = /```[a-z]*\s*\n([\s\S]*?)```/i.exec(text);
  return `${(block ? block[1] : text).trim()}\n`;
};

// Works with any endpoint that speaks the OpenAI chat completions format.
export async function generate(root, name, model) {
  const { BREAKBENCH_API_KEY: key, BREAKBENCH_BASE_URL: base = 'https://api.openai.com/v1' } = process.env;
  if (!key) throw new Error('Set BREAKBENCH_API_KEY first');
  const prompt = await readFile(`${root}/specs/checkout.md`, 'utf8');
  const res = await fetch(`${base.replace(/\/$/, '')}/chat/completions`, {
    method: 'POST',
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({ model, messages: [{ role: 'user', content: prompt }] }),
  });
  if (!res.ok) throw new Error(`Model API returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const raw = (await res.json()).choices?.[0]?.message?.content;
  if (!raw) throw new Error('Model API returned no text');
  const dir = `${root}/submissions/checkout/${name}`;
  await mkdir(dir, { recursive: true });
  await writeFile(`${dir}/server.js`, extractCode(raw));
  await writeFile(`${dir}/meta.json`, `${JSON.stringify({ model, generatedAt: new Date().toISOString(), method: 'api, one attempt, no edits' }, null, 2)}\n`);
  return dir;
}
