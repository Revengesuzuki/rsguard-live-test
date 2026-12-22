import { appendFileSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { noteComment, warningComment } from './comments.js';
import { HIDEABLE, decide } from './decide.js';
import { GitHub } from './github.js';
import { State, fingerprint, isKnown, recall } from './memory.js';
import { inspectAll, itemFromEvent, pullItems, recentItems } from './scan.js';

const input = (name) => (process.env[`INPUT_${name.toUpperCase()}`] ?? '').trim();
const number = (name, min, max) => {
  const n = Number(input(name));
  if (input(name) === '' || !Number.isFinite(n) || n < min || n > max) throw new Error(`Input "${name}" must be a number from ${min} to ${max}`);
  return n;
};

const REVIEW = 'rsGuard wants a maintainer to look at this';
const HOLD = {
  warning: 'warns others, so it stays visible',
  quote: 'quotes another post, so it stays visible',
  'own-thread': 'written by the author of the thread, so it stays visible',
  question: 'asks if this is safe or reports an attack, so it stays visible',
  evidence: 'not enough evidence to hide it',
  unchecked: 'GitHub did not answer every question about it, so it stays visible',
};

const LABEL_TEXT = { label: 'Looks like malware posted as a fix', reviewLabel: REVIEW };

/** Write our comment, or bring the one that is there up to date. */
async function comment(o, r, thread, kind, entry, { hidden = false } = {}) {
  const { item } = r;
  const write = async (memory) => {
    const mine = memory.last(kind);
    const entries = [...(mine?.entries ?? []), ...(entry ? [entry] : [])];
    const text = kind === 'note'
      ? noteComment(entries, r.signals.filter((s) => s.points), item.version?.head)
      : warningComment(entries, { hidden: hidden || !!mine?.hid, visible: !hidden || !!mine?.visible });
    if (mine) { await o.gh.updateReply(item, mine.id, text); return kind === 'note' ? 'note updated' : 'warning updated'; }
    await o.gh.reply(item, thread.id, text);
    return kind === 'note' ? 'note posted' : 'warning posted';
  };
  try { return await write(recall(thread, o.botLogin)); } catch (e) {
    if (!e.temporary) throw e;
    // it may have been posted all the same, so look before trying again
    const memory = recall(await o.gh.thread(o.repo, item, true), o.botLogin);
    if (entry ? memory.entries.some((x) => x.print === entry.print) : memory.last(kind)) return `${kind} posted`;
    return await write(memory);
  } finally {
    o.gh.threads.delete(thread.id); // the next post in this thread has to see what we wrote
  }
}

async function act(r, o) {
  const { item } = r;
  const want = decide(r, o);
  if (!want.label) return ['none (only reported)'];
  const thread = await o.gh.thread(o.repo, item).catch((e) => { if (e.gone) return null; throw e; });
  if (!thread) return ['none (thread not found)'];
  if (o.ignoreLabel && thread.labels.includes(o.ignoreLabel)) return [`none (${o.ignoreLabel} label)`];
  const post = await o.gh.state(item.nodeId).catch((e) => { if (e.gone) return { deleted: true }; o.gh.problems.add(`state of a post (${e.message})`); return {}; });
  if (post.deleted) return ['none (deleted in the meantime)'];
  if (want.hide && post.hidden) return ['none (already hidden)'];

  const labelName = o[want.label];
  const print = fingerprint(r);
  const memory = recall(thread, o.botLogin);
  const stored = item.files ? o.state.get(item.number) : undefined;
  if (isKnown(r, want, { thread, memory, post, reply: o.reply, labelName, botLogin: o.botLogin, stored })) {
    return [want.hide ? 'none (a maintainer made it visible again)' : 'none (already reported)'];
  }

  const done = [];
  const failed = [];
  // one failed step must not cancel the next: readers still need the warning
  const step = async (fn) => {
    try { done.push(await fn()); } catch (e) { failed.push(e.message); }
  };
  if (want.hide) await step(async () => { await o.gh.minimize(item.nodeId); return 'hidden'; });
  const hidden = done.includes('hidden');
  if (o.reply && want.warn) {
    const entry = item.files ? { type: 'files', print, commit: item.version?.head } : { type: hidden ? 'hidden' : 'shown', print };
    // Only a post that was really hidden is remembered as such, so the next sweep tries again.
    await step(() => comment(o, r, thread, 'warning', want.hide && !hidden ? null : entry, { hidden }));
  } else if (o.reply && want.note) {
    await step(() => comment(o, r, thread, 'note', { type: 'files', print, commit: item.version?.head }));
  }
  // The stronger label says it all. Without a comment the label is what the next sweep goes by, so it must not claim too much.
  const there = want.label === 'label' ? thread.labels.includes(o.label) : [o.label, o.reviewLabel].some((l) => thread.labels.includes(l));
  if (labelName && !there && !(want.hide && !hidden && !o.reply)) {
    await step(async () => {
      await o.gh.addLabel(o.repo, thread.id, labelName, LABEL_TEXT[want.label]);
      thread.labels.push(labelName);
      return want.label === 'label' ? 'labelled' : 'labelled for review';
    });
  }
  if (failed.length) done.push('failed');
  o.errors.push(...failed);
  return done.length ? done : ['none (already labelled)'];
}

/** What protect mode would do, in words. A trial stands for both workflows, so it counts everything. */
function forecast(r, o) {
  const want = decide(r, { hideAt: o.hideAt });
  if (!want.label) return { text: 'none (only reported)' };
  return { is: want.hide ? 'hide' : 'label', text: `protect mode would ${want.hide ? 'hide' : 'label'} this${want.warn && !want.hide && r.verdict !== 'malicious' ? ' and post a warning' : ''}` };
}

async function main() {
  const repo = process.env.GITHUB_REPOSITORY;
  const event = process.env.GITHUB_EVENT_NAME;
  const mode = input('mode');
  if (!['report', 'protect'].includes(mode)) throw new Error('Input "mode" must be "report" or "protect"');
  const gh = new GitHub(input('token'));
  const o = {
    gh, repo, label: input('label'), reviewLabel: input('review-label'), ignoreLabel: input('ignore-label'), reply: input('reply') === 'true',
    botLogin: input('bot-login').replace(/\[bot\]$/, ''),
    allow: input('allow').split(/[\s,]+/).filter(Boolean),
    warnAt: number('warn-at', 1, 100), hideAt: number('hide-at', 1, 100),
  };
  o.sweep = event === 'schedule' || event === 'workflow_dispatch';
  const maxActions = number('max-actions', 1, 500);
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  const stateFile = o.sweep && input('state-file');
  o.state = new State(stateFile ? resolve(process.env.GITHUB_WORKSPACE || '.', stateFile) : null, version);

  let items;
  let missed = [];
  let blind = false;
  let skipped = 0;
  if (o.sweep) {
    // started by hand means: look at everything again
    const isRead = event === 'schedule' ? (n, v) => o.state.isRead(n, v) : undefined;
    ({ items, missed, blind, skipped } = await recentItems(gh, repo, number('sweep-hours', 1, 720), isRead));
  } else if (event === 'pull_request_target') {
    // read through the API, the code of the pull request is never checked out
    const { pull_request: pull } = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    ({ items, missed } = await pullItems(gh, repo, pull.number, { filePages: 30, reviews: false }));
  } else {
    const payload = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
    const item = itemFromEvent(event, payload);
    items = item ? [item] : [];
    if (item && event === 'issue_comment' && payload.issue?.pull_request && item.userType !== 'Bot') {
      const pull = await pullItems(gh, repo, item.number);
      items.push(...pull.items);
      missed.push(...pull.missed);
    }
  }

  const results = await inspectAll(items, o);
  const flagged = results.filter((r) => !['clean', 'noted'].includes(r.verdict)).sort((a, b) => (b.verdict === 'malicious') - (a.verdict === 'malicious') || b.score - a.score);
  // A pull request counts as read when nothing is left to do about its files.
  const settle = (r, print) => { if (r.item.files && r.item.whole) o.state.set(r.item.number, r.item.version, print); };
  for (const r of results) if (['clean', 'noted'].includes(r.verdict)) settle(r, o.state.get(r.item.number)?.print ?? null);
  const rows = [];
  const errors = o.errors = [];
  let changed = 0;
  const would = { hide: 0, label: 0 };
  for (const [i, r] of flagged.entries()) {
    const canHide = HIDEABLE.has(r.item.kind);
    if (r.item.kind !== 'release' && gh.token && i < maxActions * 10) {
      const inside = await gh.isInsider(repo, r.item.login);
      if (inside) { rows.push({ r, done: 'none (the author can write to this repository)' }); continue; }
      if (inside === null && canHide && r.verdict === 'malicious') Object.assign(r, { verdict: 'suspicious', hold: 'unchecked' });
    }
    const plan = forecast(r, o);
    let done = [plan.text];
    if (plan.is) would[plan.is]++;
    if (mode === 'protect') {
      // posts that need no change do not count, but looking at them is not free either
      if (changed >= maxActions || i >= maxActions * 10) done = ['none (max-actions reached)'];
      else {
        try { done = await act(r, o); } catch (e) { done = ['failed']; errors.push(e.message); }
        if (!done[0].startsWith('none')) changed++;
        if (!done.includes('failed') && (!done[0].startsWith('none') || done[0].startsWith('none (already'))) settle(r, fingerprint(r));
      }
    }
    rows.push({ r, done: done.join(', ') });
  }
  const noted = results.filter((r) => r.verdict === 'noted');
  try { o.state.save(); } catch (e) { gh.problems.add(`commits for the next run (${e.message})`); }

  missed.push(...gh.problems);

  // logs and summaries are public, so the post itself never goes in here
  const head = `Checked ${items.length} post(s), flagged ${rows.length}.`;
  const lines = ['## rsGuard', '', `${head} Mode: \`${mode}\`.`];
  if (skipped) lines.push('', `Skipped the files of ${skipped} pull request(s) without a new commit.`);
  if (mode === 'report') lines.push('', `Protect mode would hide ${would.hide} and label ${would.label} of them.`);
  if (missed.length) lines.push('', '**Not everything was checked:**', ...missed.map((m) => `- ${m}`));
  if (rows.length) {
    lines.push('', '| Post | Score | Verdict | Why | Action |', '|---|---|---|---|---|');
    for (const { r, done } of rows) {
      const why = r.signals.map((s) => s.text).join('; ') + (HOLD[r.hold] ? `; ${HOLD[r.hold]}` : '');
      lines.push(`| [${r.item.kind}](${r.item.url}) | ${r.score} | ${r.verdict} | ${why} | ${done} |`);
    }
  }
  if (noted.length) {
    lines.push('', 'Worth knowing, but no reason for a label:', '', ...noted.map((r) => `- [pull request #${r.item.number}](${r.item.url}): ${r.signals.map((s) => s.text).join('; ')}`));
  }
  if (rows.some(({ r }) => r.signals.some((s) => s.id === 'workflow-code'))) {
    lines.push('', 'A title, text or branch name contains shell code. It only works if one of your workflows puts that text into a `run:` script, so pass it through `env:` instead. If such a workflow already ran, change the secrets it could read.');
  }
  const badRelease = rows.find(({ r }) => r.item.kind === 'release' && r.verdict === 'malicious');
  if (badRelease) lines.push('', '**A release of this repository looks like malware.** Check who published it and change the passwords and tokens of that account.');
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
  console.log(head);
  const line = (s) => String(s).replace(/[\r\n%]/g, ' ');
  for (const m of missed) console.log(`::warning::rsGuard did not check all ${line(m)}`);
  for (const { r, done } of rows) console.log(`::warning::${r.verdict} (${r.score}) ${line(r.item.url)} - ${r.signals.map((s) => s.id).join(', ')} - action: ${line(done)}`);
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `flagged=${rows.length}\nscore=${Math.max(0, ...rows.map(({ r }) => r.score))}\nstate-changed=${o.state.changed}\n`);
  }
  // these need a person, so do not end with a green check
  if (badRelease) throw new Error(`A release looks like malware: ${badRelease.r.item.url}`);
  if (blind) throw new Error(`Nothing could be read. First: ${missed[0]}`);
  if (errors.length) throw new Error(`${errors.length} action(s) failed. First: ${errors[0]}. Check the workflow permissions`);
}

main().catch((e) => {
  console.log(`::error::${String(e.message).replace(/[\r\n%]/g, ' ')}`);
  process.exitCode = 1;
});
