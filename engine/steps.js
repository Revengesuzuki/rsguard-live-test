// Finds a download in one step and the command that runs it in another. Each step looks
// harmless alone: save a script, make it executable, start it.
import { foldLookalikes, unfold } from './normalize.js';

const PROMPT = /^[ \t>]{0,12}(?:(?:[-*+]|\d{1,2}[.)])[ \t]{1,4})?(?:(?:PS(?:[ \t][^\n>]{0,80})?>|[$#%>]|[\w.-]{1,30}@[\w.-]{1,40}[^\n$#]{0,40}[$#])[ \t]{1,3})?/;

/** The commands of a post, one per line: code blocks, inline code, and lines that are a command themselves. */
function commandLines(segments) {
  const out = [];
  for (const seg of segments) {
    for (const line of seg.replace(/[ \t][`\\^]\n/g, ' ').split('\n')) {
      const inline = [...line.matchAll(/(?<!`)`([^`\n]{2,2000})`(?!`)/g)].map((m) => m[1]);
      out.push(...(inline.length ? inline : [line]).map((l) => l.replace(PROMPT, '').trim()).filter(Boolean));
    }
  }
  return out;
}

const FETCH = /(?:^|[\s;&|($`"'=])(curl|wget|irm|iwr|invoke-restmethod|invoke-webrequest|start-bitstransfer)(?:\.exe)?\s/i;
const PS = /\b(?:irm|iwr|invoke-\w|start-bitstransfer|new-object|downloadfile|downloadstring)/i;
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SHELL = '(?:(?:ba|z|da|k|fi)?sh|source|\\.|python3?|perl|ruby|node|osascript|php)';

/** Name of the file that this command saves, without its folder. */
function savedFile(line) {
  const word = '["\']?([^\\s"\';|&<>]{1,200})';
  const m = new RegExp(`\\.downloadfile\\([^,\\n]{1,500},\\s{0,3}${word}`, 'i').exec(line)
    ?? new RegExp(`\\s(?:-OutFile|-Destination|--output(?:-document)?)[\\s=]{1,3}${word}`, 'i').exec(line)
    ?? (/\bcurl\b/i.test(line) ? new RegExp(`\\s-[a-zA-Z]{0,8}o\\s{0,3}${word}`).exec(line) : null)
    ?? (/\bwget\b/i.test(line) ? new RegExp(`\\s-[a-zA-Z]{0,8}O\\s{0,3}${word}`).exec(line) : null)
    ?? (/\b(?:iwr|invoke-webrequest)\b/i.test(line) ? new RegExp(`\\s-o(?:ut\\w{0,3})?\\s{1,3}${word}`, 'i').exec(line) : null)
    ?? new RegExp(`(?<![\\d&>])>{1,2}\\s{0,3}${word}`).exec(line)
    ?? new RegExp(`\\|\\s{0,3}(?:sudo\\s{1,3})?(?:tee|out-file|set-content)\\s{1,3}(?:-(?:filepath|path)\\s{1,3})?${word}`, 'i').exec(line);
  // wget keeps the name from the address, curl only does so when asked
  const own = m ?? (/\bwget\b/i.test(line) || /\bcurl\b[^\n]{0,300}\s(?:-[a-zA-Z]{0,8}O|--remote-name)/.test(line) ? /https?:\/\/[^\s"'?#]{3,400}\/([\w.%+-]{1,120})/i.exec(line) : null);
  const path = own?.[1].replace(/[)}\],]+$/, '') ?? '';
  const name = path.split(/[\\/]/).pop();
  if (/^(?:null|nul|-|\$null)?$/i.test(name)) return null;
  // a one-letter name is only safe to look for together with its folder
  return name.length > 1 ? name : name === path ? null : path;
}

/** Is this file started by one of these commands? */
function runsFile(name, lines) {
  const path = `["']?(?:[^\\s"';|&<>]{0,200}[\\\\/])?${escape(name)}(?=["'\\s;&|)]|$)`;
  const start = '(?:^|[;&|]\\s{0,3}|\\b(?:sudo|then|do)\\s{1,3})';
  const byName = /\.(?:exe|bat|cmd|ps1|msi|vbs|hta|com|scr)$/i.test(name);
  const re = new RegExp([
    `${start}(?:/\\S{1,20}/)?${SHELL}\\s{1,3}(?:-\\w{1,8}\\s{1,3}){0,3}${path}`,
    `${start}(?:powershell|pwsh)(?:\\.exe)?\\s[^\\n;|]{0,120}?${path}`,
    `${start}(?:&|start|start-process|saps|invoke-item|ii|cmd(?:\\.exe)?\\s{1,3}/[ck]|wscript|cscript|mshta|msiexec(?:\\.exe)?\\s{1,3}/\\w{1,3}|rundll32|regsvr32)(?:\\.exe)?\\s{0,3}(?:(?:/\\w{1,8}|-\\w{1,12}|"")\\s{1,3}){0,3}${path}`,
    `(?:invoke-expression|\\biex)\\b[^\\n;]{0,60}(?:gc|cat|type|get-content)\\s{1,3}(?:-raw\\s{1,3})?${path}`,
    `(?:gc|cat|type|get-content)\\s{1,3}(?:-raw\\s{1,3})?${path}[^\\n;]{0,40}\\|\\s{0,3}(?:iex|invoke-expression|(?:ba|z)?sh)\\b`,
    `${start}["']?(?:\\.{1,2}[\\\\/]|~/|/(?:tmp|var|home|opt|usr)/|\\$\\w{1,20}[\\\\/]|\\$env:\\w{1,20}[\\\\/]|%\\w{1,20}%[\\\\/])(?:[^\\s"';|&<>]{0,200}[\\\\/])?${escape(name)}(?=["'\\s;&|)]|$)`,
    ...(byName ? [`${start}${path}`] : []),
  ].join('|'), 'im');
  return re.test(lines);
}

/** Is the text that was put into this variable run later? */
function runsVariable(name, lines) {
  const v = `\\$\\{?${escape(name)}\\b\\}?`;
  return new RegExp([
    `(?:\\biex|\\binvoke-expression|\\[scriptblock\\]::create\\(|\\beval|\\b(?:ba|z|da)?sh\\s{1,3}-c|\\b(?:ba|z|da)?sh\\s{0,3}<<<)[\\s("'&{$]{0,8}${v}`,
    `${v}(?:\\.content)?["']?\\)?\\s{0,3}\\|\\s{0,3}(?:sudo\\s{1,3})?(?:iex|invoke-expression|(?:ba|z|da)?sh|python3?)\\b`,
  ].join('|'), 'i').test(lines);
}

