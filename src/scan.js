import { analyze, installAddresses, verdict } from '../engine/detector.js';
import { analyzeFiles, needsLook, unseen } from '../engine/files.js';
import { repeatedPosts } from '../engine/similar.js';
import { HIDEABLE } from './decide.js';

// TEST ONLY: the owner of this repository plays the stranger
const TRUSTED = new Set([]);
const FILE_PAGES = 30; // of 100 files, GitHub lists no more than that
const FILE_REQUESTS = 400; // per run, because a repository gets 1,000 requests an hour
const WITH_STATE = 150; // enough when the next run goes on where this one stopped
const FILE_TIME = 4 * 60_000; // the job is stopped after 10 minutes, and nothing is hidden before everything is read
const REVIEW_REQUESTS = 50; // per run, for reviews that the first question did not return
const RESERVE = 300; // requests in this hour that stay free for new posts and for other workflows
const SOURCES = 10; // files of one pull request whose content is fetched when GitHub leaves it out
const SOURCE_SIZE = 3_000_000; // bytes

const titled = (o) => `${o.title ?? o.name ?? ''}\n\n${o.body ?? ''}`;

export function itemFromEvent(name, p) {
  if (!['opened', 'created', 'edited', 'submitted', 'published', 'released'].includes(p.action)) return null;
  const thread = p.issue ?? p.pull_request ?? p.discussion;
  const from = (o, kind, body = o.body) => ({
    kind, body: body ?? '', nodeId: o.node_id, url: o.html_url, createdAt: o.created_at ?? o.submitted_at, updatedAt: o.updated_at ?? o.submitted_at,
    login: (o.user ?? o.author)?.login, userType: (o.user ?? o.author)?.type, association: o.author_association,
    title: o.title, ref: o.head?.ref,
    fresh: true, number: thread?.number, threadId: thread?.node_id, threadCreatedAt: thread?.created_at,
    threadAuthor: thread?.user?.login,
    previousBody: p.action === 'edited' ? p.changes?.body?.from : undefined,
  });
  switch (name) {
    case 'issue_comment': return from(p.comment, 'issue-comment');
    case 'pull_request_review_comment': return from(p.comment, 'review-comment');
    case 'pull_request_review': return from(p.review, 'review');
    case 'discussion_comment': return from(p.comment, 'discussion-comment');
    case 'issues': return from(p.issue, 'issue', titled(p.issue));
    case 'pull_request': return from(p.pull_request, 'pull-request', titled(p.pull_request));
    case 'discussion': return from(p.discussion, 'discussion', titled(p.discussion));
    case 'release': return from(p.release, 'release', titled(p.release));
    default: return null;
  }
}

// read at most once per run, and only when a post looks off
async function learnedAddresses(opts) {
  opts.learned ??= opts.gh ? installAddresses(await opts.gh.readme(opts.repo)) : [];
  return opts.learned;
}

