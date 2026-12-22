import { RULE } from './rules.js';

const AGENT_FILE = /(?:^|\/)(?:AGENTS\.md|CLAUDE\.md|GEMINI\.md|\.cursorrules|\.windsurfrules|\.mcp\.json|copilot-instructions\.md)$|(?:^|\/)\.(?:claude|cursor|gemini|codex)\//i;
// plain instructions, as opposed to settings, hooks and scripts
const AGENT_TEXT = /\.(?:mdc?|markdown|txt|rst)$|(?:^|\/)\.(?:cursorrules|windsurfrules|gitignore|gitkeep)$/i;
// Settings on top of a command, skill or agent in Markdown that let it run something
const GRANT = /^(\s{0,20})["']?(?:allowed-tools|hooks|mcpServers|permissionMode)["']?\s{0,5}:/;
const TOOL = /^\s{0,20}-\s{1,5}["']?(?:Bash|Write|Edit|MultiEdit|NotebookEdit|WebFetch|Task|mcp__\w{1,80})(?:\([^)\n]{0,200}\))?["']?\s*$/;
// and the two ways to run a command as soon as the text is loaded
const RUNS = /(?:^|\s)!`[^`\n]|^\s{0,20}(?:```|~~~)!/;
const WORKFLOW = /(?:^|\/)\.github\/workflows\/[^/]+\.ya?ml$/i;
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rb|php|pl|lua|sh|bash|zsh|ps1|psm1|bat|cmd|gradle|groovy|kts?)$/i;
const TASKS = /(?:^|\/)(?:\.vscode\/tasks\.json|[^/]+\.code-workspace)$/i;
const ACTION = /(?:^|\/)action\.ya?ml$/i;
const PACKAGE = /(?:^|\/)package\.json$/;
const VENDORED = /(?:^|\/)(?:node_modules|site-packages|vendor|third_party)\//;
// Installing, building or testing a project runs these, nobody has to open them. Honest pull requests touch
// them all the time, so that alone means nothing.
const SELF_RUN = /(?:^|\/)(?:conftest\.py|setup\.py|(?:site|user)customize\.py|[^/]+\.pth|build\.rs|\.npmrc|\.yarnrc(?:\.yml)?|\.pnpmfile\.c?js|\.envrc|(?:GNU)?[Mm]akefile|[^/]+\.mk|noxfile\.py|gulpfile\.[cm]?js|\.pre-commit-config\.ya?ml|\.?lefthook\.ya?ml|binding\.gyp|gradlew(?:\.bat)?|(?:build|settings|init)\.gradle(?:\.kts)?|(?:vite|vitest|jest|webpack|rollup|babel|eslint|playwright|next|nuxt|astro|svelte|tailwind|postcss|cypress)\.config\.[cm]?[jt]s|extconf\.rb|Rakefile|Gemfile)$|(?:^|\/)(?:\.husky|\.githooks|\.devcontainer|\.cargo)\/|(?:^|\/)\.github\/actions\//;
const INSTALL_HOOK = /^\+\s{0,20}"(?:(?:pre|post)?install|(?:pre|post)?prepare|prepublish)"\s{0,3}:\s{0,3}"((?:[^"\\\n]|\\.){1,20000})/gm;
const INLINE_CODE = /\bnode\s{1,3}(?:-e|--eval|-p)\b|\bpython3?\s{1,3}-c\b|\b(?:curl|wget|irm|iwr|powershell|pwsh|nc|base64|xxd)\b|https?:\/\/|\b(?:ba|z)?sh\s{1,3}-c\b|\$\(|\beval\b|\bchild_process\b/i;
const NETWORK = /\bcurl\s|\bwget\s|\brequests\.(?:get|post|put|request)\b|\burlopen\b|\burllib\.request\b|\burlretrieve\b|\bhttpx\.\w|\bfetch\s{0,3}\(|\bhttps?\.(?:get|request)\s{0,3}\(|\bsocket\.(?:socket|create_connection)\b|\bInvoke-(?:WebRequest|RestMethod)\b|\/dev\/tcp\/|\b(?:ureq|reqwest)::/;
const DECODE_RUN = /\b(?:exec|eval|compile)\s{0,3}\([^\n]{0,200}(?:b64decode|fromhex|atob|decompress|Buffer\.from|marshal)|(?:b64decode|fromhex|atob)[^\n]{0,300}\b(?:exec|eval|Popen|spawn|system)\s{0,3}\(|\bbase64\s{1,3}(?:-d|-D|--decode)\b[^\n]{0,200}\|\s{0,3}(?:ba|z)?sh\b|\beval\b[^\n]{0,200}\bbase64\s{1,3}(?:-d|-D|--decode)/;
const WHOLE_ENV = /(?:dumps|str|repr|print|urlencode|list)\(\s{0,3}(?:dict\()?\s{0,3}os\.environ\s{0,3}[),]|\b(?:json|data|params|body|content)\s{0,3}=\s{0,3}(?:[\w.]{1,20}\(){0,2}\s{0,3}os\.environ\s{0,3}[),]|JSON\.stringify\(\s{0,3}process\.env\s{0,3}[,)]|\bprintenv\b(?!\s{1,3}\w)|(?:^|[\s;&|(`])env\s{0,3}(?:\|(?!\s{0,3}(?:grep|sort\s{0,3}$))|>)|toJSON\(\s{0,3}secrets\s{0,3}\)|std::env::vars\(\)/m;
const TOKEN_STORE = /\.extraheader\b|\.git\/config\b|\.git-credentials\b|\.aws\/credentials|\.ssh\/id_|169\.254\.169\.254|ACTIONS_RUNTIME_TOKEN|ACTIONS_ID_TOKEN_REQUEST_TOKEN|\bgh\s{1,3}auth\s{1,3}token\b/;
// the memory and environment of another program, where a workflow keeps its secrets
const OTHER_PROCESS = /\/proc\/(?:\d+|\*|\$\w{1,20}|\$?\{\w{1,20}\})\/(?:environ|mem)\b|\bRunner\.Worker\b/;
// a workflow that lists the changed files in a script runs what is in their names
const NAME_CODE = /\$\(|\$\{?IFS|`|[;|&]\s{0,3}(?:(?:ba|z)?sh|curl|wget|env|echo|cat|id|python3?|node)\b|[\n\r]/;
const MAKEFILE = /(?:^|\/)(?:GNU)?makefile$|\.mk$/i;
// every kind of space, and the letters that look like one
const GAP = /[\s\u115f\u1160\u200b-\u200f\u2060\u2800\u3164\uffa0]{30,}/g;
const HASH = /\.(?:py|rb|php|pl|sh|bash|zsh|ps1|psm1|ya?ml|mk)$|makefile$/i;
// what the hash of an empty file always is
const EMPTY = 'e69de29bb2d1d6434b8b29ae775ad8c2e48c5391';
const BINARY = /\.(?:woff2?|ttf|otf|eot|png|jpe?g|gif|ico|webp|avif|bmp|mp[34]|wav|ogg)$/i;
const SCRIPT = /\b(?:eval|require|import|function|atob|fromCharCode|child_process|exec|spawn)\s{0,3}\(|\bglobal(?:This)?\s{0,3}[[.]|=>\s{0,3}[{(]/;
// names that the common JavaScript scrambler leaves behind
const SCRAMBLED = /\b_0x[0-9a-f]{4,6}\b/g;
const PINNED = /\buses:\s{0,5}["']?([\w./-]{3,200})@[0-9a-f]{40}\b/gi;
const LOOSE = /\buses:\s{0,5}["']?([\w./-]{3,200})(?:@(?![0-9a-f]{40}\b)[^\s"'#]{0,100})?["']?(?=\s|$)/gi;

const width = (gap) => gap.length + 3 * (gap.match(/\t/g)?.length ?? 0);

function onlyComment(name, before, rest) {
  // it could be the inside of a string, or start a new line for the program that reads it
  if (/["'`]/.test(before) || /[\r\u2028\u2029]/.test(rest)) return false;
  if (HASH.test(name)) return rest.startsWith('#');
  if (/\.lua$/i.test(name)) return rest.startsWith('--');
  return rest.startsWith('//') || (rest.startsWith('/*') && !/\*\/\s*\S/.test(rest));
}

