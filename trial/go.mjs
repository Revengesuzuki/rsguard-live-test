import { readFileSync, writeFileSync } from 'node:fs';
import { comment, run, show } from './run.mjs';

const plan = JSON.parse(readFileSync(new URL('plan.json', import.meta.url), 'utf8'));
const who = Number(process.env.WHO);
const start = Number(process.env.START);
const old = (hours) => writeFileSync('s.json', JSON.stringify({ version: '2.0.0-beta.1', last: Date.now() - hours * 3_600_000, pulls: [] }));

if (plan.step === 'parallel') {
  // each round is another thread, all jobs start in the same second
  for (const [k, n] of plan.issues.entries()) await comment(n, who, `round ${k + 1} job ${who}`, { at: start + k * 40_000 });
}
if (plan.step === 'parallel-sweep') {
  const at = start;
  if (who < 2) await run(`sweep ${who}`, { at }); else await comment(plan.issues[0], 0, 'new comment', { at });
}
if (plan.step === 'stopped' && who === 0) {
  const settings = { 'state-file': 's.json' };
  old(2);
  await run('sweep stopped after the label', { settings, env: { KILL_AFTER: 'addLabelsToLabelable' } });
  await show(plan.issues[0]);
  await run('next sweep', { settings });
  await show(plan.issues[0]);
  await run('sweep after that', { settings });
  await show(plan.issues[0]);
}
if (plan.step === 'stopped-early' && who === 0) {
  const settings = { 'state-file': 's.json' };
  old(2);
  await run('sweep stopped after hiding', { settings, env: { KILL_AFTER: 'minimizeComment' } });
  await show(plan.issues[0]);
  await run('next sweep', { settings });
  await show(plan.issues[0]);
}
if (plan.step === 'pages' && who === 0) {
  const settings = { 'state-file': 's.json' };
  old(2);
  await run('sweep runs out of time', { settings, env: { JUMP_AFTER: `/pulls/${plan.issues[0]}/files` } });
  await show(plan.issues[0]);
  await run('next sweep', { settings });
  await show(plan.issues[0]);
  await run('sweep after that', { settings });
}
if (plan.step === 'late' && who === 0) {
  console.log(`state of the real sweep: ${readFileSync('rsguard-state.json', 'utf8')}`);
  const settings = { 'sweep-hours': 1, 'ignore-label': '' };
  await run('one hour, nothing remembered', { settings: { ...settings, mode: 'report' } });
  await run('one hour, but the last complete sweep was long ago', { settings: { ...settings, 'state-file': 'rsguard-state.json' } });
  await show(plan.issues[0]);
}