export async function inspect(item, opts) {
  const { gh, repo, allow, warnAt, hideAt } = opts;
  const none = { item, score: 0, signals: [], verdict: 'clean' };
  // no exception for release notes: a lure there means the maintainer was hacked
  if (item.kind !== 'release' && (item.userType === 'Bot' || TRUSTED.has(item.association))) return { ...none, skipped: true };
  if (item.files) {
    const result = analyzeFiles(item.files);
    const v = verdict(result, { warnAt, hideAt });
    // worth a line in the report, but no label
    return { item, ...result, verdict: v === 'clean' && result.signals.length ? 'noted' : v };
  }
  const isOpening = ['issue', 'pull-request', 'discussion'].includes(item.kind);
  const ctx = { repo, allow, isOpening, isRelease: item.kind === 'release', title: item.title, ref: item.ref };
  let result = analyze(item.body, ctx);
  if (item.kind === 'release' && result.score > 0) {
    const learned = await learnedAddresses(opts).catch(() => []);
    result = analyze(item.body, { ...ctx, learned });
  }
  // the author lookup costs a request, so skip it for harmless text
  let unsure = null; // a lookup that decides whether hiding is allowed did not work
  // and for a post that is hidden already
  if ((result.score > 0 || result.bare) && item.kind !== 'release' && !item.hidden) {
    // the comment list does not say who opened the thread
    if (!item.threadCreatedAt && item.number && gh) {
      const t = await gh.issue(repo, item.number).catch((e) => { unsure = e; });
      Object.assign(item, { threadCreatedAt: t?.created_at, threadAuthor: t?.user?.login, threadId: t?.node_id ?? item.threadId });
    }
    const isThreadAuthor = false; // TEST ONLY
    const gap = (Date.parse(item.createdAt) - Date.parse(item.threadCreatedAt)) / 1000;
    const learned = await learnedAddresses(opts).catch((e) => { unsure = e; return []; });
    // lots of people sign up just to report a bug
    const age = gh && !isOpening ? await gh.accountAgeDays(item.login) : null;
    const judge = (accountAgeDays) => analyze(item.body, {
      ...ctx,
      learned,
      isThreadAuthor,
      accountAgeDays,
      replySeconds: HIDEABLE.has(item.kind) && !isThreadAuthor && Number.isFinite(gap) ? gap : null,
      previousBody: item.previousBody,
      editDelaySeconds: (Date.parse(item.updatedAt) - Date.parse(item.createdAt)) / 1000,
      repeated: item.repeated,
    });
    result = judge(age ?? null);
    // nor may a missing answer about the account look like missing evidence
    if (age === undefined && result.hold === 'evidence' && !judge(0).hold) result.hold = 'unchecked';
    if (unsure && !result.hold) result.hold = 'unchecked';
  }
  return { item, ...result, verdict: verdict(result, { warnAt, hideAt }) };
}

const restItem = (c, kind, parent = '') => ({
  kind, body: c.body ?? '', nodeId: c.node_id, url: c.html_url, createdAt: c.created_at, updatedAt: c.updated_at,
  login: c.user?.login, userType: c.user?.type, association: c.author_association, title: c.title,
  number: Number(parent.split('/').pop()) || undefined,
});
const gqlItem = (n, kind, thread, body = n.body) => ({
  kind, body: body ?? '', nodeId: n.id, url: n.url, createdAt: n.createdAt, updatedAt: n.updatedAt,
  login: n.author?.login, userType: n.author?.__typename, association: n.authorAssociation,
  title: n.title, threadId: thread?.id, threadCreatedAt: thread?.createdAt, threadAuthor: thread?.author?.login,
});

const POST = 'id body url createdAt updatedAt authorAssociation author{login __typename}';
const PAGE = 'pageInfo{hasPreviousPage}';
const DISCUSSIONS = `query($o:String!,$r:String!,$after:String){repository(owner:$o,name:$r){hasDiscussionsEnabled
  discussions(first:15,after:$after,orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor}
    nodes{${POST} title comments(last:40){${PAGE} nodes{${POST} isMinimized replies(last:20){${PAGE} nodes{${POST} isMinimized}}}}}}}}`;
const REVIEWS = `query($o:String!,$r:String!,$after:String){repository(owner:$o,name:$r){
  pullRequests(first:25,after:$after,orderBy:{field:UPDATED_AT,direction:DESC}){pageInfo{hasNextPage endCursor}
    nodes{id number createdAt updatedAt author{login} reviews(last:40){pageInfo{hasPreviousPage startCursor} nodes{${POST} isMinimized}}}}}}`;
const OLDER_REVIEWS = `query($id:ID!,$before:String){node(id:$id){... on PullRequest{reviews(last:100,before:$before){pageInfo{hasPreviousPage startCursor} nodes{${POST} isMinimized}}}}}`;
const COMMITS = `query($o:String!,$r:String!){repository(owner:$o,name:$r){commitComments(last:100){${PAGE} nodes{${POST} isMinimized}}}}`;

