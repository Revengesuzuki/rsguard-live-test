// Undoes the usual tricks for hiding a command. Works on text only, nothing is run.

const INVISIBLE = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\u3164\uFEFF\uFFA0]/g;
const FOLD_LIMIT = 16_000;

// Cyrillic and Greek letters that look Latin
const LOOKALIKE = new Map(Object.entries({
  а: 'a', в: 'b', с: 'c', ԁ: 'd', е: 'e', һ: 'h', і: 'i', ј: 'j', к: 'k', ӏ: 'l', м: 'm', п: 'n', о: 'o', р: 'p', ԛ: 'q',
  г: 'r', ѕ: 's', т: 't', ц: 'u', ѵ: 'v', ԝ: 'w', х: 'x', у: 'y', А: 'A', В: 'B', С: 'C', Е: 'E', Н: 'H', І: 'I', Ј: 'J',
  К: 'K', М: 'M', О: 'O', Р: 'P', Ѕ: 'S', Т: 'T', Х: 'X', У: 'Y', α: 'a', ε: 'e', ι: 'i', κ: 'k', ν: 'v', ο: 'o', ρ: 'p',
  τ: 't', υ: 'u', χ: 'x', Α: 'A', Β: 'B', Ε: 'E', Η: 'H', Ι: 'I', Κ: 'K', Μ: 'M', Ν: 'N', Ο: 'O', Ρ: 'P', Τ: 'T', Χ: 'X', ɡ: 'g', ı: 'i',
}));
const MIXED_WORD = /[A-Za-z\u0370-\u03FF\u0400-\u052F\u0261\u0131]{2,60}/g;

/** Only touches words that mix alphabets, so normal Russian or Greek stays as it is. */
export function foldLookalikes(text) {
  return text.replace(MIXED_WORD, (w) => {
    if (!/[A-Za-z]/.test(w) || !/[^A-Za-z]/.test(w)) return w;
    const out = [...w].map((c) => LOOKALIKE.get(c) ?? c).join('');
    return /^[A-Za-z]+$/.test(out) ? out : w;
  });
}

/** Length of the longest run of characters that can smuggle text (tags, variation selectors). */
export function hiddenDataLength(text) {
  // the flags of Scotland, Wales and England are built from tags too
  const t = text.replace(/\u{1F3F4}[\u{E0020}-\u{E007F}]{1,8}/gu, '');
  let best = 0;
  for (const m of t.matchAll(/[\u{E0000}-\u{E01EF}]{4,}|[\uFE00-\uFE0E]{4,}/gu)) best = Math.max(best, m[0].length);
  return best;
}

export function decodeTags(text) {
  return [...text].map((c) => {
    const n = c.codePointAt(0);
    return n >= 0xe0020 && n <= 0xe007e ? String.fromCharCode(n - 0xe0000) : '';
  }).join('');
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', dollar: '$', vert: '|', colon: ':', sol: '/', period: '.' };
export function decodeEntities(text) {
  return text.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]{2,6}));/gi, (all, dec, hex, name) => {
    if (name) return ENTITIES[name.toLowerCase()] ?? all;
    const n = dec ? Number(dec) : parseInt(hex, 16);
    return n > 8 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : all;
  });
}

export function clean(text) {
  return text.replace(/\r\n?/g, '\n').normalize('NFKC').replace(INVISIBLE, '').replace(/[\u{E0000}-\u{E01EF}]/gu, '');
}

