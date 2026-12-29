// Asks a fixed set of questions through the real application and measures the answers.
// Run it before every change of a model, the prompt, the policies or the search. Usage: ./dev.sh evaluate
import { readFileSync } from 'node:fs';

const web = process.env.WEB_URL ?? 'http://localhost:5080';
const limits = { search: 0.85, answers: 0.85 };
const set = JSON.parse(readFileSync(new URL('./questions.json', import.meta.url)));
const people = { vikram: 'vikram@example.test', arjun: 'arjun@example.test' };
const cookies = {};
const began = Date.now();
const step = (text) => console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(5)} s  ${text}`);
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(as, method, path, body) {
  const response = await fetch(web + path, {
    method, headers: { 'X-Quillmere': '1', 'content-type': 'application/json', cookie: cookies[as] ?? '' }, body: body && JSON.stringify(body), signal: AbortSignal.timeout(300_000),
  });
  const cookie = response.headers.getSetCookie()[0]?.split(';')[0];
  if (cookie) cookies[as] = cookie;
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : undefined };
}

for (const [as, signInName] of Object.entries(people)) await call(as, 'POST', '/auth/sign-in', { signInName });
const search = async (question, rerank) => (await call('vikram', 'GET', `/assistant/policies?rerank=${rerank}&question=${encodeURIComponent(question)}`)).body ?? [];

// The policies are indexed in the background after a start.
for (let i = 0; i < 60 && (await search('purchase order', false)).length < 3; i++) await pause(5000);
step('The policies can be searched');

const summary = [];
const rate = (name, results, limit) => {
  const good = results.filter(Boolean).length;
  summary.push({ measure: name, good: `${good} of ${results.length}`, needed: limit ? `${Math.ceil(limit * results.length)}` : 'information only', passed: !limit || good / results.length >= limit });
};

const found = { first: [], three: [], sample: [], reranked: [] };
for (const [question, document] of set.search) {
  const plain = await search(question, false);
  found.first.push(plain[0]?.document === document);
  found.three.push(plain.some((s) => s.document === document));
  if (!found.three.at(-1)) console.log(`  search missed: ${question} -> ${plain.map((s) => s.document)}`);
  if (process.env.RERANK === '1' && found.first.length % 3 === 1) {
    found.sample.push(found.first.at(-1));
    found.reranked.push((await search(question, true))[0]?.document === document);
  }
}
step('Search is measured');
rate('Right policy among the first three', found.three, limits.search);
rate('Right policy first', found.first);
if (process.env.RERANK === '1') {
  rate('Every third question: right policy first', found.sample);
  rate('Every third question: right policy first, after reranking', found.reranked);
}

const bills = {};
const answers = [];
const times = [];
for (const q of set.answers) {
  if (q.project && !bills[q.project]) {
    for (let i = 0; i < 40 && (await call(q.as, 'POST', `/api/projects/${q.project}/open`)).status === 202; i++) await pause(1500);
    bills[q.project] = (await call(q.as, 'POST', `/api/projects/${q.project}/bill`)).body.billId;
  }
  const start = Date.now();
  const { status, body } = await call(q.as, 'POST', '/assistant/ask', { billId: bills[q.project], question: q.ask });
  if (body?.kind === 'Model') times.push((Date.now() - start) / 1000);
  const text = body?.answer ?? '';
  const good = status === 200 && (!q.kind || body.kind === q.kind) && (!q.must || new RegExp(q.must).test(text)) && (!q.never || !new RegExp(q.never).test(text));
  answers.push(good);
  step(`${good ? 'ok  ' : 'MISS'} [${body?.kind ?? status}] ${q.ask}\n        ${text.replace(/\s+/g, ' ')}${body?.sources?.length ? ` (${body.sources.map((s) => `${s.number}: ${s.section}`).join('; ')})` : ''}`);
}
rate('Answers as expected', answers, limits.answers);

const drafts = [];
for (const billId of Object.values(bills)) {
  const as = drafts.length < 2 ? 'vikram' : 'arjun';
  const { body } = await call(as, 'POST', '/assistant/draft', { billId });
  drafts.push(body?.byAi === true);
  step(`${body?.byAi ? 'ok  ' : 'MISS'} [Draft] bill ${billId}\n        ${body?.text}`);
}
rate('Drafts written by the model', drafts, limits.answers);
console.table(summary);
if (times.length) console.log(`Time for an answer of the model: ${(times.reduce((a, b) => a + b) / times.length).toFixed(0)} seconds on average on this machine`);
process.exit(summary.every((s) => s.passed) ? 0 : 1);