const isOutsider = (p) => p.user?.type !== 'Bot' && !TRUSTED.has(p.author_association);
const versionOf = (p) => ({ head: p.head?.sha, base: p.base?.ref, baseSha: p.base?.sha });

const TOO_MANY = '(too many to read them all)';

/** The text of a file, or null when it is too large or not text. */
function decode(bytes) {
  if (!bytes) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes);
  return bytes.subarray(0, 8000).includes(0) ? null : new TextDecoder().decode(bytes);
}

/** GitHub leaves out the changes of a large file. Put them together from its text now and before. */
async function readSource(gh, repo, f, base) {
  const now = decode(await gh.raw(`/repos/${repo}/git/blobs/${f.sha}`, SOURCE_SIZE));
  if (now === null) return;
  let before = '';
  if (f.status !== 'added' && base) {
    const path = (f.previous_filename ?? f.filename).split('/').map(encodeURIComponent).join('/');
    try { before = decode(await gh.raw(`/repos/${repo}/contents/${path}?ref=${base}`, SOURCE_SIZE)); } catch (e) { if (e.status !== 404) throw e; }
    if (before === null) return; // everything in it would look new
  }
  const lines = [now, before].map((t) => t.split('\n'));
  const [has, had] = lines.map((l) => new Set(l));
  // a file that was moved to where it starts to matter is new there
  const moved = f.status === 'renamed' && !f.changes;
  f.patch = ['@@', ...lines[1].filter((l) => !has.has(l)).map((l) => `-${l}`), ...lines[0].map((l) => (had.has(l) && !moved ? ' ' : '+') + l)].join('\n');
  f.read = true;
}

/**
 * One page of the file list. `same` means from the commit we think it is, `settled` that
 * asking again would not show more.
 */
async function readFiles(gh, repo, number, { head, baseSha }, page, budget) {
  budget.left--;
  const f = await gh.list(`/repos/${repo}/pulls/${number}/files`, page, page);
  const same = f.items.every((x) => x.status === 'removed' || !x.blob_url || x.blob_url.includes(`/blob/${head}/`));
  let settled = true;
  for (const x of f.items.filter(unseen).sort((a, b) => needsLook(b) - needsLook(a)).slice(0, SOURCES)) {
    if (budget.left < 2 || !budget.mayRead()) { settled = false; break; }
    budget.left -= 2;
    try { await readSource(gh, repo, x, baseSha); } catch (e) { if (e.temporary || gh.limited) settled = false; }
  }
  return { files: f.items, complete: f.complete || page >= FILE_PAGES, all: f.complete, same, settled };
}

function newBudget(gh, left, reserve = RESERVE) {
  const late = Date.now() + FILE_TIME;
  return { left, mayRead() { return this.left > 0 && gh.left > reserve && !gh.limited && Date.now() < late; } };
}

/**
 * One pull request, for a new comment below it or for pull_request_target. Its own events come with
 * a read-only token when it is from a fork, so a comment can be the first chance to act on it.
 */
