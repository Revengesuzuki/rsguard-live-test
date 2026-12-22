// Runs the action of this repository with the settings of a trial.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const summary = process.env.GITHUB_STEP_SUMMARY;
export const log = (text) => { console.log(text); if (summary) appendFileSync(summary, `${String(text).trimEnd().replace(/^/gm, '    ')}\n`); };
const token = process.env.TOKEN;
const repo = process.env.GITHUB_REPOSITORY;
const root = new URL('..', import.meta.url).pathname;
export const api = async (path, body) => {
  const r = await fetch(`https://api.github.com${path}`, { method: body ? 'POST' : 'GET', headers: { authorization: `Bearer ${token}`, 'user-agent': 'rsguard-trial' }, body: body && JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return r.json();
};
export const posts = async (n) => (await api(`/repos/${repo}/issues/${n}/comments?per_page=100`)).filter((c) => c.user.type === 'User');

export async function run(name, { event = 'push', payload, settings = {}, env = {}, at } = {}) {
  const input = { token, mode: 'protect', 'warn-at': 40, 'hide-at': 60, label: 'possible-malware', 'review-label': 'needs-security-review', 'ignore-label': 'trial-wait', reply: true, allow: '', 'sweep-hours': 24, 'max-actions': 50, 'state-file': '', 'bot-login': 'github-actions', ...settings };
  const file = `/tmp/payload-${process.pid}.json`;
  if (payload) writeFileSync(file, JSON.stringify(payload));
  if (at) await sleep(Math.max(0, at - Date.now()));
  log(`\n=== ${name} starts ${new Date().toISOString()}`);
  const child = spawn(process.execPath, ['--import', `${root}trial/preload.mjs`, `${root}src/main.js`], {
    stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, GITHUB_OUTPUT: '/tmp/out', GITHUB_STEP_SUMMARY: '', GITHUB_EVENT_NAME: event, GITHUB_EVENT_PATH: payload ? file : process.env.GITHUB_EVENT_PATH, ...Object.fromEntries(Object.entries(input).map(([k, v]) => [`INPUT_${k.toUpperCase()}`, String(v)])), ...env },
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  const [code, signal] = await new Promise((done) => child.on('close', (...a) => done(a)));
  log(out);
  if (existsSync('/tmp/out')) { log(`output: ${readFileSync('/tmp/out', 'utf8').replaceAll('\n', ' ')}`); writeFileSync('/tmp/out', ''); }
  log(`=== ${name} ends ${new Date().toISOString()} code ${code} signal ${signal}`);
  const state = settings['state-file'];
  if (state) log(`state: ${existsSync(state) ? readFileSync(state, 'utf8') : 'no file'}`);
}
export const comment = async (n, i, name, more = {}) => {
  const issue = await api(`/repos/${repo}/issues/${n}`);
  await run(name, { event: 'issue_comment', payload: { action: 'created', issue, comment: (await posts(n))[i] }, ...more });
};

/** What a thread looks like now. */
export async function show(n) {
  const [owner, name] = repo.split('/');
  const q = `query($o:String!,$r:String!,$n:Int!){repository(owner:$o,name:$r){issueOrPullRequest(number:$n){
    ... on Issue{labels(first:20){nodes{name}} comments(first:100){nodes{author{login} isMinimized body}} timelineItems(first:100,itemTypes:[LABELED_EVENT,COMMENT_DELETED_EVENT]){nodes{__typename ... on LabeledEvent{label{name}}}}}
    ... on PullRequest{labels(first:20){nodes{name}} comments(first:100){nodes{author{login} isMinimized body}}}}}}`;
  const t = (await api('/graphql', { query: q, variables: { o: owner, r: name, n } })).data.repository.issueOrPullRequest;
  log(`--- #${n} labels: ${t.labels.nodes.map((l) => l.name).join(', ')}`);
  for (const c of t.comments.nodes) log(`    ${c.author.login} hidden=${c.isMinimized} ${c.body.split('\n')[0].slice(0, 260)}`);
  if (t.timelineItems) log(`    history: ${t.timelineItems.nodes.map((e) => e.label?.name ?? e.__typename).join(', ')}`);
}
