import { writeMarker } from './memory.js';

/** @param visible a dangerous post is still readable in this thread, for example because hiding failed */
export function warningComment(entries, { hidden, visible }) {
  const what = hidden && visible
    ? ['> Posts in this thread contain a command or download that looks like malware. Only some of them were hidden automatically.']
    : [`> A post in this thread contains a command or download that looks like malware${hidden ? ', so it was hidden automatically' : ''}.`];
  return [
    writeMarker('warning', entries),
    '> [!CAUTION]',
    ...what,
    '> **Please do not run it or open it.**',
    '>',
    '> If you already did, disconnect that computer from the internet, scan it, and change your passwords from a different device.',
    '>',
    '> <sub>rsGuard checks the text, not the person, and it can be wrong. If this was your post, ask a maintainer to look at it. Maintainers can unhide it and remove the label. rsGuard will leave the post alone unless it is edited. It remembers that by this comment.</sub>',
  ].join('\n');
}

export function noteComment(entries, signals, commit) {
  return [
    writeMarker('note', entries),
    '> [!NOTE]',
    `> A maintainer should look at these changes before merging${commit ? ` (read at commit ${commit.slice(0, 7)})` : ''}:`,
    ...signals.map((s) => `> - ${s.text}`),
    '>',
    '> <sub>Honest pull requests do this too, so this is no verdict. Remove the label when you have looked. rsGuard uses this note to remember these files, so leave it here. It speaks up again only when they change.</sub>',
  ].join('\n');
}