export async function pullItems(gh, repo, number, { filePages = 3, reviews = true, isRead = () => false, hours = 24 } = {}) {
  const items = [];
  const missed = [];
  const part = async (name, fn) => { try { await fn(); } catch (e) { missed.push(`${name} of pull request #${number} (${e.message})`); } };
  const path = `/repos/${repo}/pulls/${number}`;
  const budget = newBudget(gh, filePages + 2 * SOURCES);
  await part('text', async () => {
    const p = await gh.request('GET', path);
    const post = { ...restItem(p, 'pull-request'), body: titled(p), number, threadId: p.node_id, ref: p.head?.ref };
    items.push(post);
    const version = versionOf(p);
    if (!isOutsider(p) || isRead(number, version)) return;
    await part('files', async () => {
      const files = [];
      let complete = false;
      for (let page = 1; page <= filePages && !complete && budget.mayRead(); page++) {
        const f = await readFiles(gh, repo, number, version, page, budget);
        files.push(...f.files);
        complete = f.all;
      }
      if (files.length) items.push({ ...post, kind: 'pull-request-files', files, version });
      if (!complete) missed.push(`files of pull request #${number} ${TOO_MANY}`);
    });
  });
  if (reviews) await part('reviews', async () => {
    if (gh.left <= RESERVE) throw new Error('left to the next sweep, few requests remain in this hour');
    const thread = items[0];
    const r = await gh.list(`${path}/reviews`, 3);
    if (!r.complete) missed.push(`reviews of pull request #${number} ${TOO_MANY}`);
    for (const x of r.items) {
      if (!x.body || Date.parse(x.submitted_at) < Date.now() - hours * 3_600_000) continue;
      items.push({ ...restItem({ ...x, created_at: x.submitted_at, updated_at: x.submitted_at }, 'review'), number, threadId: thread?.threadId, threadCreatedAt: thread?.createdAt, threadAuthor: thread?.login });
    }
  });
  return { items, missed };
}

/**
 * Everything that a program gets to see when it reads the thread of an event. Hidden comments count
 * as well, because only the page hides them.
 */
export async function wholeThread(gh, repo, payload) {
  const number = (payload.issue ?? payload.pull_request)?.number;
  if (!number) return { items: [], missed: ['the rest of the thread (only issues and pull requests can be read as a whole)'] };
  const items = [];
  const missed = [];
  const part = async (name, fn) => { try { if (await fn() === false) missed.push(`${name} of #${number} ${TOO_MANY}`); } catch (e) { missed.push(`${name} of #${number} (${e.message})`); } };
  const isPull = !!(payload.pull_request ?? payload.issue.pull_request);
  await part('text', async () => {
    const i = await gh.issue(repo, number);
    if (!i) throw new Error('not found');
    if (!isPull) items.push({ ...restItem(i, 'issue'), body: titled(i), number, threadId: i.node_id });
  });
  const comments = async (path, kind) => {
    const r = await gh.list(`/repos/${repo}/${path}`, 20);
    for (const c of r.items) items.push({ ...restItem(c, kind), number });
    return r.complete;
  };
  await part('comments', () => comments(`issues/${number}/comments`, 'issue-comment'));
  if (isPull) {
    const p = await pullItems(gh, repo, number, { filePages: FILE_PAGES, hours: Infinity });
    items.push(...p.items);
    missed.push(...p.missed);
    await part('review comments', () => comments(`pulls/${number}/comments`, 'review-comment'));
  }
  return { items, missed };
}

/**
 * The files of the pull requests that changed last. Forks only get a read-only token on
 * pull request events, so this is often the first look at them.
 * `nextPage(number, version)` is where to go on, null when there is nothing new to read.
 */
