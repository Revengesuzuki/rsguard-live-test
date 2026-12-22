// What rsGuard remembers, and where:
//   its own comment in the thread   which posts and files it dealt with, and which steps are done
//   the history of the thread       when it added a label, and whether a maintainer deleted its comment
//   the state file of the sweep     what it has read of each pull request
// Text and files are kept apart, so a marked text says nothing about files that are pushed later.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const hash = (nodeId, x) => createHash('sha256').update(`${nodeId}\n${x}`).digest('hex').slice(0, 16);
const pick = (files, names) => files.filter((f) => names.includes(f.filename));

/** Changes when the post is edited or a flagged file changes, so an approved one cannot be swapped later. */
export function fingerprint({ item, files }) {
  if (!item.files) return hash(item.nodeId, item.body);
  // GitHub leaves out the patch of a large file, but never the hash of its content
  return hash(item.nodeId, JSON.stringify(pick(item.files, files).map((f) => [f.filename, f.sha ?? f.patch])));
}

/** Stays the same when the post is edited. The files of a pull request count as a post of their own. */
export const postKey = (item) => hash(item.nodeId, item.files ? 'files' : 'post').slice(0, 12);

/** What 1.x would have written. Its warnings covered all files, its notes the flagged ones. */
export function oldFingerprints({ item, files, noted = [] }) {
  if (!item.files) return [hash(item.nodeId, item.body)];
  // a patch that we put together ourselves was not there for version 1
  const patch = (f) => (f.read ? undefined : f.patch);
  const lists = [item.files, pick(item.files, files), pick(item.files, [...files, ...noted])];
  // up to 1.3.2 and from 1.3.3
  return [patch, (f) => patch(f) ?? f.sha].flatMap((of) => lists.map((l) => hash(item.nodeId, JSON.stringify(l.map((f) => [f.filename, of(f)])))));
}

// <!-- rsguard2 warning <post>:<print>:<steps> old:<print>:<steps> -->
// steps: h hidden, l label, r label for review
const MARKER = /^<!-- rsguard2 (warning|note)((?: (?:[0-9a-f]{12}|old):[0-9a-f]{16}:[hlr]{0,3})*) -->/;
const OLD_MARKER = /^<!-- rsguard(-note)?((?: [0-9a-f]{16})*) -->/;
const MOST = 1000; // GitHub allows 65,536 characters in a comment

/** What one of our comments says, or null if it is not one of ours. */
export function readMarker(body) {
  const m = MARKER.exec(body ?? '');
  if (m) {
    return { kind: m[1], entries: m[2].split(' ').filter(Boolean).map((e) => {
      const [post, print, steps] = e.split(':');
      return { post, print, steps: new Set(steps) };
    }) };
  }
  const old = OLD_MARKER.exec(body ?? '');
  if (!old) return null;
  // version 1 kept only in the text whether the posts were hidden
  const hid = /hidden automatically/.test(body);
  const entries = old[2].split(' ').filter(Boolean).map((print) => ({ post: 'old', print, steps: new Set(hid ? 'h' : '') }));
  if (!old[1] && !hid && !entries.length) entries.push({ post: 'old', print: '0'.repeat(16), steps: new Set() });
  return { kind: old[1] ? 'note' : 'warning', entries };
}

export const writeMarker = (kind, entries) => `<!-- rsguard2 ${kind}${entries.slice(-MOST).map((e) => ` ${e.post}:${e.print}:${[...e.steps].sort().join('')}`).join('')} -->`;

/** Is this us? A person can have the same name as a bot. */
export const isUs = (actor, { botLogin, isBot }) => actor?.login?.replace(/\[bot\]$/, '') === botLogin && (!isBot || actor.__typename === 'Bot');

/** Everything our comments in this thread say. Anyone can copy such a comment, so check who wrote it. */
export function recall(thread, us) {
  const own = thread.comments.filter((c) => isUs(c.author, us))
    .map((c) => ({ id: c.id, open: !c.isMinimized, ...readMarker(c.body) })).filter((c) => c.kind);
  return {
    own,
    /** The steps that are done for this version of a post, or null when there is no word about it. */
    steps(post, print) {
      const found = own.flatMap((c) => c.entries).filter((e) => e.post === post && e.print === print);
      return found.length ? new Set(found.flatMap((e) => [...e.steps])) : null;
    },
    old: (prints) => own.some((c) => c.entries.some((e) => e.post === 'old' && prints.includes(e.print))),
  };
}

/**
 * What the history of the thread says about a post that none of our comments mentions.
 * Discussions have no history.
 */
export function history(item, { thread, post, labelName, memory, us }) {
  // when GitHub does not say when the post was edited, it may have been just now
  const edited = 'editedAt' in post ? post.editedAt : Infinity;
  const changed = Math.max(edited, Date.parse(item.createdAt) || 0, ...(item.title === undefined ? [] : thread.events.renamed));
  const ours = thread.events.labelled.filter((e) => e.name === labelName && isUs(e.by, us));
  return {
    everLabelled: ours.length > 0,
    labelled: ours.some((e) => e.at > changed),
    // while our warning is still there, the deleted comment was about something else
    undone: !memory.own.some((c) => c.kind === 'warning') && thread.events.deleted.some((e) => isUs(e.author, us) && !isUs(e.by, us) && e.at > changed),
  };
}

/**
 * What a sweep has read, kept in a file between two runs. When it is missing or
 * damaged, every pull request is read again.
 */
export class State {
  constructor(path, version) {
    this.path = path;
    this.version = version;
    this.pulls = new Map();
    this.last = null; // start of the last sweep that read everything it looked for
    this.changed = false;
    if (!path) return;
    try {
      const s = JSON.parse(readFileSync(path, 'utf8'));
      if (Number.isFinite(s.last) && s.last <= Date.now()) this.last = s.last;
      for (const [n, p] of s.pulls) {
        if (!Number.isInteger(n) || typeof p !== 'object' || !p) continue;
        // new rules may see more, so read everything again, but remember what was reported
        const now = s.version === version;
        this.pulls.set(n, { head: now ? p.head : null, base: p.base, print: typeof p.print === 'string' ? p.print : null, next: now && Number.isInteger(p.next) ? p.next : null });
      }
    } catch { /* first run */ }
  }

  get(number) { return this.pulls.get(number); }

  /** The page of the file list to go on with, or null when all of them were read. */
  nextPage(number, { head, base }) {
    const p = this.pulls.get(number);
    return !!head && p?.head === head && p.base === base ? p.next : 1;
  }

  /** `print` is what was reported about the files, null when there was nothing. `next` is the first unread page. */
  set(number, { head, base }, print = null, next = null) {
    if (!this.path || !head) return;
    const old = this.pulls.get(number);
    if (old?.head === head && old.base === base && old.print === print && old.next === next) return;
    this.pulls.delete(number); // the newest go last
    this.pulls.set(number, { head, base, print, next });
    this.changed = true;
  }

  /** Every run would mean a new cache entry each time, so a little less exact will do. */
  finished(start) {
    if (!this.path || (!this.changed && start - this.last < 30 * 60_000)) return;
    this.last = start;
    this.changed = true;
  }

  save() {
    if (!this.changed) return;
    writeFileSync(this.path, JSON.stringify({ version: this.version, last: this.last, pulls: [...this.pulls].slice(-2000) }));
  }
}
