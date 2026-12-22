import { RULE } from './rules.js';

const AGENT_FILE = /(?:^|\/)(?:AGENTS\.md|CLAUDE\.md|GEMINI\.md|\.cursorrules|\.windsurfrules|\.mcp\.json|copilot-instructions\.md)$|(?:^|\/)\.(?:claude|cursor|gemini|codex)\//i;
// plain instructions, as opposed to settings, hooks and scripts
const AGENT_TEXT = /\.(?:mdc?|markdown|txt|rst)$|(?:^|\/)\.(?:cursorrules|windsurfrules|gitignore|gitkeep)$/i;
// a command, skill or agent in Markdown can still run something or lift a restriction
const AGENT_RUNS = /^\+\s{0,20}["']?(?:allowed-tools|hooks|mcpServers|permissionMode)["']?\s{0,5}:|^\+[^\n]{0,400}!`[^`\n]/m;
const WORKFLOW = /(?:^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i;
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rb|php|pl|lua|sh|bash|zsh|ps1|psm1|bat|cmd|gradle|groovy|kts?)$/i;
// nobody lines up code this far to the right
const FAR_RIGHT = /\S(?=([ \t]{30,4000}))\1(\S[^\n]{19,})/g;
const BINARY = /\.(?:woff2?|ttf|otf|eot|png|jpe?g|gif|ico|webp|avif|bmp|mp[34]|wav|ogg)$/i;
const SCRIPT = /\b(?:eval|require|import|function|atob|fromCharCode|child_process|exec|spawn)\s{0,3}\(|\bglobal(?:This)?\s{0,3}[[.]|=>\s{0,3}[{(]/;
// names that the common JavaScript scrambler leaves behind
const SCRAMBLED = /\b_0x[0-9a-f]{4,6}\b/g;
const PINNED = /\buses:\s{0,5}["']?([\w./-]{3,200})@[0-9a-f]{40}\b/gi;
const LOOSE = /\buses:\s{0,5}["']?([\w./-]{3,200})(?:@(?![0-9a-f]{40}\b)[^\s"'#]{0,100})?["']?(?=\s|$)/gi;

const width = (gap) => gap.length + 3 * (gap.match(/\t/g)?.length ?? 0);

function hidesCode(name, added) {
  if (BINARY.test(name)) return SCRIPT.test(added);
  if (!CODE.test(name)) return false;
  for (const m of added.matchAll(FAR_RIGHT)) {
    if (width(m[1]) >= 200 && !/^(?:\/\/|\/\*|\*|#|<!--|--)/.test(m[2]) && /[(=[]/.test(m[2])) return true;
  }
  return false;
}

const addsTarget = (added, removed) => /^\+\s{0,40}(?:"?on"?:.{0,200}\b)?pull_request_target\b/m.test(added) && !/\bpull_request_target\b/.test(removed);

function weakensWorkflow(added, removed) {
  if (/\bpermissions:\s{0,5}["']?write-all\b/.test(added) && !/\bwrite-all\b/.test(removed)) return true;
  if (/\bpersist-credentials:\s{0,5}["']?true\b/i.test(added) && /\bpersist-credentials:\s{0,5}["']?false\b/i.test(removed)) return true;
  const pinned = new Set([...removed.matchAll(PINNED)].map((m) => m[1].toLowerCase()));
  const still = new Set([...added.matchAll(PINNED)].map((m) => m[1].toLowerCase()));
  return [...added.matchAll(LOOSE)].some((m) => pinned.has(m[1].toLowerCase()) && !still.has(m[1].toLowerCase()));
}

/**
 * Score the files changed by a pull request from an outsider.
 * @param {{filename: string, patch?: string}[]} files
 * @returns the same as `analyze`, in `files` the names of the files that matched, and in `noted`
 *          those with nothing but a finding for the report
 */
export function analyzeFiles(files) {
  const all = new Set();
  const names = [];
  const noted = [];
  for (const f of files) {
    const hits = new Set();
    const lines = (f.patch ?? '').split('\n');
    const added = lines.filter((l) => l.startsWith('+')).join('\n');
    if (/(?:^|\/)(?:\.vscode\/tasks\.json|[^/]+\.code-workspace)$/i.test(f.filename) && /"runOn"\s*:\s*"folderOpen"/i.test(added)) hits.add('auto-run-task');
    if (AGENT_FILE.test(f.filename)) hits.add(AGENT_TEXT.test(f.filename) && !AGENT_RUNS.test(added) ? 'agent-text' : 'agent-config');
    if (hidesCode(f.filename, added)) hits.add('hidden-code');
    if (CODE.test(f.filename) && new Set(added.match(SCRAMBLED)).size >= 5) hits.add('scrambled-code');
    if (WORKFLOW.test(f.filename)) {
      const removed = lines.filter((l) => l.startsWith('-')).join('\n');
      if (weakensWorkflow(added, removed)) hits.add('weaker-workflow');
      if (addsTarget(added, removed)) hits.add('target-trigger');
    }
    if (hits.size) ([...hits].some((id) => RULE[id].points) ? names : noted).push(f.filename);
    for (const id of hits) all.add(id);
  }
  const signals = [...all].map((id) => ({ id, points: RULE[id].points, text: RULE[id].text })).sort((a, b) => b.points - a.points);
  // the other three also turn up in honest work, even together
  const hold = all.has('auto-run-task') || all.has('hidden-code') ? null : 'evidence';
  return { score: Math.min(100, signals.reduce((n, s) => n + s.points, 0)), signals, hold: names.length ? hold : null, files: names, noted };
}
