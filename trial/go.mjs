import { readFileSync } from 'node:fs';
import { api, comment, log, run } from './run.mjs';

const plan = JSON.parse(readFileSync(new URL('plan.json', import.meta.url), 'utf8'));
const who = Number(process.env.WHO);
const start = Number(process.env.START);
const last = async (n) => (await api(`/repos/${process.env.GITHUB_REPOSITORY}/issues/${n}/comments?per_page=100`)).filter((c) => c.user.type === 'User').length - 1;

if (who === 0) await run('setup check', { settings: { mode: 'check' } });
if (who < 2) {
  // two threads, one wave
  const n = plan.issues[who];
  await comment(n, await last(n), `alert ${who}`, { at: start, settings: { 'alert-issue': true } });
}
if (who === 2) {
  await comment(plan.harmless, 0, 'gate, harmless thread', { settings: { mode: 'report', 'whole-thread': true } });
  await comment(plan.issues[0], 0, 'gate, thread with hidden lures', { settings: { mode: 'report', 'whole-thread': true } });
}
