// Looks at the setup of rsGuard in a repository and changes nothing. What it cannot see it calls
// "cannot tell", because a wrong "all fine" is worse than no check.
const USES = /^\s*(?:-\s*)?uses:\s*["']?revengesuzuki\/rsguard(?:-live-test)?(\/\.github\/workflows\/[\w.-]+)?@([^\s"'#]+)/im;
const LIVE = ['issues', 'issue_comment'];
const DAY = 86_400_000;

/** What a workflow file says, as far as a few patterns can tell. */
export function readWorkflow(text) {
  const yaml = text.replace(/\r/g, '').replace(/^\s*#.*$/gm, '').replace(/\s#.*$/gm, '');
  const uses = USES.exec(yaml);
  if (!uses) return null;
  const on = /^["']?on["']?:([^\n]*(?:\n(?=[ \t]|\n)[^\n]*)*)/m.exec(yaml)?.[1] ?? '';
  const events = new Set([...on.matchAll(/(?:^|\n)\s{1,8}(?:-\s*)?["']?([a-z_]+)["']?\s*(?=:|\n|$)|[[,\s]([a-z_]+)(?=\s*[,\]])|^\s*([a-z_]+)\s*$/g)].map((m) => m[1] ?? m[2] ?? m[3]));
  const may = (name) => new RegExp(`^\\s+["']?${name}["']?:\\s*["']?write\\b`, 'm').test(yaml) || /^\s*permissions:\s*["']?write-all\b/m.test(yaml);
  return {
    shared: !!uses[1], version: uses[2], events,
    mode: /^\s+mode:\s*["']?(\w+)/m.exec(yaml)?.[1] ?? 'report',
    may: { issues: may('issues'), 'pull-requests': may('pull-requests'), discussions: may('discussions') },
    state: /^\s+state-file:/m.test(yaml),
    stored: /\bactions\/cache(?:\/save)?@/.test(yaml),
  };
}

const ago = (ms) => (ms < 2 * 3_600_000 ? `${Math.round(ms / 60_000)} minutes` : ms < 2 * DAY ? `${Math.round(ms / 3_600_000)} hours` : `${Math.round(ms / DAY)} days`);

/** @returns {Promise<{state: 'ok'|'problem'|'unknown'|'note', text: string}[]>} */
export async function check(gh, repo, { label, reviewLabel }, now = Date.now()) {
  const out = [];
  const say = (state, text) => out.push({ state, text });
  const get = async (path) => {
    try { return { value: await gh.request('GET', `/repos/${repo}${path}`) }; } catch (e) { return { error: e, missing: e.status === 404 }; }
  };

  const { value: info } = await get('');
  const list = await get('/contents/.github/workflows');
  if (list.error && !list.missing) {
    say('unknown', `The workflow files could not be read (${list.error.message}).`);
    return out;
  }
  const files = [];
  for (const f of (list.value ?? []).filter((x) => /\.ya?ml$/i.test(x.name))) {
    try {
      const text = await gh.raw(`/repos/${repo}/contents/${f.path.split('/').map(encodeURIComponent).join('/')}`, 1_000_000);
      const w = text && readWorkflow(new TextDecoder().decode(text));
      if (w) files.push({ ...w, path: f.path, name: f.name });
    } catch (e) { say('unknown', `\`${f.name}\` could not be read (${e.message}).`); }
  }
  // a trial and this check do not protect anything
  const real = files.filter((f) => f.events.size && ![...f.events].every((e) => e === 'workflow_dispatch'));
  if (!real.length) {
    say('problem', 'No workflow on the default branch runs rsGuard by itself.');
    return out;
  }

  const live = real.filter((f) => LIVE.every((e) => f.events.has(e)));
  if (live.length) say('ok', `\`${live[0].name}\` starts for new issues and comments.`);
  else say('problem', `No workflow starts for both ${LIVE.map((e) => `\`${e}\``).join(' and ')}, so new posts wait for the sweep.`);
  const sweeps = real.filter((f) => f.events.has('schedule'));
  if (!sweeps.length) say('problem', 'No workflow has a `schedule`, so pull requests from forks, reviews and releases are not checked.');

  for (const f of real) {
    if (f.mode === 'protect') {
      const needed = ['issues', 'pull-requests', ...(info?.has_discussions ? ['discussions'] : [])].filter((p) => !f.may[p]);
      if (needed.length) say('problem', `\`${f.name}\` is in protect mode, but lacks ${needed.map((p) => `\`${p}: write\``).join(' and ')}.`);
    } else say('note', `\`${f.name}\` only reports. It hides and labels nothing.`);
    if (f.state && f.events.has('schedule') && !f.stored) say('problem', `\`${f.name}\` has a \`state-file\` that no step stores, so every sweep starts from nothing.`);
  }
  const versions = [...new Set(real.map((f) => f.version))];
  if (versions.length > 1) say('problem', `The files use different versions: ${versions.map((x) => `\`${x}\``).join(', ')}.`);

  const all = await get('/actions/workflows?per_page=100');
  for (const f of real) {
    const w = all.value?.workflows?.find((x) => x.path === f.path);
    if (!w) {
      say('unknown', all.error ? `Whether \`${f.name}\` is switched on. A private repository needs \`actions: read\` for that.` : `\`${f.name}\` is not in the list of workflows yet.`);
      continue;
    }
    if (w.state !== 'active') { say('problem', `\`${f.name}\` is switched off (${w.state}). Open the Actions tab and enable it.`); continue; }
    const runs = await get(`/actions/workflows/${w.id}/runs?per_page=50`);
    if (runs.error) { say('unknown', `The last runs of \`${f.name}\` could not be read (${runs.error.message}).`); continue; }
    const done = runs.value.workflow_runs.filter((x) => x.status === 'completed' && !['skipped', 'cancelled'].includes(x.conclusion));
    if (f.events.has('pull_request_target')) {
      const last = done.find((x) => x.event === 'pull_request_target');
      if (!last) say('unknown', `Whether GitHub lets \`${f.name}\` start for pull requests. It has not tried yet.`);
      else if (last.conclusion === 'startup_failure') say('problem', `GitHub blocks \`${f.name}\` for pull requests. Allow this file under Settings > Actions > Policies, or delete it.`);
    }
    const last = done.find((x) => x.event !== 'pull_request_target');
    if (!last) { if (!f.events.has('pull_request_target') || f.events.size > 1) say('unknown', `\`${f.name}\` has not run yet.`); } else if (last.conclusion !== 'success') say('problem', `The last run of \`${f.name}\` ended with ${last.conclusion}: ${last.html_url}`);
    else say('ok', `\`${f.name}\` last ran ${ago(now - Date.parse(last.created_at))} ago.`);
    if (f.events.has('schedule')) {
      const swept = done.find((x) => ['schedule', 'push', 'workflow_dispatch'].includes(x.event) && x.conclusion === 'success');
      const planned = done.some((x) => x.event === 'schedule');
      if (swept && now - Date.parse(swept.created_at) > 2 * DAY) say('problem', `The last sweep was ${ago(now - Date.parse(swept.created_at))} ago.`);
      if (!planned) say('unknown', `Whether the schedule of \`${f.name}\` works. Among its last ${runs.value.workflow_runs.length} runs GitHub started none by schedule, and the first one can take many hours.`);
    }
  }

  for (const name of [label, reviewLabel].filter(Boolean)) {
    const l = await get(`/labels/${encodeURIComponent(name)}`);
    if (l.missing) say('note', `The label \`${name}\` does not exist yet. rsGuard creates it when it needs it.`);
    else if (l.error) say('unknown', `Whether the label \`${name}\` exists (${l.error.message}).`);
  }
  say('unknown', 'Whether rules of your organization or Settings > Actions limit these workflows. A workflow cannot read that.');
  return out;
}

const HEAD = { problem: 'Problem', unknown: 'Cannot tell', note: 'Good to know', ok: 'Works' };

export function report(found) {
  const n = (state) => found.filter((x) => x.state === state).length;
  const lines = ['## rsGuard setup check', '', `${n('problem')} problem(s), ${n('unknown')} thing(s) that this check cannot see.`];
  for (const state of Object.keys(HEAD)) if (n(state)) lines.push('', `**${HEAD[state]}**`, '', ...found.filter((x) => x.state === state).map((x) => `- ${x.text}`));
  return lines.join('\n');
}