function hidesCode(name, added) {
  if (BINARY.test(name)) return SCRIPT.test(added);
  const shell = WORKFLOW.test(name) || MAKEFILE.test(name);
  if (!shell && !CODE.test(name)) return false;
  for (const line of added.split('\n')) {
    let column = 0;
    for (const gap of line.slice(1).matchAll(GAP)) {
      column += width(gap[0]);
      // nobody lines up code this far to the right
      if (column < 200) continue;
      const at = 1 + gap.index + gap[0].length;
      const rest = line.slice(at).trimEnd();
      if (rest.length >= 20 && (shell ? /[(=[|;&$]/ : /[(=[]/).test(rest) && !onlyComment(name, line.slice(1, at), rest)) return true;
      break;
    }
  }
  return false;
}

/** Settings text without comments and escapes, the way the editor reads it. */
const plain = (text) => text.replace(/[\r\u2028\u2029]/g, '\n')
  .replace(/"(?:[^"\\\n]|\\.)*"?|\/\*(?:[^]*?\*\/|[^]*)|\/\/[^\n]*/g, (s) => (s[0] === '"' ? s : ' '))
  .replace(/\\u([0-9a-f]{4})/gi, (_, x) => String.fromCharCode(parseInt(x, 16)));

/** 2 when a change adds a task that starts by itself, 1 when it changes a file that has one. */
function startsItself(patch, added) {
  const count = (text) => plain(text).match(/"folderOpen"/gi)?.length ?? 0;
  if (/"runOn"\s*:\s*"folderOpen"/i.test(added) || count(added.replace(/^\+/gm, ''))) return 2;
  let result = 0;
  for (const hunk of patch.split(/^@@.*$/m)) {
    const lines = hunk.split('\n');
    const side = (other) => count(lines.filter((l) => l[0] !== other).map((l) => l.slice(1)).join('\n'));
    const now = side('-');
    if (now > side('+')) return 2;
    if (now) result = 1;
  }
  return result;
}

const isSelfRun = (name) => (PACKAGE.test(name) || SELF_RUN.test(name)) && !VENDORED.test(name);

/** These can run something without anybody opening them. */
export const needsLook = (f) => ([TASKS, WORKFLOW, AGENT_FILE].some((re) => re.test(f.filename)) ? 2 : Number(isSelfRun(f.filename)));

/** GitHub leaves out the changes of large and binary files, and shows nothing for a file that was only moved. */
export function unseen(f) {
  if (f.read) return false; // we have fetched it
  if (f.status === 'removed' || f.sha === EMPTY) return false;
  const kind = [TASKS, WORKFLOW, AGENT_FILE].find((re) => re.test(f.filename));
  if (f.status === 'renamed' && kind && !kind.test(f.previous_filename ?? '')) return true;
  if (f.patch || (f.status === 'renamed' && !f.changes)) return false;
  return !!kind || CODE.test(f.filename) || isSelfRun(f.filename) || MAKEFILE.test(f.filename) || (BINARY.test(f.filename) && f.changes > 0);
}

/** Does a change to written instructions also let them run something? */
function runsSomething(patch) {
  let grant = null; // how far the open list of permissions is indented
  for (const l of patch.split('\n')) {
    if (l.startsWith('-') || l.startsWith('\\')) continue;
    if (l.startsWith('@@')) { grant = null; continue; }
    const line = l.slice(1);
    const key = GRANT.exec(line);
    if (key) grant = key[1].length;
    else if (line.trim() && grant !== null && !(/^\s*/.exec(line)[0].length > grant || /^\s*-(?!-)/.test(line))) grant = null;
    if (l.startsWith('+') && line.trim() && (grant !== null || TOOL.test(line) || RUNS.test(line))) return true;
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
 * @param {{filename: string, patch?: string, status?: string, changes?: number, sha?: string, previous_filename?: string}[]} files
 * @returns the same as `analyze`, in `files` the names of the files that matched, in `noted` those with
 *          nothing but a finding for the report, and in `unread` how many files a rule would have looked at
 *          if GitHub had shown what is in them
 */
export function analyzeFiles(files) {
  const all = new Set();
  const names = [];
  const noted = [];
  let unread = 0;
  for (const f of files) {
    const hits = new Set();
    const lines = (f.patch ?? '').split('\n');
    const added = lines.filter((l) => l.startsWith('+')).join('\n');
    if (unseen(f)) {
      unread++;
      if (TASKS.test(f.filename) || WORKFLOW.test(f.filename)) hits.add('check-by-hand');
    }
    if (added && TASKS.test(f.filename)) {
      const starts = startsItself(f.patch, added);
      if (starts) hits.add(starts === 2 ? 'auto-run-task' : 'check-by-hand');
    }
    if (AGENT_FILE.test(f.filename) && f.status !== 'removed') {
      hits.add(AGENT_TEXT.test(f.filename) && !unseen(f) && !runsSomething(f.patch ?? '') ? 'agent-text' : 'agent-config');
    }
    if (hidesCode(f.filename, added)) hits.add('hidden-code');
    if (CODE.test(f.filename) && new Set(added.match(SCRAMBLED)).size >= 5) hits.add('scrambled-code');
    if (NAME_CODE.test(f.filename) && f.status !== 'removed') hits.add('workflow-code');
    if (added && !VENDORED.test(f.filename)) {
      const now = added.replace(/^\+/gm, '');
      if (PACKAGE.test(f.filename) && [...added.matchAll(INSTALL_HOOK)].some((m) => INLINE_CODE.test(m[1]))) hits.add('install-code');
      const steals = (WHOLE_ENV.test(now) || TOKEN_STORE.test(now)) && NETWORK.test(now);
      if ((isSelfRun(f.filename) && (steals || DECODE_RUN.test(now))) || ((CODE.test(f.filename) || isSelfRun(f.filename)) && OTHER_PROCESS.test(now))) hits.add('secret-reader');
    }
    if (ACTION.test(f.filename) && weakensWorkflow(added, lines.filter((l) => l.startsWith('-')).join('\n'))) hits.add('weaker-workflow');
    if (WORKFLOW.test(f.filename)) {
      const removed = lines.filter((l) => l.startsWith('-')).join('\n');
      if (weakensWorkflow(added, removed)) hits.add('weaker-workflow');
      if (addsTarget(added, removed)) hits.add('target-trigger');
    }
    if (hits.size) ([...hits].some((id) => RULE[id].points) ? names : noted).push(f.filename);
    for (const id of hits) all.add(id);
  }
  const signals = [...all].map((id) => ({ id, points: RULE[id].points, text: RULE[id].text })).sort((a, b) => b.points - a.points);
  // the others also turn up in honest work, even together
  const hold = all.has('auto-run-task') || all.has('hidden-code') ? null : 'evidence';
  return { score: Math.min(100, signals.reduce((n, s) => n + s.points, 0)), signals, hold: names.length ? hold : null, files: names, noted, unread };
}
