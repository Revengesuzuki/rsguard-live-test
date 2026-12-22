import { appendFileSync, readFileSync } from 'node:fs';
import { GitHub } from './github.js';
import { HIDEABLE, fingerprint, inspectAll, itemFromEvent, noteComment, pullItems, readMarker, readNote, recentItems, warningComment } from './scan.js';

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

// Reasons that an attacker can write into the post as well. It stays visible, but not without a warning.
const DISPUTED = new Set(['question', 'warning', 'quote', 'own-thread']);
const needsWarning = (r, o) => r.verdict === 'suspicious' && DISPUTED.has(r.hold) && r.score >= o.hideAt;

// anyone can copy our comment, so check who wrote it
const byUs = (thread, o) => thread.comments.filter((c) => c.author?.login?.replace(/\[bot\]$/, '') === o.botLogin);
const warningsIn = (thread, o) => byUs(thread, o).filter((c) => readMarker(c.body));

async function postWarning(o, item, thread, text) {
  try { await o.gh.reply(item, thread.id, text); } catch (e) {
    if (!e.temporary) throw e;
    // it may have been posted all the same, so look before trying again
    if (warningsIn(await o.gh.thread(o.repo, item), o).length) return;
    await o.gh.reply(item, thread.id, text);
  }
}

/**
 * Files that need a second look. New commits come later, so the reactions on the pull
 * request say nothing about them. The note keeps which files were reported.
 */
async function noteFiles(r, o, thread, seen) {
  const { item } = r;
  const notes = byUs(thread, o).filter((c) => readNote(c.body));
  const prints = [...new Set(notes.flatMap((c) => readNote(c.body)))];
  const print = fingerprint({ ...item, files: item.files.filter((f) => r.files.includes(f.filename)) });
  if (prints.includes(print) || (!o.reply && seen)) return ['none (already reported)'];
  const done = [];
  if (o.reviewLabel && ![o.label, o.reviewLabel].some((l) => thread.labels.includes(l))) {
    await o.gh.addLabel(o.repo, thread.id, o.reviewLabel, REVIEW);
    done.push('labelled for review');
  }
  if (!o.reply) { await o.gh.markSeen(item.nodeId); return done; }
  const text = noteComment([...prints, print], r.signals);
  if (notes.length) await o.gh.updateReply(item, notes.at(-1).id, text);
  else await o.gh.reply(item, thread.id, text);
  return [...done, 'note posted'];
}

