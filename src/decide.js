// Hiding, warning and labelling are three separate decisions. A post that has to stay
// visible can still get the warning, whatever its text says about itself.

// GitHub has no way to hide the opening post of a thread
export const HIDEABLE = new Set(['issue-comment', 'review-comment', 'review', 'discussion-comment']);
const REPORT_ONLY = new Set(['release', 'commit-comment']);
// The workflow for new posts sees these. A sweep only labels what nobody has looked at yet.
const LIVE = new Set(['issue', 'issue-comment', 'discussion', 'discussion-comment']);
// Reasons to stay visible that an attacker can bring about as well: with words in the post,
// or by using up the requests that GitHub allows
const DISPUTED = new Set(['question', 'warning', 'quote', 'own-thread', 'unchecked']);

/**
 * @param r a result of `inspect`
 * @returns {{hide: boolean, warn: boolean, note: boolean, label: 'label'|'reviewLabel'|null}}
 *          `warn` is the public warning, `note` the quiet one below a pull request
 */
export function decide(r, { hideAt, sweep = false }) {
  const { kind, files } = r.item;
  const bad = r.verdict === 'malicious';
  const none = { hide: false, warn: false, note: false, label: null };
  if (REPORT_ONLY.has(kind) || !['malicious', 'suspicious'].includes(r.verdict)) return none;
  const warn = bad || (!files && r.score >= hideAt && DISPUTED.has(r.hold));
  if (sweep && !warn && LIVE.has(kind)) return none;
  return { hide: bad && HIDEABLE.has(kind), warn, note: !!files && !bad, label: bad ? 'label' : 'reviewLabel' };
}