const TAG = /<\/?[a-z][a-z0-9]{0,15}(?:\s(?:[^<>"']|"[^"<]{0,300}"|'[^'<]{0,300}'){0,500})?\/?>/gi;
const LINE_TAG = /^<\/?(?:blockquote|br|center|details|div|h|hr|li|ol|p|pre|summary|table|tr|ul)\b/i;

/** What the page shows once its HTML tags are gone. Code blocks and `code` show tags as they are. */
export function withoutTags(text) {
  if (!/<\/?[a-z]/i.test(text)) return text;
  return text.split(/((?:^|\n)[ \t>]{0,12}(`{3,}|~{3,})[^\n]{0,200}\n[\s\S]*?(?:\n[ \t>]{0,12}\2|$)|(?<!`)`[^`\n]{1,2000}`(?!`))/)
    .map((part, i) => (i % 3 === 0 ? part
      // a <pre> is a code block, so keep its lines together
      .replace(/<pre(?:\s[^<>]{0,500})?>([\s\S]{0,20000}?)<\/pre>/gi, (_, code) => `\n~~~\n${code}\n~~~\n`)
      .replace(TAG, (tag) => (LINE_TAG.test(tag) ? '\n' : '')) : i % 3 === 1 ? part : '')).join('');
}

function atob8(s) {
  if (s.length % 4 === 1) return '';
  try { return atob(s); } catch { return ''; }
}

/** PowerShell uses UTF-16 for -EncodedCommand, everyone else UTF-8. */
export function decodeBlobs(text, limit = 6) {
  const out = [];
  for (const m of text.matchAll(/[A-Za-z0-9+/]{16,}={0,2}/g)) {
    if (out.length >= limit) break;
    const bin = atob8(m[0].slice(0, 20_000));
    if (bin.length < 8) continue;
    const wide = [...bin.slice(0, 40)].filter((c, i) => i % 2 && c === '\0').length >= Math.min(20, bin.length >> 1) * 0.7;
    const s = wide ? bin.replace(/\0/g, '') : bin;
    const readable = s.slice(0, 400).replace(/[^\x20-\x7e\n\r\t]/g, '').length / Math.min(400, s.length);
    if (readable > 0.95) out.push(s);
  }
  return out;
}

const STR = `'([^'\\n]{0,400})'|"([^"\\n$]{0,400})"`;
const joinList = (list, sep) => [...list.matchAll(new RegExp(STR, 'g'))].map((m) => m[1] ?? m[2]).join(sep);

/** 'a'+'b', -join, -f, .Replace(), [char]105, i`ex, p^owershell, $x='..' */
export function unfold(input) {
  let t = input.slice(0, FOLD_LIMIT);
  const rest = input.slice(FOLD_LIMIT);
  for (let i = 0; i < 6; i++) {
    const before = t;
    t = t
      .replace(/([A-Za-z])[`^](?=[A-Za-z])/g, '$1')
      .replace(/(\w)(?:''|"")(?=\w)/g, '$1')
      .replace(/\[char\]\s{0,3}(?:\(\s{0,3})?(0x[\da-f]{1,4}|\d{1,5})(?:\s{0,3}\))?/gi, (all, n) => {
        const c = Number(n);
        return c >= 32 && c < 127 && c !== 39 ? `'${String.fromCharCode(c)}'` : all;
      })
      .replace(/(["'])\s{0,5}\+\s{0,5}(["'])/g, (all, a, b) => (a === b ? '' : all))
      .replace(/\(\s{0,3}((?:'[^'\n]{0,400}'|"[^"\n$]{0,400}")(?:\s{0,3},\s{0,3}(?:'[^'\n]{0,400}'|"[^"\n$]{0,400}")){1,60})\s{0,3}\)\s{0,3}-join\s{0,3}(?:'([^'\n]{0,5})'|"([^"\n]{0,5})")/gi, (_, l, a, b) => `'${joinList(l, a ?? b ?? '')}'`)
      .replace(/-join\s{0,3}\(?\s{0,3}((?:'[^'\n]{0,400}'|"[^"\n$]{0,400}")(?:\s{0,3},\s{0,3}(?:'[^'\n]{0,400}'|"[^"\n$]{0,400}")){1,60})\s{0,3}\)?/gi, (_, l) => `'${joinList(l, '')}'`)
      .replace(/(?:'((?:[^'\n{}]|\{\d\}){1,400})'|"((?:[^"\n${}]|\{\d\}){1,400})")\s{0,3}-f\s{0,3}((?:'[^'\n]{0,400}'|"[^"\n$]{0,400}")(?:\s{0,3},\s{0,3}(?:'[^'\n]{0,400}'|"[^"\n$]{0,400}")){0,9})/gi, (_, a, b, l) => {
        const parts = [...l.matchAll(new RegExp(STR, 'g'))].map((m) => m[1] ?? m[2]);
        return `'${(a ?? b).replace(/\{(\d)\}/g, (x, n) => parts[n] ?? x)}'`;
      })
      .replace(/'([^'\n]{1,400})'\s{0,3}(?:\.replace\(\s{0,3}|-c?replace\s{0,3})'([^'\n]{1,20})'\s{0,3},\s{0,3}'([^'\n]{0,20})'\)?/gi, (_, s, a, b) => `'${s.split(a).join(b)}'`)
      .replace(/\(\s{0,3}('[^'\n]{0,400}'|"[^"\n$]{0,400}")\s{0,3}\)/g, ' $1 ');
    const vars = new Map();
    for (const m of t.matchAll(/\$(?:env:)?(\w{1,40})\s{0,3}=\s{0,3}(?:'([^'\n]{1,400})'|"([^"\n$]{1,400})")/g)) {
      if (vars.size < 40) vars.set(m[1].toLowerCase(), m[2] ?? m[3]);
    }
    if (vars.size) {
      t = t.replace(/(\.?)\$(?:\{(\w{1,40})\}|(\w{1,40}))(?!\w|\s{0,3}=[^=])/g, (all, dot, a, b) => {
        const v = vars.get((a ?? b).toLowerCase());
        return v === undefined ? all : dot ? `.${v}` : `'${v}'`;
      });
    }
    if (t.length > FOLD_LIMIT * 2) { t = t.slice(0, FOLD_LIMIT * 2); break; }
    if (t === before) break;
  }
  return t + rest;
}