async function act(r, o) {
  const { item } = r;
  if (item.kind === 'release' || item.kind === 'commit-comment') return ['none (only reported)'];
  const thread = await o.gh.thread(o.repo, item).catch((e) => { if (e.gone) return null; throw e; });
  if (!thread) return ['none (thread not found)'];
  if (o.ignoreLabel && thread.labels.includes(o.ignoreLabel)) return [`none (${o.ignoreLabel} label)`];

  const hide = HIDEABLE.has(item.kind);
  const { hidden: gone, seen, deleted, mine } = await o.gh.state(item.nodeId).catch((e) => { if (e.gone) return { deleted: true }; o.gh.problems.add(`state of a post (${e.message})`); return {}; });
  if (deleted) return ['none (deleted in the meantime)'];
  if (hide && gone) return ['none (already hidden)'];
  const remember = () => o.gh.markSeen(item.nodeId, mine).catch((e) => { o.gh.problems.add(`note on a post for the next run (${e.message})`); });

  if (r.verdict === 'suspicious') {
    if (item.files) return noteFiles(r, o, thread, seen);
    const doubtful = needsWarning(r, o);
    // Already handled when it was posted. Labelling again would undo a maintainer who removed it.
    if (seen) return ['none (already reported)'];
    if (o.sweep && !doubtful && ['issue', 'issue-comment', 'discussion', 'discussion-comment'].includes(item.kind)) return ['none (only reported)'];
    const warn = doubtful && o.reply && !warningsIn(thread, o).length;
    if (warn) {
      await postWarning(o, item, thread, warningComment([], false));
      // otherwise the next sweep posts it again after a maintainer has deleted it
      await remember();
    }
    if (!o.reviewLabel || [o.label, o.reviewLabel].some((l) => thread.labels.includes(l))) return [warn ? 'warning posted' : 'none (already labelled)'];
    await o.gh.addLabel(o.repo, thread.id, o.reviewLabel, REVIEW);
    if (!hide && !warn) await remember();
    return ['labelled for review', ...(warn ? ['warning posted'] : [])];
  }

  const warnings = warningsIn(thread, o);
  const ours = warnings.at(-1);
  const prints = [...new Set(warnings.flatMap((c) => readMarker(c.body)))];
  const print = fingerprint(item);
  if (prints.includes(print) || (seen && item.kind !== 'pull-request-files')) return ['none (a maintainer made it visible again)'];

  const done = [];
  const failed = [];
  // one failed step must not cancel the next: readers still need the warning
  const step = async (name, fn) => {
    try { await fn(); if (name) done.push(name); } catch (e) { failed.push(e.message); }
  };
  if (hide) await step('hidden', () => o.gh.minimize(item.nodeId));
  const hidden = done.includes('hidden');
  // the text of a pull request shares its reactions, and it may be next
  if (hidden || (!hide && item.kind !== 'pull-request-files')) await remember();
  if (o.label && !thread.labels.includes(o.label)) await step('labelled', () => o.gh.addLabel(o.repo, thread.id, o.label, 'Looks like malware posted as a fix'));
  // Only a post that was really hidden goes into the marker, so the next sweep tries again.
  const text = warningComment(hide && !hidden ? prints : [...prints, print], hidden);
  if (ours) await step('', () => o.gh.updateReply(item, ours.id, text));
  else if (o.reply) {
    await step('warning posted', () => postWarning(o, item, thread, text));
  }
  if (failed.length) done.push('failed');
  o.errors.push(...failed);
  return done;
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

  let items;
  let missed = [];
  let blind = false;
  if (o.sweep) {
    ({ items, missed, blind } = await recentItems(gh, repo, number('sweep-hours', 1, 720)));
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

  const flagged = (await inspectAll(items, o)).filter((r) => r.verdict !== 'clean').sort((a, b) => (b.verdict === 'malicious') - (a.verdict === 'malicious') || b.score - a.score);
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
    let done = [['release', 'commit-comment'].includes(r.item.kind) ? 'none (only reported)' : `protect mode would ${r.verdict === 'malicious' && canHide ? 'hide' : 'label'} this${needsWarning(r, o) ? ' and post a warning' : ''}`];
    if (done[0].startsWith('protect')) would[r.verdict === 'malicious' && canHide ? 'hide' : 'label']++;
    if (mode === 'protect') {
      // posts that need no change do not count, but looking at them is not free either
      if (changed >= maxActions || i >= maxActions * 10) done = ['none (max-actions reached)'];
      else {
        try { done = await act(r, o); } catch (e) { done = ['failed']; errors.push(e.message); }
        if (done.length && !done[0].startsWith('none')) changed++;
      }
    }
    rows.push({ r, done: done.join(', ') || 'none' });
  }

  missed.push(...gh.problems);

  // logs and summaries are public, so the post itself never goes in here
  const head = `Checked ${items.length} post(s), flagged ${rows.length}.`;
  const lines = ['## rsGuard', '', `${head} Mode: \`${mode}\`.`];
  if (mode === 'report') lines.push('', `Protect mode would hide ${would.hide} and label ${would.label} of them.`);
  if (missed.length) lines.push('', '**Not everything was checked:**', ...missed.map((m) => `- ${m}`));
  if (rows.length) {
    lines.push('', '| Post | Score | Verdict | Why | Action |', '|---|---|---|---|---|');
    for (const { r, done } of rows) {
      const why = r.signals.map((s) => s.text).join('; ') + (HOLD[r.hold] ? `; ${HOLD[r.hold]}` : '');
      lines.push(`| [${r.item.kind}](${r.item.url}) | ${r.score} | ${r.verdict} | ${why} | ${done} |`);
    }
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
    appendFileSync(process.env.GITHUB_OUTPUT, `flagged=${rows.length}\nscore=${Math.max(0, ...rows.map(({ r }) => r.score))}\n`);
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