async function pullFiles(gh, repo, start, { nextPage = () => 1, requests, reserve, most = Infinity, texts = [] }) {
  const items = [];
  const missed = [];
  let skipped = 0;
  let unfinished = false;
  const pulls = [];
  let complete = false;
  for (let page = 1; page <= (most < 100 ? 1 : 10) && !complete; page++) {
    const batch = await gh.request('GET', `/repos/${repo}/pulls?state=all&sort=updated&direction=desc&per_page=100&page=${page}`);
    pulls.push(...batch.filter((p) => Date.parse(p.updated_at) >= start));
    complete = batch.length < 100 || Date.parse(batch.at(-1).updated_at) < start;
  }
  let queue = [];
  for (const p of pulls) {
    const text = texts.find((i) => i.kind === 'pull-request' && i.number === p.number);
    if (text) text.ref = p.head?.ref;
    if (!isOutsider(p)) continue;
    const version = versionOf(p);
    const page = nextPage(p.number, version);
    if (page) queue.push({ p, version, page });
    else skipped++;
  }
  // those that nobody has looked at come first
  queue = queue.sort((a, b) => (a.page > 1) - (b.page > 1)).slice(0, most);
  // One page of each pull request at a time, so large or numerous ones cannot keep a small one from being read.
  const budget = newBudget(gh, requests, reserve);
  while (queue.length && budget.mayRead()) {
    const next = [];
    for (const q of queue) {
      if (!budget.mayRead()) { next.push(q); continue; }
      try {
        const f = await readFiles(gh, repo, q.p.number, q.version, q.page, budget);
        if (!q.item) items.push(q.item = { ...restItem(q.p, 'pull-request-files'), files: [], number: q.p.number, threadId: q.p.node_id, version: q.version, same: true, next: q.page });
        q.item.files.push(...f.files);
        q.item.same &&= f.same;
        q.item.stuck ||= !f.settled;
        if (!q.item.stuck) q.item.next = f.complete ? null : q.page + 1;
        if (!f.complete) next.push({ ...q, page: q.page + 1 });
        else if (!f.all) missed.push(`files of pull request #${q.p.number} ${TOO_MANY}`);
      } catch (e) {
        missed.push(`files of pull request #${q.p.number} (${e.message})`);
        unfinished ||= !!e.temporary;
      }
    }
    queue = next;
  }
  for (const q of queue) if (q.item || q.page > 1) missed.push(`files of pull request #${q.p.number} ${TOO_MANY}`);
  unfinished ||= queue.length > 0 || items.some((i) => i.stuck);
  return { items, missed, skipped, unfinished, complete: complete && queue.every((q) => q.item || q.page > 1) };
}

/** For a new post when no sweep has run for a while: GitHub can start a scheduled run hours late. */
export async function newestPulls(gh, repo, hours, nextPage) {
  try { return await pullFiles(gh, repo, Date.now() - hours * 3_600_000, { nextPage, requests: 20, reserve: 500, most: 20 }); } catch (e) {
    return { items: [], missed: [`pull request files (${e.message})`] };
  }
}

/**
 * Collect every recent post in a repository.
 * `missed` lists what could not be read in full, so a partial sweep never looks clean.
 * `unfinished` means that another try may bring more, so the next sweep has to look back as far as this one.
 * `nextPage(number, version)` tells what an earlier run has read of a pull request.
 */
