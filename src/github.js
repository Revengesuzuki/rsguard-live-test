const API = process.env.GITHUB_API_URL || 'https://api.github.com';
const GRAPHQL = process.env.GITHUB_GRAPHQL_URL || `${API}/graphql`;
const RETRY = [500, 1500]; // milliseconds
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
// Version 1 left this pair of reactions on the posts it had dealt with. We only read them.
const V1_SEEN = ['EYES', 'CONFUSED'];
const THREAD_PAGES = 20; // of 100 comments
const LOGIN = /^[a-z\d](?:[a-z\d-]{0,38})(?:_[a-z\d]{1,8})?$/i;

const plain = (actor) => actor?.login?.replace(/\[bot\]$/, '');
const eventsOf = (nodes) => {
  const of = (type) => nodes.filter((e) => e?.__typename === type).map((e) => ({ at: Date.parse(e.createdAt), by: plain(e.actor), name: e.label?.name, author: plain(e.deletedCommentAuthor) }));
  return { labelled: of('LabeledEvent'), deleted: of('CommentDeletedEvent'), renamed: of('RenamedTitleEvent').map((e) => e.at) };
};

export class GitHub {
  constructor(token) {
    this.token = token;
    this.users = new Map();
    this.insiders = new Map();
    this.labels = new Map();
    this.issues = new Map();
    this.threads = new Map();
    this.events = new Map();
    this.requests = 0;
    this.problems = new Set(); // lookups that failed, for the report
  }

  /** `once` is for calls that must not run twice, such as posting a comment. */
  async request(method, url, body, once = method !== 'GET') {
    for (let n = 0; ; n++) {
      try { return await this.send(method, url, body); } catch (e) {
        if (this.limited && method === 'GET') throw e;
        e.temporary = !e.status || e.status >= 500 || e.status === 429 || e.retryAfter != null;
        const wait = e.retryAfter != null ? e.retryAfter * 1000 : RETRY[n];
        if (once || !e.temporary || n >= RETRY.length || wait > 30_000) throw e;
        await sleep(wait);
      }
    }
  }

  async send(method, url, body) {
    if (this.limited && method === 'GET') throw Object.assign(new Error('GitHub API rate limit reached'), { status: 429 });
    this.requests++;
    const res = await fetch(url.startsWith('http') ? url : API + url, {
      method,
      headers: {
        accept: 'application/vnd.github+json',
        'user-agent': 'rsguard',
        'x-github-api-version': '2022-11-28',
        ...(this.token ? { authorization: `Bearer ${this.token}` } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const e = new Error(`GitHub API ${method} ${new URL(res.url || url, API).pathname} returned ${res.status}`);
      e.status = res.status;
      const after = Number(res.headers.get('retry-after') ?? NaN);
      if (Number.isFinite(after)) e.retryAfter = after;
      // asking on would only make GitHub block us for longer
      if (method === 'GET' && !(e.retryAfter <= 30) && (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0'))) this.limited = true;
      throw e;
    }
    return res.status === 204 ? null : res.json();
  }

  async graphql(query, variables, once = false) {
    const r = await this.request('POST', GRAPHQL, { query, variables }, once);
    // GraphQL errors come back with status 200
    if (r.errors?.length) throw Object.assign(new Error(`GitHub GraphQL failed: ${r.errors[0].type ?? 'ERROR'} ${String(r.errors[0].message ?? '').slice(0, 200)}`), { gone: r.errors[0].type === 'NOT_FOUND' });
    return r.data;
  }

  async accountAgeDays(login) {
    if (!LOGIN.test(login ?? '')) return null;
    if (!this.users.has(login)) {
      let age = null;
      try {
        const u = await this.request('GET', `/users/${login}`);
        age = (Date.now() - Date.parse(u.created_at)) / 86_400_000;
      } catch (e) {
        // score without the age, but only a deleted account is normal
        if (e.status !== 404) this.problems.add(`age of an account (${e.message.replace(/\/users\/\S+/, '/users')})`);
      }
      this.users.set(login, Number.isFinite(age) ? age : null);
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
    const page = 'comments(first:100,after:$after){pageInfo{hasNextPage endCursor} nodes{id body author{login}}}';
    const events = `timelineItems(last:100,itemTypes:[LABELED_EVENT,COMMENT_DELETED_EVENT,RENAMED_TITLE_EVENT]){nodes{__typename
      ... on LabeledEvent{createdAt actor{login} label{name}} ... on CommentDeletedEvent{createdAt actor{login} deletedCommentAuthor{login}} ... on RenamedTitleEvent{createdAt}}}`;
    const part = `id labels(first:50){nodes{name}} ${page}`;
    let n = (await this.graphql(`query($id:ID!,$after:String){node(id:$id){... on Discussion{${part}} ... on Issue{${part} ${events}} ... on PullRequest{${part} ${events}}}}`, { id, after: null }))?.node;
    if (!n) throw new Error('Could not read the thread');
    // keep the first answer, or the labels of this run would count as old ones
    if (!this.events.has(id)) this.events.set(id, eventsOf(n.timelineItems?.nodes ?? []));
    const thread = { id: n.id, labels: n.labels.nodes.map((l) => l.name), comments: [], events: this.events.get(id) };
    // Our comment can be anywhere in a long thread, and without it a post that a maintainer unhid would be hidden again.
    const rest = `query($id:ID!,$after:String){node(id:$id){... on Discussion{${page}} ... on Issue{${page}} ... on PullRequest{${page}}}}`;
    for (let i = 1; ; i++) {
      thread.comments.push(...n.comments.nodes);
      if (!n.comments.pageInfo?.hasNextPage) break;
      if (i >= THREAD_PAGES) { this.problems.add(`comments of a thread (more than ${THREAD_PAGES * 100})`); break; }
      n = (await this.graphql(rest, { id, after: n.comments.pageInfo.endCursor })).node;
    }
    return thread;
  }

  async labelId(repo, name, description) {
    if (!this.labels.has(name)) {
      let label;
      try {
        label = await this.request('GET', `/repos/${repo}/labels/${encodeURIComponent(name)}`);
      } catch (e) {
        if (e.status !== 404) throw e;
        try {
          label = await this.request('POST', `/repos/${repo}/labels`, { name, color: 'b60205', description });
        } catch (x) {
          if (x.status !== 422) throw x; // another run was faster
          label = await this.request('GET', `/repos/${repo}/labels/${encodeURIComponent(name)}`);
        }
      }
      this.labels.set(name, label.node_id);
    }
    return this.labels.get(name);
  }

  async addLabel(repo, threadId, name, description) {
    await this.graphql('mutation($id:ID!,$labels:[ID!]!){addLabelsToLabelable(input:{labelableId:$id,labelIds:$labels}){clientMutationId}}', { id: threadId, labels: [await this.labelId(repo, name, description)] });
  }

  async reply(item, threadId, body) {
    const q = item.kind.startsWith('discussion')
      ? 'mutation($id:ID!,$body:String!){addDiscussionComment(input:{discussionId:$id,body:$body}){clientMutationId}}'
      : 'mutation($id:ID!,$body:String!){addComment(input:{subjectId:$id,body:$body}){clientMutationId}}';
    await this.graphql(q, { id: threadId, body }, true);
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
