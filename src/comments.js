import { recall, writeMarker } from './memory.js';

export function warningComment(entries) {
  const hidden = entries.some((e) => e.steps.has('h'));
  const visible = entries.some((e) => !e.steps.has('h'));
  const what = hidden && visible
    ? '> Posts in this thread contain a command or download that looks like malware. Only some of them were hidden automatically.'
    : `> A post in this thread contains a command or download that looks like malware${hidden ? ', so it was hidden automatically' : ''}.`;
  return [
    writeMarker('warning', entries),
    '> [!CAUTION]',
    what,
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

const TRIES = 3;

const isIn = (own, entry) => own.some((c) => c.entries.some((e) => e.post === entry.post && e.print === entry.print && [...entry.steps].every((x) => e.steps.has(x))));

function merge(entries, more) {
  const same = entries.find((e) => e.post === more.post && e.print === more.print);
  // one entry for each post, or editing one again and again would push out the others
  return [...entries.filter((e) => e.post !== more.post), { ...more, steps: new Set([...(same?.steps ?? []), ...more.steps]) }];
}

/**
 * Put one entry into our comment, or post a comment when there is none.
 * Another run can write at the same time, so read right before, and see `confirm`.
 * @param entry `{ post, print, steps }`
 * @param needsEyes the post stays visible, so a comment that a maintainer collapsed will not do
 */
export async function remember(o, r, kind, entry, needsEyes) {
  const { gh, repo, us } = o;
  const { item } = r;
  const render = (entries) => (kind === 'note' ? noteComment(entries, r.signals.filter((s) => s.points), item.version?.head) : warningComment(entries));
  const read = async () => recall(await gh.thread(repo, item, true), us).own.filter((c) => c.kind === kind);
  for (let n = 1; ; n++) {
    try {
      const own = await read();
      if (n > 1 && isIn(own, entry)) return `${kind} posted`; // it got through after all
      const mine = own.find((c) => c.entries.some((e) => e.post === entry.post && e.print === entry.print))
        ?? own.findLast((c) => c.open) ?? (needsEyes ? undefined : own.at(-1));
      if (mine) {
        await gh.updateReply(item, mine.id, render(merge(mine.entries, entry)));
        o.written.push({ r, kind, entry, needsEyes, read });
        return `${kind} updated`;
      }
      const id = await gh.reply(item, item.threadId, render([entry]));
      const open = (await read()).filter((c) => c.open);
      // Somebody else was faster. One comment is enough, so ours goes into theirs.
      if (id && open.some((c) => c.id === id) && open[0].id !== id) {
        await gh.updateReply(item, open[0].id, render(merge(open[0].entries, entry)));
        o.written.push({ r, kind, entry, needsEyes, read });
        await gh.deleteReply(item, id);
      }
      return `${kind} posted`;
    } catch (e) {
      if (!e.temporary || n >= TRIES) throw e;
    }
  }
}

/** Another run may have read the old text before we wrote ours, and written it back. */
export async function confirm(o) {
  for (let n = 1; n < TRIES && o.written.length; n++) {
    await new Promise((done) => { setTimeout(done, 2000); }); // time enough for that run to write
    for (const w of o.written.splice(0)) if (!isIn(await w.read(), w.entry)) await remember(o, w.r, w.kind, w.entry, w.needsEyes);
  }
}