/**
 * @param {string[]} segments code blocks and lines of the post
 * @returns {{id: string, command: string}[]} the downloads that a later step runs
 */
export function steppedDownloads(segments) {
  if (!segments.some((s) => FETCH.test(s) || /downloadfile|downloadstring/i.test(s))) return [];
  const lines = unfold(foldLookalikes(commandLines(segments).join('\n').slice(0, 60_000))).split('\n');
  const out = [];
  for (const [i, line] of lines.entries()) {
    if (out.length >= 5) break;
    if (line.length > 4000 || !(FETCH.test(line) || /\.download(?:file|string)\(/i.test(line))) continue;
    const id = PS.test(line) ? 'ps-download-run' : 'shell-download-run';
    const rest = lines.slice(i, i + 60).join('\n');
    const variable = /^(?:\$|export\s{1,3}|local\s{1,3})?(\w{1,40})\s{0,3}=\s{0,3}(?=.{0,200}(?:curl|wget|irm|iwr|invoke-|downloadstring))/i.exec(line)?.[1];
    const file = savedFile(line);
    // "| iex" alone in the next step
    const piped = /^\|\s{0,3}(?:sudo\s{1,3})?(?:iex|invoke-expression|(?:ba|z|da)?sh|python3?)\b/i.test(lines[i + 1] ?? '');
    if (piped || (variable && runsVariable(variable, rest)) || (file && runsFile(file, rest))) out.push({ id, command: line });
  }
  return out;
}
