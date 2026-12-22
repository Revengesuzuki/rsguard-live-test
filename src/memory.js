// What rsGuard remembers, and where:
//   its own comment in the thread   which posts and files it dealt with
//   the history of the thread       when it added a label, and whether a maintainer deleted its comment
//   the state file of the sweep     the last commit of each pull request it has read
// Text and files are kept apart, so a marked text says nothing about files that are pushed later.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const hash = (nodeId, x) => createHash('sha256').update(`${nodeId}\n${x}`).digest('hex').slice(0, 16);
const OPENING = new Set(['issue', 'pull-request', 'discussion']); // these have a title
const pick = (files, names) => files.filter((f) => names.includes(f.filename));

/** Changes when the post is edited or a flagged file changes, so an approved one cannot be swapped later. */
export function fingerprint({ item, files }) {
  if (!item.files) return hash(item.nodeId, item.body);
  // GitHub leaves out the patch of a large file, but never the hash of its content
  return hash(item.nodeId, JSON.stringify(pick(item.files, files).map((f) => [f.filename, f.sha ?? f.patch])));
}

/** What 1.x would have written. Its warnings covered all files, its notes the flagged ones. */
export function oldFingerprints({ item, files, noted = [] }) {
  if (!item.files) return [hash(item.nodeId, item.body)];
  const print = (list) => hash(item.nodeId, JSON.stringify(list.map((f) => [f.filename, f.patch])));
  return [print(item.files), print(pick(item.files, files)), print(pick(item.files, [...files, ...noted]))];
}

// <!-- rsguard2 warning hidden:<print> shown:<print> files:<print>@<commit> old:<print> -->
const MARKER = /^<!-- rsguard2 (warning|note)((?: (?:hidden|shown|old|files):[0-9a-f]{16}(?:@[0-9a-f]{7,64})?)*) -->/;
const OLD_MARKER = /^<!-- rsguard(-note)?((?: [0-9a-f]{16})*) -->/;

/** What one of our comments says, or null if it is not one of ours. */
export function readMarker(body) {
  // the text tells what readers were told, version 1 kept that nowhere else
  const hid = /hidden automatically/.test(body);
  const told = { hid, visible: !hid || /Only some of them/.test(body) };
  const m = MARKER.exec(body ?? '');
  if (m) {
    return { ...told, kind: m[1], entries: m[2].split(' ').filter(Boolean).map((e) => {
      const [, type, print, commit] = /^(\w+):(\w+)(?:@(\w+))?$/.exec(e);
      return { type, print, ...(commit ? { commit } : {}) };
    }) };
  }
  const old = OLD_MARKER.exec(body ?? '');
  if (!old) return null;
  return {
    ...told,
    kind: old[1] ? 'note' : 'warning',
    entries: old[2].split(' ').filter(Boolean).map((print) => ({ type: 'old', print })),
  };
}

export const writeMarker = (kind, entries) => `<!-- rsguard2 ${kind}${entries.slice(-200).map((e) => ` ${e.type}:${e.print}${e.commit ? `@${e.commit}` : ''}`).join('')} -->`;

/** Everything our comments in this thread say. Anyone can copy such a comment, so check who wrote it. */
export function recall(thread, botLogin) {
  const own = thread.comments
    .filter((c) => c.author?.login?.replace(/\[bot\]$/, '') === botLogin)
    .map((c) => ({ id: c.id, ...readMarker(c.body) })).filter((c) => c.kind);
  return { own, entries: own.flatMap((c) => c.entries), last: (kind) => own.findLast((c) => c.kind === kind) };
}

/**
 * Did we deal with this version of the post before? Then a maintainer may have undone it, and that counts.
 * @param want the result of `decide`
 */
export function isKnown(r, want, { thread, memory, post, reply, labelName, botLogin, stored }) {
  const { item } = r;
  const has = (print, ...types) => memory.entries.some((e) => e.print === print && types.includes(e.type));
  const print = fingerprint(r);
  if (oldFingerprints(r).some((p) => has(p, 'old'))) return true;
  const { labelled, deleted, renamed } = thread.events;
  const labels = labelled.filter((e) => e.name === labelName && e.by === botLogin);
  if (item.files) {
    if (has(print, 'files') || stored?.print === print) return true;
    // Without a comment and without a state file one label has to do. Nothing on GitHub
    // tells when a commit was pushed, and its own date is up to the person who made it.
    return !reply && !stored && labels.length > 0;
  }
  // a post that only got a warning so far was never hidden, so nobody made it visible again
  if (has(print, 'hidden', ...(want.hide ? [] : ['shown'])) || post.reactedByV1) return true;
  // The post of this very event is new. Labels in the thread are about others.
  if (item.fresh) return false;
  const changed = Math.max(post.editedAt ?? 0, Date.parse(item.createdAt) || 0, ...(OPENING.has(item.kind) ? renamed : []));
  const after = (e) => e.at > changed;
  if (labelName && !labels.some(after)) return false;
  // The label alone does not prove that the warning got through. A deleted warning does.
  if (want.warn && reply) return deleted.some((e) => e.author === botLogin && e.by !== botLogin && after(e));
  return !!labelName;
}

/**
 * The commits that a sweep has read, kept in a file between two runs. It only saves
 * work: when it is missing or damaged, every pull request is read again.
 */
export class State {
  constructor(path, version) {
    this.path = path;
    this.version = version;
    this.pulls = new Map();
    this.changed = false;
    if (!path) return;
    try {
      const s = JSON.parse(readFileSync(path, 'utf8'));
      // new rules may see more, so read everything again, but remember what was reported
      for (const [n, p] of Object.entries(s.pulls)) {
        if (!/^\d+$/.test(n) || typeof p !== 'object' || !p) continue;
        this.pulls.set(Number(n), { head: s.version === version ? p.head : null, base: p.base, print: typeof p.print === 'string' ? p.print : null });
      }
    } catch { /* first run */ }
  }

  get(number) { return this.pulls.get(number); }

  isRead(number, { head, base }) {
    const p = this.pulls.get(number);
    return !!head && p?.head === head && p.base === base;
  }

  /** `print` is what was reported about the files, null when there was nothing. */
  set(number, { head, base }, print = null) {
    if (!this.path || !head) return;
    const old = this.pulls.get(number);
    if (old?.head === head && old.base === base && old.print === print) return;
    this.pulls.delete(number); // the newest go last
    this.pulls.set(number, { head, base, print });
    this.changed = true;
  }

  save() {
    if (!this.changed) return;
    writeFileSync(this.path, JSON.stringify({ version: this.version, pulls: Object.fromEntries([...this.pulls].slice(-2000)) }));
  }
}
