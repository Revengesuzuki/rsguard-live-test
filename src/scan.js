import { createHash } from 'node:crypto';
import { analyze, installAddresses, verdict } from '../engine/detector.js';
import { analyzeFiles } from '../engine/files.js';
import { repeatedPosts } from '../engine/similar.js';

// TEST ONLY: the owner of this repository plays the stranger
const TRUSTED = new Set([]);
// GitHub has no way to hide the opening post of a thread
export const HIDEABLE = new Set(['issue-comment', 'review-comment', 'review', 'discussion-comment']);

const titled = (o) => `${o.title ?? o.name ?? ''}\n\n${o.body ?? ''}`;

export function itemFromEvent(name, p) {
  if (!['opened', 'created', 'edited', 'submitted', 'published', 'released'].includes(p.action)) return null;
  const thread = p.issue ?? p.pull_request ?? p.discussion;
  const from = (o, kind, body = o.body) => ({
    kind, body: body ?? '', nodeId: o.node_id, url: o.html_url, createdAt: o.created_at ?? o.submitted_at, updatedAt: o.updated_at ?? o.submitted_at,
    login: (o.user ?? o.author)?.login, userType: (o.user ?? o.author)?.type, association: o.author_association,
    title: o.title, ref: o.head?.ref,
    number: thread?.number, threadId: thread?.node_id, threadCreatedAt: thread?.created_at,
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
    return { item, ...result, verdict: verdict(result, { warnAt, hideAt }) };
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
  if ((result.score > 0 || result.bare) && item.kind !== 'release') {
    // the comment list does not say who opened the thread
    if (!item.threadCreatedAt && item.number && gh) {
      const t = await gh.issue(repo, item.number).catch((e) => { unsure = e; });
      Object.assign(item, { threadCreatedAt: t?.created_at, threadAuthor: t?.user?.login, threadId: t?.node_id ?? item.threadId });
    }
    const isThreadAuthor = false; // TEST ONLY
    const gap = (Date.parse(item.createdAt) - Date.parse(item.threadCreatedAt)) / 1000;
    const learned = await learnedAddresses(opts).catch((e) => { unsure = e; return []; });
    result = analyze(item.body, {
      ...ctx,
      learned,
      isThreadAuthor,
      // lots of people sign up just to report a bug
      accountAgeDays: gh && !isOpening ? await gh.accountAgeDays(item.login) : null,
      replySeconds: HIDEABLE.has(item.kind) && !isThreadAuthor && Number.isFinite(gap) ? gap : null,
      previousBody: item.previousBody,
      editDelaySeconds: (Date.parse(item.updatedAt) - Date.parse(item.createdAt)) / 1000,
      repeated: item.repeated,
    });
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
    nodes{id number headRefName createdAt updatedAt author{login} reviews(last:40){${PAGE} nodes{${POST} isMinimized}}}}}}`;
const COMMITS = `query($o:String!,$r:String!){repository(owner:$o,name:$r){commitComments(last:100){${PAGE} nodes{${POST} isMinimized}}}}`;

/**
 * The pull request below a new comment. Its own events come with a read-only
 * token when it is from a fork, a comment is the first chance to act on it.
 */
export async function pullItems(gh, repo, number) {
  const items = [];
  const missed = [];
  const part = async (name, fn) => { try { await fn(); } catch (e) { missed.push(`${name} of pull request #${number} (${e.message})`); } };
  const path = `/repos/${repo}/pulls/${number}`;
  await part('text', async () => {
    const p = await gh.request('GET', path);
    const post = { ...restItem(p, 'pull-request'), body: titled(p), number, threadId: p.node_id, ref: p.head?.ref };
    items.push(post);
    if (p.user?.type === 'Bot' || TRUSTED.has(p.author_association)) return;
    await part('files', async () => {
      const f = await gh.list(`${path}/files`, 3);
      items.push({ ...post, kind: 'pull-request-files', files: f.items });
      if (!f.complete) missed.push(`files of pull request #${number} (too many to read them all)`);
    });
  });
  await part('reviews', async () => {
    const thread = items[0];
    for (const r of (await gh.list(`${path}/reviews`, 3)).items) {
      if (!r.body || Date.parse(r.submitted_at) < Date.now() - 86_400_000) continue;
      items.push({ ...restItem({ ...r, created_at: r.submitted_at, updated_at: r.submitted_at }, 'review'), number, threadId: thread?.threadId, threadCreatedAt: thread?.createdAt, threadAuthor: thread?.login });
    }
  });
  return { items, missed };
}

/**
 * Collect every recent post in a repository.
 * `missed` lists what could not be read in full, so a partial sweep never looks clean.
 */
