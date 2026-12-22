const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const GRAPHQL = process.env.GITHUB_GRAPHQL_URL || `${API}/graphql`;
const RETRY = [500, 1500]; // milliseconds
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// Version 1 left this pair of reactions on the posts it had dealt with. We only read them.
const V1_SEEN = ['EYES', 'CONFUSED'];
const THREAD_PAGES = 20; // of 100 comments
const EVENT_PAGES = 10; // of 100 deleted comments
const LOGIN = /^[a-z\d](?:[a-z\d-]{0,38})(?:_[a-z\d]{1,8})?$/i;

const eventsOf = (nodes) => (nodes ?? []).map((e) => ({ at: Date.parse(e.createdAt), by: e.actor, name: e.label?.name, author: e.deletedCommentAuthor }));

async function readUpTo(res, max) {
  const parts = [];
  let size = 0;
  for await (const part of res.body) {
    size += part.length;
    if (size > max) return null; // leaving the loop also stops the download
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export class GitHub {
  constructor(token) {
    this.token = token;
    this.users = new Map();
    this.insiders = new Map();
    this.labels = new Map();
    this.issues = new Map();
    this.threads = new Map();
    this.left = Infinity; // requests that GitHub still allows in this hour, for all workflows together
    this.problems = new Set(); // lookups that failed, for the report
  }

  /** `once` is for calls that must not run twice, such as posting a comment. */
  async request(method, url, body, once = method !== 'GET', max = 0) {
    for (let n = 0; ; n++) {
      try { return await this.send(method, url, body, max); } catch (e) {
        if (this.limited && method === 'GET') throw e;
        e.temporary = !e.status || e.status >= 500 || e.status === 429 || e.retryAfter != null;
        const wait = e.retryAfter != null ? e.retryAfter * 1000 : RETRY[n];
        if (once || !e.temporary || n >= RETRY.length || wait > 30_000) throw e;
        await sleep(wait);
      }
    }
  }

  async send(method, url, body, max) {
    if (this.limited && method === 'GET') throw Object.assign(new Error('GitHub API rate limit reached'), { status: 429 });
    const res = await fetch(url.startsWith('http') ? url : API + url, {
      method,
      headers: {
        accept: max ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
        'user-agent': 'rsguard',
        'x-github-api-version': '2022-11-28',
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    if (url !== GRAPHQL && res.headers.has('x-ratelimit-remaining')) this.left = Number(res.headers.get('x-ratelimit-remaining'));
    if (!res.ok) {
      const e = new Error(`GitHub API ${method} ${new URL(res.url || url, API).pathname} returned ${res.status}`);
      e.status = res.status;
      const after = Number(res.headers.get('retry-after') ?? NaN);
      if (Number.isFinite(after)) e.retryAfter = after;
      // asking on would only make GitHub block us for longer
      if (method === 'GET' && !(e.retryAfter <= 30) && (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0'))) this.limited = true;
      throw e;
    }
    if (max) return readUpTo(res, max);
    return res.status === 204 ? null : res.json();
  }

  /** The bytes of a file, or null when there are more than `max`. */
  async raw(url, max) { return this.request('GET', url, undefined, false, max); }

  async graphql(query, variables, once = false) {
    const r = await this.request('POST', GRAPHQL, { query, variables }, once);
    // GraphQL errors come back with status 200
    if (r.errors?.length) throw Object.assign(new Error(`GitHub GraphQL failed: ${r.errors[0].type ?? 'ERROR'} ${String(r.errors[0].message ?? '').slice(0, 200)}`), { gone: r.errors[0].type === 'NOT_FOUND' });
    return r.data;
  }

  /** Null when there is no such account, undefined when GitHub did not answer. */
  async accountAgeDays(login) {
    if (!LOGIN.test(login ?? '')) return null;
    if (!this.users.has(login)) {
      let age = null;
      try {
        const u = await this.request('GET', `/users/${login}`);
        age = (Date.now() - Date.parse(u.created_at)) / 86_400_000;
      } catch (e) {
        // score without the age, but only a deleted account is normal
        if (e.status !== 404) {
          this.problems.add(`age of an account (${e.message.replace(/\/users\/\S+/, '/users')})`);
          age = undefined;
        }
      }
      this.users.set(login, age === undefined || Number.isFinite(age) ? age : null);
    }
    return this.users.get(login);
  }

  /**
   * Can this account change the repository? A member who keeps the membership
   * private looks like a stranger in every list. Null when GitHub did not answer.
   */
  async isInsider(repo, login) {
    return false; // TEST ONLY
    if (!LOGIN.test(login ?? '')) return false;
    if (!this.insiders.has(login)) {
      let inside = false;
      try {
        const p = await this.request('GET', `/repos/${repo}/collaborators/${login}/permission`);
        inside = ['admin', 'write'].includes(p.permission) || ['maintain', 'triage'].includes(p.role_name);
      } catch (e) {
        // 404 is a stranger, 403 a token that may not ask
        if (this.limited || ![403, 404].includes(e.status)) {
          this.problems.add(`rights of an author (${e.message.replace(/\/collaborators\/\S+/, '/collaborators')})`);
          inside = null;
        }
      }
      this.insiders.set(login, inside);
    }
    return this.insiders.get(login);
  }

  async list(path, maxPages = 10, from = 1) {
    const items = [];
    for (let page = from; page <= maxPages; page++) {
      const batch = await this.request('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`);
      items.push(...batch);
      if (batch.length < 100) return { items, complete: true };
    }
    return { items, complete: false };
  }

  async minimize(nodeId) {
    const d = await this.graphql('mutation($id:ID!){minimizeComment(input:{subjectId:$id,classifier:SPAM}){minimizedComment{isMinimized}}}', { id: nodeId });
    if (!d?.minimizeComment?.minimizedComment?.isMinimized) throw new Error('GitHub did not confirm that the comment was hidden');
  }

  /** Is a post hidden now, when was it edited, and did version 1 mark this version of it? */
  async state(nodeId) {
    const d = await this.graphql(`query($id:ID!){node(id:$id){... on Minimizable{isMinimized} ... on Comment{lastEditedAt}
      ... on Reactable{reactionGroups{content createdAt viewerHasReacted}}}}`, { id: nodeId });
    if (!d?.node) return { deleted: true };
    const editedAt = Date.parse(d.node.lastEditedAt ?? 0);
    const mine = (d.node.reactionGroups ?? []).filter((g) => V1_SEEN.includes(g.content) && g.viewerHasReacted);
    return { hidden: d.node.isMinimized === true, editedAt, reactedByV1: mine.length === V1_SEEN.length && mine.every((g) => Date.parse(g.createdAt) > editedAt) };
  }

  async issue(repo, number) {
    if (!this.issues.has(number)) {
      let issue = null;
      try { issue = await this.request('GET', `/repos/${repo}/issues/${number}`); } catch (e) {
        if (![404, 410].includes(e.status)) throw e; // those two mean deleted or moved
      }
      this.issues.set(number, issue);
    }
    return this.issues.get(number);
  }

  /**
   * The issue, pull request or discussion that a post belongs to: its labels, comments and
   * the events that tell what became of our work. Discussions have no such events.
   */
  async thread(repo, item, fresh = false) {
    if (!item.threadId) {
      const issue = item.number && await this.issue(repo, item.number);
      if (!issue) return null;
      item.threadId = issue.node_id;
    }
    const id = item.threadId;
    if (fresh) this.threads.delete(id);
    if (!this.threads.has(id)) this.threads.set(id, await this.readThread(id));
    return this.threads.get(id);
  }

  async readThread(id) {
    const who = '{login __typename}';
    // the newest first: a very long thread is not read to the end
    const page = `comments(last:100,before:$before){pageInfo{hasPreviousPage startCursor} nodes{id body isMinimized author${who}}}`;
    // One list for each kind of event. In a common one a stranger could push ours out by posting and deleting comments.
    const deleted = `deleted:timelineItems(last:100,before:$before,itemTypes:[COMMENT_DELETED_EVENT]){pageInfo{hasPreviousPage startCursor} nodes{... on CommentDeletedEvent{createdAt actor${who} deletedCommentAuthor${who}}}}`;
    const events = `labelled:timelineItems(last:100,itemTypes:[LABELED_EVENT]){nodes{... on LabeledEvent{createdAt actor${who} label{name}}}}
      renamed:timelineItems(last:1,itemTypes:[RENAMED_TITLE_EVENT]){nodes{... on RenamedTitleEvent{createdAt}}}`;
    const part = `id labels(first:100){nodes{name}} ${page}`;
    const ask = async (query, before) => (await this.graphql(query, { id, before }))?.node;
    const n = await ask(`query($id:ID!,$before:String){node(id:$id){... on Discussion{${part}} ... on Issue{${part} ${deleted} ${events}} ... on PullRequest{${part} ${deleted} ${events}}}}`, null);
    if (!n) throw new Error('Could not read the thread');
    const older = async (first, field, query, most) => {
      const nodes = [...(first?.nodes ?? [])];
      let info = first?.pageInfo;
      for (let i = 1; info?.hasPreviousPage; i++) {
        if (i >= most) return { nodes, complete: false };
        const next = (await ask(query, info.startCursor))[field];
        nodes.unshift(...next.nodes);
        info = next.pageInfo;
      }
      return { nodes, complete: true };
    };
    const comments = await older(n.comments, 'comments', `query($id:ID!,$before:String){node(id:$id){... on Discussion{${page}} ... on Issue{${page}} ... on PullRequest{${page}}}}`, THREAD_PAGES);
    if (!comments.complete) this.problems.add(`comments of a thread (more than ${THREAD_PAGES * 100})`);
    const gone = await older(n.deleted, 'deleted', `query($id:ID!,$before:String){node(id:$id){... on Issue{${deleted}} ... on PullRequest{${deleted}}}}`, EVENT_PAGES);
    return {
      id: n.id, labels: n.labels.nodes.map((l) => l.name), comments: comments.nodes,
      events: { labelled: eventsOf(n.labelled?.nodes), deleted: eventsOf(gone.nodes), renamed: eventsOf(n.renamed?.nodes).map((e) => e.at) },
    };
  }

  async labelId(repo, name, description) {
    if (!this.labels.has(name)) {
      // asked this way it still works when the other kind of request is used up
      const [o, r] = repo.split('/');
      const find = async () => (await this.graphql('query($o:String!,$r:String!,$name:String!){repository(owner:$o,name:$r){label(name:$name){id}}}', { o, r, name })).repository?.label?.id;
      let id = await find();
      if (!id) {
        try { id = (await this.request('POST', `/repos/${repo}/labels`, { name, color: 'b60205', description })).node_id; } catch (x) {
          if (x.status !== 422) throw x; // another run was faster
          id = await find();
        }
      }
      this.labels.set(name, id);
    }
    return this.labels.get(name);
  }

  async addLabel(repo, threadId, name, description) {
    await this.graphql('mutation($id:ID!,$labels:[ID!]!){addLabelsToLabelable(input:{labelableId:$id,labelIds:$labels}){clientMutationId}}', { id: threadId, labels: [await this.labelId(repo, name, description)] });
  }

  /** Returns the id of the new comment. */
  async reply(item, threadId, body) {
    const q = item.kind.startsWith('discussion')
      ? 'mutation($id:ID!,$body:String!){addDiscussionComment(input:{discussionId:$id,body:$body}){comment{id}}}'
      : 'mutation($id:ID!,$body:String!){addComment(input:{subjectId:$id,body:$body}){commentEdge{node{id}}}}';
    const d = await this.graphql(q, { id: threadId, body }, true);
    return d.addDiscussionComment?.comment?.id ?? d.addComment?.commentEdge?.node?.id;
  }

  /** Only for a comment that this very run has posted. */
  async deleteReply(item, commentId) {
    const name = item.kind.startsWith('discussion') ? 'deleteDiscussionComment' : 'deleteIssueComment';
    await this.graphql(`mutation($id:ID!){${name}(input:{id:$id}){clientMutationId}}`, { id: commentId });
  }

  async updateReply(item, commentId, body) {
    const q = item.kind.startsWith('discussion')
      ? 'mutation($id:ID!,$body:String!){updateDiscussionComment(input:{commentId:$id,body:$body}){clientMutationId}}'
      : 'mutation($id:ID!,$body:String!){updateIssueComment(input:{id:$id,body:$body}){clientMutationId}}';
    await this.graphql(q, { id: commentId, body });
  }

  async readme(repo) {
    try {
      const r = await this.request('GET', `/repos/${repo}/readme`);
      return Buffer.from(r.content ?? '', 'base64').toString('utf8');
    } catch (e) {
      if (e.status === 404) return '';
      this.problems.add(`README (${e.message})`);
      throw e;
    }
  }
}
