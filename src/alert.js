// One issue for the maintainers, off by default. It lists what rsGuard did in a wave of
// attacks, with links and without a word of the lures themselves.
const MARK = '<!-- rsguard2 alert -->';
const TITLE = 'rsGuard: posts that need a look';
const MOST = 100; // lines
const TRIES = 3;
const NAMES = {
  issue: 'issue', 'pull-request': 'pull request', 'pull-request-files': 'files of a pull request', 'issue-comment': 'comment',
  'review-comment': 'review comment', review: 'review', discussion: 'discussion', 'discussion-comment': 'discussion comment', release: 'release',
};
// these may have reached the secrets of a workflow before anybody could hide a thing
export const REACHES_SECRETS = new Set(['workflow-code', 'install-code', 'secret-reader']);

// a plain link to github.com would leave a mention below every thread in the list
const link = (url) => url.replace(/^https:\/\/github\.com\//, 'https://redirect.github.com/');
const isLine = (l) => /^- \d{4}-\d\d-\d\d \d\d:\d\d UTC, \[/.test(l);
const urlOf = (l) => /\]\((\S+?)\)/.exec(l)?.[1];

export function line({ r, done }, now = new Date()) {
  const advice = r.signals.some((s) => REACHES_SECRETS.has(s.id)) ? ' **Look at the workflow runs of that minute.**' : '';
  return `- ${now.toISOString().slice(0, 16).replace('T', ' ')} UTC, [${NAMES[r.item.kind] ?? 'post'}](${link(r.item.url)}): ${done}. ${r.signals.slice(0, 3).map((s) => s.text).join('; ')}.${advice}`;
}

export const linesOf = (body) => (body ?? '').split(/\r?\n/).filter(isLine);

/** One line for each post, the newest last. */
export function merge(old, more) {
  const now = new Set(more.map(urlOf));
  return [...old.filter((l) => !now.has(urlOf(l))), ...more].slice(-MOST);
}

export function render(lines) {
  return [
    MARK,
    'rsGuard found these posts. It is no verdict about the people who wrote them. Do not run or open anything from these posts.',
    '',
    ...lines,
    '',
    ...(lines.some((l) => l.includes('**Look at')) ? ['Some of them are aimed at your workflows. When one of those ran at that time, delete its log and change the secrets that it could read.', ''] : []),
    'Close this issue when you are done. The next find opens a new one.',
  ].join('\n');
}

/**
 * @param rows what this run found and did, `{ r, done }`
 * @returns what happened, for the log
 */
export async function alert(o, rows, wait = 2000) {
  const { gh, repo, us } = o;
  const changed = rows.filter(({ done }) => /^(?:hidden|labelled|warning|note)/.test(done));
  if (!changed.length) return null;
  const author = us.isBot ? `${us.botLogin}[bot]` : us.botLogin;
  const mine = async () => (await gh.request('GET', `/repos/${repo}/issues?state=open&creator=${encodeURIComponent(author)}&sort=created&direction=asc&per_page=100`))
    .filter((i) => i.user?.login === author && !i.pull_request && i.body?.startsWith(MARK));
  const more = changed.map((x) => line(x));
  const has = (i) => more.every((l) => linesOf(i.body).includes(l));
  const write = (i) => gh.request('PATCH', `/repos/${repo}/issues/${i.number}`, { body: render(merge(linesOf(i.body), more)) });

  let [first] = await mine();
  let own = null;
  if (!first) {
    // a label for review is no reason to start a new issue
    if (!changed.some(({ r }) => r.verdict === 'malicious' || r.signals.some((s) => REACHES_SECRETS.has(s.id)))) return null;
    own = await gh.request('POST', `/repos/${repo}/issues`, { title: TITLE, body: render(more) });
  } else await write(first);
  // Other runs do the same at this moment. The oldest issue wins, and nobody's lines get lost.
  for (let n = 1; n < TRIES; n++) {
    await new Promise((done) => { setTimeout(done, wait); });
    [first] = await mine();
    if (!first || has(first)) break;
    await write(first);
  }
  if (own && first && first.number !== own.number) {
    await gh.request('PATCH', `/repos/${repo}/issues/${own.number}`, { state: 'closed', state_reason: 'not_planned' });
    own = null;
  }
  return own ? 'opened an issue for the maintainers' : 'updated the issue for the maintainers';
}