export async function recentItems(gh, repo, hours) {
  const start = Date.now() - hours * 3_600_000;
  const since = encodeURIComponent(new Date(start).toISOString());
  const recent = (n) => Date.parse(n.updatedAt) >= start;
  const items = [];
  const missed = [];
  let blind = true; // nothing could be read at all
  const part = async (name, fn) => {
    try { if (await fn() === false) missed.push(`${name} (too many to read them all)`); blind = false; } catch (e) { missed.push(`${name} (${e.message})`); }
  };

  await part('issues and pull requests', async () => {
    const r = await gh.list(`/repos/${repo}/issues?state=all&sort=updated&direction=desc&since=${since}`);
    for (const i of r.items) items.push({ ...restItem(i, i.pull_request ? 'pull-request' : 'issue'), body: titled(i), number: i.number, threadId: i.node_id });
    // forks only get a read-only token on pull request events, so look at the files here
    const pulls = r.items.filter((i) => i.pull_request && i.user?.type !== 'Bot' && !TRUSTED.has(i.author_association));
    for (const i of pulls.slice(0, 50)) {
      let f;
      try { f = await gh.list(`/repos/${repo}/pulls/${i.number}/files`, 3); } catch (e) { missed.push(`files of pull request #${i.number} (${e.message})`); continue; }
      items.push({ ...restItem(i, 'pull-request-files'), files: f.items, number: i.number, threadId: i.node_id });
      if (!f.complete) missed.push(`files of pull request #${i.number} (too many to read them all)`);
    }
    return r.complete && pulls.length <= 50;
  });
  for (const [name, path, kind] of [['comments', 'issues/comments', 'issue-comment'], ['review comments', 'pulls/comments', 'review-comment']]) {
    await part(name, async () => {
      const r = await gh.list(`/repos/${repo}/${path}?sort=updated&direction=desc&since=${since}`);
      for (const c of r.items) if (!c.minimized) items.push(restItem(c, kind, c.issue_url ?? c.pull_request_url));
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
    return { items, missed, blind };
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
  const add = (n, kind, thread) => { if (!n.isMinimized && recent(n)) items.push(gqlItem(n, kind, thread)); };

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
  await part('review summaries', () => pages(REVIEWS, (x) => x.pullRequests, (p) => {
    const text = items.find((i) => i.kind === 'pull-request' && i.number === p.number);
    if (text) text.ref = p.headRefName;
    for (const n of p.reviews.nodes) if (n.body) add(n, 'review', p);
    return whole(p.reviews);
  }));
  await part('commit comments', async () => {
    const c = (await gh.graphql(COMMITS, { o, r })).repository.commitComments;
    for (const n of c.nodes) add(n, 'commit-comment');
    return whole(c);
  });
  return { items, missed, blind };
}

export async function inspectAll(items, opts) {
  const scored = items.filter((i) => !TRUSTED.has(i.association) && i.userType !== 'Bot' && analyze(i.body, opts).score > 0);
  const posts = scored.map((i) => ({ text: i.body, thread: i.threadId ?? `${i.number ?? i.url}`, author: i.login }));
  for (const n of repeatedPosts(posts)) scored[n].repeated = true;
  const out = [];
  for (const item of items) out.push(await inspect(item, opts));
  return out;
}

// changes when the post is edited, so an approved post cannot be swapped later
export const fingerprint = (item) => createHash('sha256').update(`${item.nodeId}\n${item.files ? JSON.stringify(item.files.map((f) => [f.filename, f.patch])) : item.body}`).digest('hex').slice(0, 16);

const MARKER = /^<!-- rsguard((?: [0-9a-f]{16})*) -->/;

/** Posts we already hid in this thread, or null if this is not one of our warnings. */
export function readMarker(body) {
  const m = MARKER.exec(body ?? '');
  return m && m[1].split(' ').filter(Boolean);
}

const NOTE = /^<!-- rsguard-note((?: [0-9a-f]{16})*) -->/;

/** File changes we already reported in this pull request, or null if this is not one of our notes. */
export function readNote(body) {
  const m = NOTE.exec(body ?? '');
  return m && m[1].split(' ').filter(Boolean);
}

export function noteComment(prints, signals) {
  return [
    `<!-- rsguard-note${prints.slice(-200).map((p) => ` ${p}`).join('')} -->`,
    '> [!NOTE]',
    '> A maintainer should look at these changes before merging:',
    ...signals.map((s) => `> - ${s.text}`),
    '>',
    '> <sub>Honest pull requests do this too, so this is no verdict. Remove the label when you have looked. rsGuard uses this note to remember these files, so leave it here. It speaks up again only when they change.</sub>',
  ].join('\n');
}

export function warningComment(prints, hidden) {
  return [
    `<!-- rsguard${prints.slice(-200).map((p) => ` ${p}`).join('')} -->`,
    '> [!CAUTION]',
    `> A post in this thread contains a command or download that looks like malware${hidden ? ', so it was hidden automatically' : ''}.`,
    '> **Please do not run it or open it.**',
    '>',
    '> If you already did, disconnect that computer from the internet, scan it, and change your passwords from a different device.',
    '>',
    '> <sub>rsGuard checks the text, not the person, and it can be wrong. If this was your post, ask a maintainer to look at it. Maintainers can unhide it, remove the label and delete this comment. rsGuard will leave the post alone unless it is edited.</sub>',
  ].join('\n');
}