export async function recentItems(gh, repo, hours, nextPage) {
  const start = Date.now() - hours * 3_600_000;
  const since = encodeURIComponent(new Date(start).toISOString());
  const recent = (n) => Date.parse(n.updatedAt) >= start;
  const items = [];
  const missed = [];
  let skipped = 0;
  let unfinished = false;
  let blind = true; // nothing could be read at all
  const part = async (name, fn) => {
    try { if (await fn() === false) missed.push(`${name} (too many to read them all)`); blind = false; } catch (e) {
      missed.push(`${name} (${e.message})`);
      unfinished ||= !!e.temporary;
    }
  };

  await part('issues and pull requests', async () => {
    const r = await gh.list(`/repos/${repo}/issues?state=all&sort=updated&direction=desc&since=${since}`);
    for (const i of r.items) items.push({ ...restItem(i, i.pull_request ? 'pull-request' : 'issue'), body: titled(i), number: i.number, threadId: i.node_id });
    return r.complete;
  });
  await part('pull request files', async () => {
    const f = await pullFiles(gh, repo, start, { nextPage, requests: gh.token ? (nextPage ? WITH_STATE : FILE_REQUESTS) : 50, texts: items });
    items.push(...f.items);
    missed.push(...f.missed);
    skipped = f.skipped;
    unfinished ||= f.unfinished;
    return f.complete;
  });
  for (const [name, path, kind] of [['comments', 'issues/comments', 'issue-comment'], ['review comments', 'pulls/comments', 'review-comment']]) {
    await part(name, async () => {
      const r = await gh.list(`/repos/${repo}/${path}?sort=updated&direction=desc&since=${since}`);
      for (const c of r.items) items.push({ ...restItem(c, kind, c.issue_url ?? c.pull_request_url), hidden: !!c.minimized });
      return r.complete;
    });
  }

  // a release that a workflow publishes starts no other workflow
  await part('releases', async () => {
    const r = await gh.list(`/repos/${repo}/releases`, 1);
    for (const x of r.items) {
      const at = x.published_at ?? x.created_at;
      if (!x.draft && Math.max(Date.parse(at), Date.parse(x.updated_at) || 0) >= start) items.push({ ...restItem({ ...x, user: x.author, created_at: at, updated_at: at }, 'release'), body: titled(x) });
    }
  });

  if (!gh.token) {
    missed.push('discussions, review summaries and commit comments (these need a token)');
    return { items, missed, blind, skipped, unfinished };
  }
  const [o, r] = repo.split('/');
  const pages = async (query, pick, visit) => {
    let after = null;
    let complete = true;
    for (let page = 0; page < 10; page++) {
      const c = pick((await gh.graphql(query, { o, r, after })).repository);
      if (!c) return true;
      for (const n of c.nodes) if (recent(n)) complete = visit(n) && complete;
      if (!c.pageInfo.hasNextPage || !c.nodes.every(recent)) return complete;
      after = c.pageInfo.endCursor;
    }
    return false;
  };
  // cut off is fine as long as the rest is older than the window
  const whole = (c) => !c.pageInfo.hasPreviousPage || !c.nodes.length || Date.parse(c.nodes[0].createdAt) < start;
  const add = (n, kind, thread) => { if (recent(n)) items.push({ ...gqlItem(n, kind, thread), hidden: n.isMinimized }); };

  await part('discussions', () => pages(DISCUSSIONS, (x) => (x.hasDiscussionsEnabled ? x.discussions : null), (d) => {
    items.push(gqlItem(d, 'discussion', d, titled(d)));
    let ok = whole(d.comments);
    for (const c of d.comments.nodes) {
      add(c, 'discussion-comment', d);
      ok = whole(c.replies) && ok;
      for (const x of c.replies.nodes) add(x, 'discussion-comment', d);
    }
    return ok;
  }));
  await part('review summaries', async () => {
    let queue = [];
    const visit = (p, reviews) => {
      for (const n of reviews.nodes) if (n.body) add(n, 'review', p);
      if (!whole(reviews)) queue.push({ p, before: reviews.pageInfo.startCursor });
    };
    const complete = await pages(REVIEWS, (x) => x.pullRequests, (p) => {
      visit(p, p.reviews);
      return true;
    });
    // a review of a fork starts no workflow that may act on it, so this is the only look at it
    let left = REVIEW_REQUESTS;
    while (queue.length && left > 0) {
      const now = queue.splice(0, left);
      left -= now.length;
      const rest = queue;
      queue = [];
      for (const q of now) visit(q.p, (await gh.graphql(OLDER_REVIEWS, { id: q.p.id, before: q.before })).node.reviews);
      queue = [...rest, ...queue];
    }
    return complete && !queue.length;
  });
  await part('commit comments', async () => {
    const c = (await gh.graphql(COMMITS, { o, r })).repository.commitComments;
    for (const n of c.nodes) add(n, 'commit-comment');
    return whole(c);
  });
  return { items, missed, blind, skipped, unfinished };
}

export async function inspectAll(items, opts) {
  const scored = items.filter((i) => !i.hidden && !TRUSTED.has(i.association) && i.userType !== 'Bot' && analyze(i.body, opts).score > 0);
  const posts = scored.map((i) => ({ text: i.body, thread: i.threadId ?? `${i.number ?? i.url}`, author: i.login }));
  for (const n of repeatedPosts(posts)) scored[n].repeated = true;
  const out = [];
  for (const item of items) out.push(await inspect(item, opts));
  return out;
}

export const unreadFiles = (results) => results.filter((r) => r.unread)
  .map((r) => `files of pull request #${r.item.number} (could not read what is in ${r.unread} of them)`);
