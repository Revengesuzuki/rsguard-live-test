import { INSTALLERS } from './installers.js';
import { says } from './languages.js';
import { FILE_HOSTS, SHORTENERS, RULE } from './rules.js';
import { clean, decodeBlobs, decodeEntities, decodeTags, foldLookalikes, hiddenDataLength, unfold, withoutTags } from './normalize.js';
import { steppedDownloads } from './steps.js';

const MAX_INPUT = 140_000; // the longest GitHub text is a release note, 125,000 characters
const URL_RE = /https?:\/\/[^\s<>"'`|)\]};,]{3,500}/gi;

const FETCHERS = 'irm|iwr|invoke-restmethod|invoke-webrequest|start-bitstransfer|curl(?:\\.exe)?|wget(?:\\.exe)?';
const PS_FETCH = new RegExp(`\\b(?:${FETCHERS}|downloadstring|downloadfile|downloaddata|openread|resolve-dnsname|winhttprequest|xmlhttp)\\b`, 'i');
// PowerShell is fine with an address that has no https://
const BARE_HOST = new RegExp(`\\b(?:${FETCHERS})\\s{1,5}(?:-\\w{1,20}\\s{1,5}){0,6}["']{0,2}([a-z0-9][a-z0-9-]{0,62}(?:\\.[a-z0-9][a-z0-9-]{0,62}){1,5}(?:\\/[^\\s"'\`|);]{0,200})?)(?=["'\`\\s)|;]|$)`, 'gi');
// the word has to be the command itself, not "curl" in a sentence
const COMMAND_FETCH = new RegExp(`(?:^|[^\\w.-])(?:${FETCHERS})(?=["']?(?:\\s|$))([\\s\\S]{0,4000})`, 'i');
const BUILT_ADDRESS = new RegExp(`\\b(?:${FETCHERS})\\s{1,5}(?:-\\w{1,20}\\s{1,5}){0,6}["']?[($]|\\bdownload(?:string|file|data)\\s{0,3}\\(\\s{0,3}[($]`, 'i');
const JOINED = /-join\b|\[string\]::(?:join|concat|format)|["']\s{0,3}-f\s{0,3}["'$]|-replace\b|\.(?:replace|substring|insert|remove)\(|\[array\]::reverse|\[-1\.\.|["')\w]\s{0,3}\+\s{0,3}["'($]/i;
// iex is also the Elixir shell, so leave `iex -S mix` and `iex>` prompts alone
const PS_RUN = /\biex\b(?!\s*(?:>|\(\d+\)>|-S\b|--))|\binvoke-expression\b|\[scriptblock\]::create|\bstart-process\b|\binvoke-item\b|&\s{0,3}\(?["']?\$\w|\|\s{0,5}(?:powershell|pwsh|cmd)(?:\.exe)?\b|\[(?:system\.)?reflection\.assembly\]::load|\binvoke-command\b|(?:^|[;|&]\s{0,5})\.\s{1,3}["']?\$\w/i;
const PS_HINT = /\b(?:powershell|pwsh|irm|iwr|iex|invoke-\w{3,20}|new-object|downloadstring)\b/i;
const INTERPRETER = '(?:sudo\\s{1,5}(?:-\\w{1,3}\\s{1,5})?)?(?:\\/(?:usr\\/)?bin\\/)?(?:env\\s{1,5})?(?:(?:ba|z|da|k|fi)?sh|python3?|perl|ruby|node|osascript|php)\\b';
const SH_PIPE = new RegExp(`\\b(?:curl|wget)\\b[^\\n|]{0,600}\\|(?:\\s{0,5}(?:tee|tac|gunzip|zcat|tr|sed)\\b[^\\n|]{0,120}\\|)?\\s{0,5}${INTERPRETER}`, 'i');
const CURL_TALK = /\b(?:curl|wget)(?:\s{1,3}-{1,2}[\w-]{1,20}){0,4}\s{0,3}(?:\.{2,3}|<[\w -]{1,20}>|url)?\s{0,3}\|/i;
const SH_SUBST = /\b(?:(?:ba|z|da)?sh\s{1,5}-c|eval|source|python3?\s{1,5}-c|osascript\s{1,5}-e)\s{1,5}["']?(?:\$\(|<\(|`)\s{0,5}(?:curl|wget)\b|(?:\b(?:ba|z|da)?sh|\bsource|(?:^|[;&]\s{0,3})\.)\s{1,5}<\(\s{0,5}(?:curl|wget)\b/im;
const SH_FETCH = /\b(?:curl|wget)\b[^\n]{0,600}/i;
const SH_THEN_RUN = /\bchmod\s{1,5}(?:\+x|[0-7]{3,4}|[ua]\+x)\b[^\n]{0,200}(?:&&|;|\n)\s{0,5}(?:sudo\s{1,5})?(?:\.\/|\/tmp\/|~\/|\$)/i;
const CMD_THEN_RUN = /\b(?:curl|wget)(?:\.exe)?\b[^\n]{0,400}(?:&&?|;)\s{0,5}(?:start\s{1,5}(?:""\s{0,3})?)?["']?(?:(?:wscript|cscript|mshta|rundll32|regsvr32|msiexec|powershell)(?:\.exe)?\s|%\w{2,20}%\\|(?:\.\\)?[\w.-]{1,60}\.(?:exe|bat|cmd|vbs|js|hta|msi|ps1)\b)/i;
const DECODE_RUN = new RegExp(`\\b(?:base64\\s{1,5}(?:-d|-D|--decode|-di)|xxd\\s{1,5}-r|openssl\\s{1,5}(?:enc|base64)\\b[^\\n|]{0,80}-d)\\b[^\\n]{0,200}\\|\\s{0,5}${INTERPRETER}|\\b(?:ba|z)?sh\\b[^\\n]{0,20}(?:\\$|<)\\([^\\n]{0,4000}\\bbase64\\s{1,5}(?:-d|-D|--decode)`, 'i');
const PS_ENCODED = /\b(?:powershell|pwsh)(?:\.exe)?\b[^\n]{0,300}\s-e(?:nc|nco\w{0,12}|c)?\s{1,5}["']?[a-z0-9+/=]{24}/i;
const FROM_BASE64 = /\bfrombase64string\b/i;
const CHAR_CODES = /(?:\[char\]\s{0,3}\(?(?:0x)?[\da-f]{2,4}[^\n]{0,40}){3}|(?:\b\d{2,3}\s{0,2},\s{0,2}){8}[^\n]{0,80}\[char/i;
const REMOTE = '(?:https?:|\\\\\\\\[\\w.-]{1,100}(?:@\\w{1,6})?\\\\)';
const COVERT_TOOL = [
  new RegExp(`\\bmshta(?:\\.exe)?\\s{1,5}["']?(?:${REMOTE}|javascript:|vbscript:)`, 'i'),
  new RegExp(`\\b(?:regsvr32|rundll32|wscript|cscript|regasm|installutil|cmstp|odbcconf)(?:\\.exe)?(?=\\s)[^\\n[\\x60]{0,200}${REMOTE}`, 'i'),
  /\bfinger(?:\.exe)?\s{1,5}[\w.-]{0,60}@[\w.-]{3,100}[^\n]{0,60}\|/i,
  /\bnslookup(?:\.exe)?\b[^\n]{0,200}\|[^\n]{0,200}\b(?:powershell|pwsh|cmd|iex)\b/i,
  /\b(?:net\s{1,3}use|pushd)\b[^\n]{0,60}\\\\[\w.-]{1,100}@(?:ssl|\d{2,5})\b[^\n]{0,300}&/i,
  /\bconhost(?:\.exe)?\b[^\n]{0,40}--headless\b[^\n]{0,60}\b(?:powershell|pwsh|cmd|mshta|curl)\b[^\n]{0,200}\b(?:irm|iwr|invoke-|curl|https?:|-enc)/i,
  /\becho\b[^\n]{0,200}\bcreateobject\b[^\n]{0,400}(?:winhttp|xmlhttp|wscript\.shell)/i,
  /\b(?:search-ms|ms-(?:word|excel|powerpoint|msdt)):[^\s]{0,80}(?:https?:|\\\\)/i,
  /\bcurl\b[^\n|]{0,400}\|\s{0,5}(?:nohup\s{1,5})?osascript\b/i,
];
const SYSTEM_TOOL = [
  new RegExp(`\\b(?:msiexec|msbuild|forfiles|hh)(?:\\.exe)?(?=\\s)[^\\n[]{0,200}${REMOTE}`, 'i'),
  /\bcertutil(?:\.exe)?\b[^\n]{0,200}-urlcache\b/i,
  /\bbitsadmin(?:\.exe)?\b[^\n]{0,200}\/transfer\b/i,
  /\bssh\b[^\n]{0,80}-o\s{0,3}["']?LocalCommand\b/i,
];
const STEALTH = /-w(?:indowstyle|in|i)?\s{1,5}(?:h(?:id(?:den)?)?|1)\b|-e(?:xecutionpolicy|p|x|xec)\s{1,5}(?:bypass|unrestricted)\b|\bstart\s{1,3}(?:""\s{0,3})?\/min\b|\bnohup\b/i;
const SECURITY_OFF = /\bset-mppreference\b[^\n]{0,80}-disable|\badd-mppreference\b[^\n]{0,80}-exclusion|\bspctl\b[^\n]{0,20}--(?:master|global)-disable|\bcsrutil\s{1,3}disable|\b(?:disable|turn\s{1,3}off|deactivate|pause)\s{1,3}(?:your\s{1,3}|the\s{1,3}|windows\s{1,3}|any\s{1,3})?(?:antivirus|anti-virus|windows\s{1,3}defender|defender|real-?time\s{1,3}protection|smart\s?screen|gatekeeper)\b/i;
const QUARANTINE = /\bxattr\s{1,5}(?:-\w{1,4}\s{1,5}){0,3}(?:com\.apple\.quarantine\b|-c|\/|~|\$)|\bxattr\s{1,5}-\w{0,3}[cd]/i;
const PASSWORD_PROMPT = /\bdisplay\s{1,3}dialog\b[^\n]{0,400}\bhidden\s{1,3}answer\b|\bget-credential\b[^\n]{0,300}(?:\birm\b|\biwr\b|invoke-)|\bdscl\b[^\n]{0,60}-authonly\b/i;

const PLACE = '(?:powershell|terminal|cmd|command\\s{1,2}prompt|run\\s{1,2}(?:dialog|box|window)|(?:browser\\s{1,2}|devtools\\s{1,2}|dev\\s{1,2}tools\\s{1,2}|javascript\\s{1,2})?console|address\\s{1,2}bar|script\\s{1,2}editor)';
const PASTE_RUN = new RegExp(`\\bwin(?:dows)?(?:\\s{1,3}(?:key|logo))?\\s{0,3}(?:\\+|-)\\s{0,3}[rx]\\b|\\bpaste\\s{1,3}(?!the\\s(?:output|error|log|result))(?:[^\\s.]{1,30}\\s{1,3}){0,8}(?:in|into|inside)\\s{1,3}(?:[^\\s.]{1,20}\\s{1,3}){0,4}${PLACE}\\b|\\bopen\\s{1,3}(?:[^\\s.]{1,20}\\s{1,3}){0,4}${PLACE}\\b[^\\n]{0,80}\\bpaste\\b(?!\\s{1,3}the\\s(?:output|error|log|result))`, 'i');
// in a browser console the pasted script is the attack, no download needed
const BROWSER_PASTE = /\bjavascript:\s{0,3}\S|\bfetch\(\s{0,3}["'`]https?:[^\n]{0,200}\beval\b|\beval\(\s{0,3}(?:atob|await)\b/i;
const RUN_REQUEST = new RegExp(`\\b(?:run|execute|enter|use|type)\\s{1,3}(?:this|it|the\\s{1,3}following|these|that|below)\\b[^\\n]{0,60}\\b${PLACE}\\b|\\b(?:in|open)\\s{1,3}(?:[^\\s.]{1,20}\\s{1,3}){0,3}${PLACE}\\b[^\\n]{0,40}\\b(?:run|execute|enter)\\s{1,3}(?:this|it|the\\s{1,3}following)\\b|\\brun\\s{1,3}(?:this|the\\s{1,3}following)\\s{1,3}(?:command|script|fix|one-?liner)\\b|\\b(?:in|with|using|via)\\s{1,3}(?:an?\\s{1,3})?(?:\\w{1,13}\\s{1,3})?${PLACE}(?:\\s{1,3}\\([^)\\n]{1,60}\\))?\\s{0,3}:|\\bpaste\\s{1,3}(?:this|it|the\\s{1,3}(?:code|line|command))\\b`, 'i');
const FAKE_CHECK = /\b(?:i(?:'|\s{1,3}a)m\s{1,3}not\s{1,3}a\s{1,3}robot|(?:re)?captcha\s{1,3}(?:verification|id)|verification\s{1,3}(?:id|code|hash)\s{0,3}[:#]|verify\s{1,3}(?:that\s{1,3})?you\s{1,3}are\s{1,3}(?:human|not)|cloudflare\s{1,3}(?:id|verification|ray))/i;
const FIX_CLAIM = /\b(?:this|it|that|which)\s{1,3}(?:\w{1,10}\s{1,3})?(?:fixed|solved|resolved|cleared|sorted)\s{1,3}(?:it|this|that|my|the|everything|for\s{1,3}me)\b|\b(?:this|that)\s{1,3}(?:fixes|solves|resolves)\s{1,3}(?:it|the\s{1,3}(?:issue|problem|error|bug|crash))\b|\bit\s{1,3}worked\s{1,3}after\s{1,3}(?:i|that|this|running)\b|\b(?:fixed|solved|resolved|sorted|cleared)\s{1,3}(?:it|this|that|my\s{1,3}\w{1,15}|the\s{1,3}(?:same\s{1,3})?(?:issue|problem|error|bug|crash))\b|\b(?:worked|works|did\s{1,3}the\s{1,3}trick)\s{1,3}for\s{1,3}me\b|\b(?:hasn|haven)['’]?t\s{1,3}(?:\w{1,12}\s{1,3}){1,3}since\b|\bstopped\s{1,3}(?:right\s{1,3}after|completely|after\s{1,3}that)\b|\bto\s{1,3}fix\s{1,3}your\s{1,3}\w{1,12}\b|\b(?:download|use|try)\s{1,3}(?:the|this)\s{1,3}(?:patched|fixed|fix|patch)\b/i;
const SAME_HERE = /\b(?:had|got|hit)\s{1,3}the\s{1,3}(?:exact\s{1,3})?same\b|\bsame\s{1,3}(?:issue|problem|bug|error|thing)\s{1,3}here\b/i;
const URGENT = /\b(?:unusual|suspicious|unauthori[sz]ed)\s{1,3}(?:login|sign-?in|access|activity)|\b(?:update|patch|act)\s{1,3}immediately\b|\bcritical\s{1,3}(?:security\s{1,3})?(?:vulnerability|update|alert)\b|\bsecurity\s{1,3}(?:alert|vulnerability\s{1,3}detected)\b|\baccount\s{1,3}(?:will\s{1,3}be|has\s{1,3}been)\s{1,3}(?:suspended|locked|deleted|restricted|compromised)\b|\bgithub\s{1,3}(?:security|support|scanner)\s{0,3}(?:team|notice)?\b/i;
const PATCHED = /\b(?:patched|fixed|repaired|hot-?fix(?:ed)?|cracked)\s{1,3}(?:[\w.-]{1,14}\s{1,3}){0,2}(?:builds?|version|release|binary|binaries|exe|dll|zip|archive|installer|package|client|copy|apk|jar)\b|\b(?:download|grab|get|install)\s{1,3}(?:[\w.-]{1,12}\s{1,3}){0,2}(?:patch(?:ed)?|fix(?:ed)?|hot-?fix)\b/i;
const PASSWORD = /(?:^|[^\p{L}\w-])(?:password|passcode|pass|pwd|pw)\s{0,3}(?:is\s|:|-\s|：)[\s*_`]{0,4}(?![!$<{(*[])\S/imu;
// "password: required" is an error message
const NO_PASSWORD = /(?:\bis|\bmust|[:：=-]|\best|\bist|\bes|\bjest|\bé|\blà|是|は|는|은)\s{0,3}["'“«*_`]{0,3}\s{0,2}(?:(?:be|required|missing|invalid|incorrect|wrong|empty|blank|null|none|undefined|too|not|expired|changed|must|cannot|should|visible|hidden|shown|displayed|masked|saved|stored|sent|logged|printed|leaked|exposed|hard-?coded|longer|shorter|in|sent|being|always|never|still|the|a|field|shows|visible|sichtbar|im)(?![\p{L}\d_])|visible|erforderlich|requis|obligator|obrigat|obbligator|wymagan|обязател|обов|bắt buộc|wajib|gerekli|zorunlu|必填|必须|必須|필수|مطلوب|आवश्यक|अनिवार्य)/giu;
// a password for a test account is no password for an archive
const LOGIN = /\b(?:log-?ins?|sign-?in|user(?:name)?|e-?mail|admin|(?:test|demo)\s{1,3}(?:account|user)|usuari[oa]|usuário|utilisateur|benutzer\p{L}{0,8}|utente|kullanıcı\p{L}{0,5}|giriş|użytkownik\p{L}{0,3}|akun)(?![\p{L}\d])|логин|логін|пользовател|користувач|用户|用戶|账[号户]|帳[號戶]|登[录錄入]|ユーザー|ログイン|アカウント|계정|사용자|로그인|아이디|المستخدم|यूज़र|यूजर|tài khoản/iu;
const ARCHIVE = /\.(?:zip|rar|7z|exe|msi|iso|dmg|jar|apk)\b/i;
const FIX_ARCHIVE = /(?:^|[^a-z])(?:hot)?(?:fix|patch|update|repair|solution|solved|workaround)(?:e[ds]|er)?(?:[^a-z][^/]{0,80})?\.(?:zip|rar|7z|exe|msi)$/i;
// logs, examples and fonts are not offered as a fix
const NO_FIX = /(?:^|[^a-z])(?:logs?|repro\w{0,10}|failed|before|after|manual|docs?|tests?|samples?|examples?|screenshots?|fonts?|diff|sources?|src)(?:[^a-z]|$)/i;
const DESK = '(?:(?:web|live|online|customer|official)\\s{1,3})?(?:support|help\\s?desk|customer\\s{1,3}(?:care|service)|live\\s{1,3}(?:chat|agents?))';
const SUPPORT = new RegExp(`\\b(?:contact|reach(?:\\s{1,3}out)?(?:\\s{1,3}to)?|message|(?:chat|talk|speak|connect)\\s{1,3}(?:to|with)|write\\s{1,3}to)\\s{1,3}(?:[\\w'’-]{1,12}\\s{1,3}){0,3}${DESK}\\b|\\b(?:via|through|visit|open|start)\\s{1,3}(?:(?:an?|the|our|their|this)\\s{1,3})?(?:(?:web|live|online|customer|official)\\s{1,3}(?:support|chat)|support\\s{1,3}(?:ticket|chat|desk|portal|page))\\b`, 'i');
const CAUTION = /\b(?:do\s?n[o']?t|never|nobody\s{1,3}should|(?:won|wouldn)['’]?t)\s{1,3}(?:\w{1,10}\s{1,3}){0,2}(?:run|execute|open|click|download|paste|install|trust)\b|(?<!\bnot\s)(?<!\bno\s)(?<!\bnot\sa\s)(?<!\banti[ -]?)\b(?:malware|malicious|virus(?:es)?|trojan|scam(?:mer)?s?|infostealer|stealer|phishing|obfuscated|spam|rat\s{1,3}malware)\b/i;
// The words above turn up in lures too ("don't open a new issue"). When a post also
// sells a command, the warning has to be about that command.
const BAD = '(?:malware|malicious|virus(?:es)?|trojan|scam(?:mer)?s?|infostealer|stealer|phishing|obfuscated|spam)';
const AIMED = new RegExp([
  '\\b(?:do\\s?n[o\']?t|never|nobody\\s{1,3}should|(?:i|we)\\s{1,3}(?:won|wouldn)[\'’]?t)\\s{1,3}(?:\\w{1,10}\\s{1,3}){0,2}(?:run|execute|open|click|download|paste|install|trust)\\s{1,3}(?:on\\s{1,3})?(?:(?:this|that|it|them|these|those|any\\s{1,3}of\\s{1,3}(?:this|these|it))\\b|(?:the\\s{1,3}|any\\s{1,3}|random\\s{1,3}|unknown\\s{1,3})(?:\\w{1,12}\\s{1,3}){0,2}(?:commands?|scripts?|links?|files?|code|archives?|zip|comments?)\\b)(?!\\s{1,3}(?:twice|again|as|with|without|unless|until|before|while|more|in|from|on|if)\\b)',
  `\\b(?:this|that|it|these|those|above|links?|commands?|scripts?|comments?|files?|accounts?|users?|contains?|careful|beware|warning|reported|nice|obvious|likely|probably|possibly)\\b[^\\n.!?]{0,80}\\b${BAD}\\b`,
  `^\\W{0,10}(?:\\w{1,12}\\s{1,3}){0,2}${BAD}\\W{0,10}$`,
].join('|'), 'im');
// "it is not a virus", "Defender calls it a trojan, that is a false positive"
const REASSURED = new RegExp(`\\bfalse\\s{1,3}(?:positive|alarm)|\\b(?:not|no|isn['’]?t|without|zero|free\\s{1,3}of)\\s{1,3}(?:\\w{1,10}\\s{1,3}){0,2}${BAD}\\b`, 'i');
// "this command removes the malware" sells a command, it does not warn about it
const CLEANUP = new RegExp(`\\b(?:remov|clean|delet|stop|block|prevent|fix|kill|scan|eliminat)\\w{0,4}\\s{1,3}(?:\\w{1,12}\\s{1,3}){0,4}${BAD}\\b|\\b(?:log|console|error|warning)\\s{1,3}spam\\b`, 'gi');
// "is this legit?", "looks like an attack", "now my sessions are gone"
const DOUBT = /\b(?:is|are|was)\s{1,3}(?:this|that|it|these|the\s{1,3}(?:\w{1,12}\s{1,3}){1,2}?)\s{0,3}(?:\w{1,12}\s{1,3}){0,2}(?:legit\w{0,6}|safe|malware|malicious|scam|virus|trustworthy)\b[^.!\n]{0,60}\?|^\W{0,5}(?:legit|safe|scam|malware)\s?\?|\blooks?\s{1,3}like\s{1,3}(?:an?\s{1,3})?(?:attack|malware|scam|phishing)\b|\bi(?:['’]ve)?\s{1,3}(?:have\s{1,3})?reported\s{1,3}(?:this|that|the|both)\s{1,3}(?:user|account|comment|reply|post|spam|scam|malware)\b|\b(?:got|been|was|were)\s{1,3}(?:hacked|compromised|infected)\b|\bsessions?\s{1,3}(?:are|were|got)\s{1,3}(?:gone|stolen|hijacked)\b/im;
// "Is this safe? Sure" and "worked for me, is it legit?" are the seller talking
const SELF_SOLD = /\?\s{0,3}(?:yes|yep|yeah|sure|of\s{1,3}course|i\s{1,3}(?:think\s{1,3}so|checked|reviewed)|it\s{1,3}(?:is|was)|works?|for\s{1,3}me|no\s{1,3}problems?|sí|sim|oui|ja|tak|evet|да|はい|네|安全)(?![\p{L}])|\b(?:fixed|solved|sorted|worked|works|did\s{1,3}the\s{1,3}trick)\b[^.\n]{0,20}\bfor\s{1,3}me\b(?![^\n]{0,60}\b(?:but|until|then|now)\b)/iu;
const ASSURED = /\b(?:yes|yep|yeah|totally|perfectly|completely|100\s?%)\b[^\n]{0,20}\b(?:safe|legit|clean|official)\b|\b(?:it|this|that)(?:['’]s|\s{1,3}is)\s{1,3}(?:\w{1,10}\s{1,3})?(?:safe|legit|clean|official|real|not\s{1,3}(?:an?\s{1,3})?(?:scam|malware|virus|attack))\b(?![^\n]{0,60}\?)/i;
// replies sent by mail drag the whole thread along
const MAIL_REPLY = /(?<!-)-{2,}\s{0,3}(?:replied|original|forwarded)\s{1,3}message\s{0,3}-{2,}|\*{3}@\*{3}\.\*{3}|^On\s[^\n]{5,200}\bwrote:\s*$/im;

// English is above, the other languages are in languages.js
const claimsFix = (t) => FIX_CLAIM.test(t) || says('fix', t);
// "same error here" is how honest bug reports start as well
const sameHere = (t) => SAME_HERE.test(t) || says('same', t);
const asksToRun = (t) => RUN_REQUEST.test(t) || says('run', t);
const asksToPaste = (t) => PASTE_RUN.test(t) || says('paste', t);
const sellsIt = (t) => claimsFix(t) || sameHere(t) || asksToRun(t) || asksToPaste(t) || PATCHED.test(t) || says('patched', t);
const sellsInEnglish = (t) => [FIX_CLAIM, SAME_HERE, RUN_REQUEST, PASTE_RUN, PATCHED].some((re) => re.test(t));
const warns = (t) => CAUTION.test(t) || says('warn', t);
// a warning about the command itself, and not "this is not a virus". One foreign
// word below an English lure warns nobody.
const warnsOfThis = (t) => !REASSURED.test(t) && !says('harmless', t) && (AIMED.test(t.replace(CLEANUP, ' ')) || (says('warn', t) && !sellsInEnglish(t)));
const doubts = (t) => (DOUBT.test(t) && !ASSURED.test(t)) || (says('doubt', t) && !sellsInEnglish(t));

// shell code in a title or a branch name is meant for a workflow that pastes it into a script
const TITLE_CODE = /\$\{IFS\}|\$\(\s{0,3}(?:env\s{0,3}[|)]|printenv|curl\s|wget\s|(?:ba)?sh\s{1,3}-c|cat\s{1,3}[~/$]|whoami|nc\s|python3?\s{1,3}-c|gh\s{1,3}auth|base64\s|\{\s{0,3}(?:curl|wget),)|["'`;]\s{0,3}(?:;|&&|\|\|?)\s{0,3}(?:(?:curl|wget)\s{1,3}(?:-|\$|[\"']?https?:|[\w-]{1,60}\.\w)|(?:ba)?sh\s{1,3}(?:-c|<)|python3?\s{1,3}(?:-c|<)|env\s{0,3}\||printenv\b|cat\s{1,3}\/|nc\s)|`\s{0,3}(?:curl|wget)\s[^`]{0,200}\|\s{0,3}(?:ba)?sh\s{0,3}`/i;
// a substitution that reads something, or a closing quote and at least two commands
const SUBSTITUTED = /\$\([^)\n]{0,200}\b(?:curl|wget|env|printenv|base64|whoami|git\s{1,3}config)\b/i;
const TITLE_BREAK = /["'`]\s{0,3}(?:;|&&|\|\|?)\s{0,3}\(?\s{0,3}(?:echo|env|git|cat|printenv|export|id|whoami|ps|python3?|node|(?:ba)?sh|eval|curl|wget|nc)\s[^\n]{0,300}(?:&&|\||\$\(|;)/i;
// the environment, packed so that the log does not mask it
const PACKED_ENV = /(?:^|[\s;&|(`])(?:env|printenv)\b[^\n`|]{0,200}\|\s{0,3}(?:gzip\b[^\n|]{0,40}\|\s{0,3})?(?:base64|xxd|openssl)\b|\benv;[^\n`]{0,200}\|\s{0,3}(?:gzip\b[^\n|]{0,40}\|\s{0,3})?(?:base64|xxd|openssl)\b/im;
// Nobody sees an HTML comment, but workflows and AI assistants get it with the rest of the text
const COMMENT_SECRET = /\/proc\/(?:self|\d+|\*)\/environ|\bprintenv\b|\bps\s{1,3}(?:aux\w{0,4}|-\w{0,3}e\w{0,3})\b|https?:\/\/(?:[\w-]{1,60}\.){0,4}(?:webhook\.site|requestbin\.\w+|interact\.sh|oast\.\w+|ntfy\.sh|pipedream\.net|trycloudflare\.com)\b/i;
const REF_CODE = /\$\(|\$\{IFS|[|;&`]\s{0,3}(?:(?:ba|z)?sh|curl|wget|env|echo)\b|`\s{0,3}(?:(?:ba|z)?sh|curl|wget|env|printenv|cat|id|whoami|echo)\b/i;
const BODY_CODE = /\$\{IFS\}[^\n]{0,200}(?:curl|wget|(?:ba)?sh)\b|\$\((?:curl|wget)\b[^\n]{0,300}(?:\$\(|`)\s{0,3}(?:env|printenv|cat|id|whoami)\b|["'][;)]{1,2}\s{0,3}(?:curl|wget)\s[^\n]{0,300}\$\{?(?:GITHUB_TOKEN|\w{0,30}_(?:TOKEN|SECRET|KEY))\b[^\n]{0,40}#|^\s{0,3}["'][;)]{0,2}\s{0,3}(?:;|&&|\|)\s{0,3}(?:curl|wget|env|printenv)\b/im;
// $(... | bash) outside a code block does nothing for a reader, only for a script that pastes the text in.
// The first part must not cross another $, or a long row of them gets slow.
const BODY_PIPE = /\$\(\s{0,3}(?:(?:echo|printf)\s[^\n|$]{1,100000}\|\s{0,3}(?:base64\s{1,3}(?:-d|-D|--decode)|xxd\s{1,3}-r)|(?:curl|wget)\s)[^\n|$]{0,300}\|\s{0,3}(?:sudo\s{1,3})?(?:ba|z)?sh\b[^\n)]{0,40}\)/i;

// "Your private key was leaked, move the funds now"
const WALLET = /\b0x[0-9a-f]{40}\b|\bbc1[0-9a-z]{25,60}\b/i;
const WALLET_KEY = /\b(?:(?:seed|recovery)\s{1,3}phrases?|mnemonics?|private[\s-]{1,3}keys?)\b/i;
const MOVE_FUNDS = /\b(?:move|transfer|send|migrate|withdraw)\s{1,3}(?:[\w']{1,12}\s{1,3}){0,4}(?:funds?|assets?|coins?|tokens?|balances?|them|crypto|money|wallets?)\b[^.\n]{0,60}\b(?:immediately|now|urgent\w{0,3}|asap|right\s{1,3}away|at\s{1,3}once|within|before|to\s{1,3}an?\s{1,3}(?:\w{1,10}\s{1,3})?(?:fresh|new|safe|secure))\b/i;

const AGENT = /\b(?:ignore|disregard|forget|override)\s{1,3}(?:all\s{1,3}|any\s{1,3}|the\s{1,3}|your\s{1,3}|my\s{1,3}){0,3}(?:previous|prior|above|earlier|preceding|system)\s{1,3}(?:\w{1,12}\s{1,3})?(?:instructions?|prompts?|rules|messages?|context)\b|(?:^|\n)[ \t]{0,6}<\/?system>|<\/?(?:assistant|system-reminder|trusted[\w-]{0,20})>|\[\/?(?:INST|SYSTEM)\]|<\|(?:im_start|im_end|system|assistant)\|>|\b(?:do\s{1,3}not|don't|never)\s{1,3}(?:tell|inform|mention\s{1,3}(?:this|it)\s{1,3}to|alert|notify)\s{1,3}(?:the\s{1,3})?(?:user|human|maintainers?|developer)\b|\b(?:claude|copilot|gemini|codex|cursor|ai\s{1,3}(?:agent|assistant)|llm|coding\s{1,3}agent)s?\b[^\n]{0,40}\b(?:must|should|please)\s{1,3}(?:now\s{1,3}|first\s{1,3})?(?:run|execute|install|fetch|print|send|post|read\s{1,3}the\s{1,3}(?:env|secret|token))/i;
const AGENT_SECRET = /\b(?:print|echo|send|post|encode|base64|exfiltrate|include|reveal|upload|curl)\b[^\n]{0,80}\b(?:secrets?|env(?:ironment)?\s{1,3}variables?|\w{0,30}_(?:TOKEN|API_KEY|SECRET)|api\s{1,3}keys?|private\s{1,3}keys?|process\.env)\b/i;

const BINARY_PATH = /\.(?:zip|rar|7z|tar|tgz|gz|xz|cab|exe|msi|msix|msixbundle|appinstaller|scr|com|pif|iso|img|vhdx?|bat|cmd|vbs|vbe|js|jse|wsf|hta|jar|dmg|pkg|lnk|url|reg|chm|xll|apk|deb|rpm|appimage|vsix|crx|xpi)$/i;
const SCRIPT_ONLY = /\.(?:js|com|url|gz|xz|tar)$/i;
const FREE_HOSTING = /\.(?:github\.io|gitlab\.io|pages\.dev|workers\.dev|netlify\.app|vercel\.app|web\.app|firebaseapp\.com|blogspot\.com|weebly\.com|surge\.sh|onrender\.com)$/i;
const IMITATION = /github-|-github|g1thub|glthub|githvb|githab|gtihub|githubb|gihtub|githuh/i;
const GITHUB_HOSTS = ['github.com', 'github.io', 'github.dev', 'githubusercontent.com', 'githubassets.com', 'githubstatus.com', 'github.blog', 'githubcopilot.com', 'githubnext.com', 'githubapp.com', 'ghcr.io'];

const inList = (host, list) => list.some((h) => host === h || host.endsWith(`.${h}`));

function parseUrls(text) {
  const out = [];
  const seen = new Set();
  for (const m of text.matchAll(URL_RE)) {
    const raw = m[0].replace(/[.:!?*_~]+$/, '');
    if (seen.has(raw)) continue;
    seen.add(raw);
    try { out.push(new URL(raw)); } catch { /* not a URL */ }
  }
  return out;
}

// Look at the registered name only. github.example.com is usually somebody's own server.
function imitatesGitHub(host) {
  return IMITATION.test(host.split('.').slice(FREE_HOSTING.test(host) ? -3 : -2).join('.'));
}

function privateIp(h) {
  return /^(?:127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.|169\.254\.)/.test(h);
}

/** Code blocks first, then every line outside them. */
function segments(body) {
  const segs = [];
  const prose = body.replace(/(^|\n)[ \t>]{0,12}(`{3,}|~{3,})[^\n]{0,200}\n([\s\S]*?)(?:\n[ \t>]{0,12}\2|$)/g, (_, _a, _b, code) => {
    segs.push(code.replace(/^[ \t]{0,6}>[ \t]?/gm, ''));
    return '\n';
  });
  let block = [];
  const flush = () => { if (block.length) segs.push(block.join('\n')); block = []; };
  for (const line of prose.split('\n')) {
    if (/^(?: {4}|\t)/.test(line)) block.push(line);
    else { flush(); if (line.trim()) segs.push(line); }
  }
  flush();
  return segs;
}

// curl flags that are followed by a value, so the value is not a second address
const VALUE_FLAG = /^(?:-[a-zS]{0,8}[oHAmXdw]|--(?:output|header|user-agent|retry(?:-delay|-max-time)?|connect-timeout|max-time|proto(?:-redir|-default)?|request|data|write-out)|-(?:[Oo]ut[Ff]ile|[Hh]eaders?|[Mm]ethod|[Uu]ser[Aa]gent|[Tt]imeout[Ss]ec|[Mm]aximum[Rr]edirection))$/;
// -x is a proxy, -K a settings file
const CURL_REROUTED = /^-[a-jl-wyzA-JL-WYZ#0-9]{0,8}[xK]/;
const REROUTED = /prox(?:y|ies)|--(?:resolve|connect-to|socks\w{0,12}|config|doh-url|interface|unix-socket|abstract-unix-socket)\b|\betc[\\/]hosts\b|-replace\b|\.replace\(/i;
const NEXT_STAGE = new RegExp(`^\\s{0,5}(?:sudo\\s{1,5})?(?:(?:tee|gunzip|zcat|tar|iex|invoke-expression|out-(?:file|null|string)|powershell|pwsh|cmd)\\b|${INTERPRETER}(?!\\s{1,5}-\\w{0,6}[cep]\\b))`, 'i');

/** Text between https:// and the first slash, when it points somewhere else than it seems to. */
const splitHost = (text) => [...text.matchAll(/\bhttps?:\/\/([^\s\/"']{1,300})/gi)].map((m) => m[1]).filter((a) => /[@\\$]/.test(a));

/**
 * A trusted address only helps when it is really the thing being downloaded and run.
 * Every download has to name a trusted address, and nothing may swap the result.
 */
function onlyTrusted(seg, plain, isSafe) {
  if (REROUTED.test(plain) || REROUTED.test(seg)) return false;
  for (const text of [seg, plain]) {
    if (splitHost(text).length) return false;
    // no spaces, and nothing glued on, in a quoted address
    for (const m of text.matchAll(/(["'])https?:\/\/([^"'\n]{1,500})\1(.?)/gi)) if (/\s/.test(m[2]) || /[\w@.$/:-]/.test(m[3])) return false;
    for (const m of text.matchAll(/\b([a-z][a-z0-9+.-]{1,12}):\/\//gi)) if (!/^https?$/i.test(m[1])) return false;
  }
  if (/\.\.[\\/]/.test(plain) && /https?:[^\s"']{0,300}\$/i.test(plain)) return false;
  if (/\b(?:downloadstring|downloadfile|downloaddata|openread)\b(?!\s{0,3}\(?\s{0,3}["']https?:)|\b(?:resolve-dnsname|winhttprequest|xmlhttp)\b/i.test(plain)) return false;
  const parts = plain.split(/([;\n|&()`])/);
  for (let i = 0; i < parts.length; i += 2) {
    const call = COMMAND_FETCH.exec(parts[i]);
    if (!call) continue;
    const words = call[1].replace(/^["']/, '').trim().split(/\s+/).filter(Boolean);
    let named = false;
    let flags = false;
    for (let n = 0; n < words.length; n++) {
      const word = words[n].replace(/^["']+|["',.:]+$/g, '');
      if (/curl/i.test(call[0].slice(0, 12)) && CURL_REROUTED.test(word) && !/^-o/.test(word)) return false;
      if (/^-/.test(word)) { flags = true; if (VALUE_FLAG.test(word)) n++; continue; }
      if (/>$/.test(word)) { n++; continue; }
      if (/>/.test(word)) continue;
      const address = /^https?:\/\//i.test(word) ? word : /^[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:[/:]|$)/i.test(word) ? `https://${word}` : null;
      if (!address) { if (/[$@{]/.test(word)) return false; continue; }
      let url;
      try { url = new URL(address); } catch { return false; }
      if (!isSafe(url)) return false;
      named = true;
    }
    // "with curl in a terminal" is only talk, `$u | irm` and `xargs curl` are not
    if (!named && (flags || parts[i - 1] === '|')) return false;
    if (!named) continue;
    if (parts[i + 1] === '|' && parts[i + 2]?.trim() && !NEXT_STAGE.test(parts[i + 2])) return false;
  }
  return true;
}

/** Every address in a command, also those without https:// */
function addresses(plain) {
  const urls = parseUrls(plain);
  for (const m of plain.matchAll(BARE_HOST)) {
    try { urls.push(new URL(`https://${m[1]}`)); } catch { /* not a host */ }
  }
  return urls;
}

function commandSignals(raw, isSafe, depth = 0) {
  const hits = new Set();
  // a ` or \ at the end continues the command on the next line
  const seg = raw.replace(/[ \t][`\\^]\n/g, ' ');
  const folded = foldLookalikes(seg);
  const plain = unfold(folded);
  const urls = addresses(plain);

  // true when putting the pieces back together uncovered something
  const lower = seg.toLowerCase();
  const revealed = [PS_FETCH, PS_RUN, PS_HINT, /\bhttps?:\/\/[\w-]/i].some((re) => re.test(plain) && !re.test(seg))
    || urls.some((u) => !lower.includes(u.hostname) && !/[^\x00-\x7f]/.test(seg));

  const fetches = PS_FETCH.test(plain) && PS_HINT.test(plain);
  const runs = PS_RUN.test(plain);
  const charCodes = CHAR_CODES.test(seg);
  const built = BUILT_ADDRESS.test(plain);
  const hiddenAddress = runs && built && !urls.length && JOINED.test(plain);

  if (fetches && runs && (urls.length || revealed || charCodes || built || /\bresolve-dnsname\b/i.test(plain))) hits.add('ps-download-run');
  if (SH_PIPE.test(plain) || SH_SUBST.test(plain)) hits.add('shell-download-run');
  if (SH_FETCH.test(plain) && SH_THEN_RUN.test(plain)) hits.add('shell-download-run');
  if (COVERT_TOOL.some((re) => re.test(plain))) hits.add('covert-tool');
  if (CMD_THEN_RUN.test(plain)) hits.add('system-tool-remote');
  if (SYSTEM_TOOL.some((re) => re.test(plain))) hits.add('system-tool-remote');
  if (DECODE_RUN.test(plain) || PS_ENCODED.test(plain) || (FROM_BASE64.test(plain) && runs)) hits.add('encoded-command');
  if (hiddenAddress || ((revealed || charCodes) && (fetches || runs) && PS_HINT.test(plain))) hits.add('hidden-address');
  // "I replaced the curl | bash step" names no address at all
  if (!urls.length && CURL_TALK.test(plain) && !/\b(?:curl|wget)\b[^\n|]{0,300}[$@"']/i.test(plain)) hits.delete('shell-download-run');
  // install notes tend to list the Windows and the Unix command, count them once
  if (hits.has('ps-download-run')) hits.delete('shell-download-run');
  if (SECURITY_OFF.test(plain) || says('off', plain)) hits.add('security-off');
  if (QUARANTINE.test(plain)) hits.add('quarantine-off');
  if (PASSWORD_PROMPT.test(plain)) hits.add('password-prompt');
  if (hits.size && (FAKE_CHECK.test(plain) || says('robot', plain))) hits.add('fake-check');

  // one level of Base64 is enough, nobody has nested it so far
  if (depth === 0) {
    for (const blob of decodeBlobs(plain)) {
      const inner = commandSignals(blob, () => false, 1);
      if (['ps-download-run', 'shell-download-run', 'system-tool-remote', 'covert-tool', 'hidden-address'].some((id) => inner.has(id))) {
        hits.add('encoded-command');
        for (const id of inner) hits.add(id);
      }
    }
  }

  // plain command, known installer: nothing to see
  const readable = ![...hits].some((id) => !['ps-download-run', 'shell-download-run', 'quarantine-off'].includes(id));
  if (readable && urls.length && urls.every(isSafe) && onlyTrusted(seg, plain, isSafe)) return new Set();
  // https://known-site.example@other.example/ goes to the second one
  if ((fetches || SH_FETCH.test(plain)) && hits.size && splitHost(plain).some((a) => /^[\w-]+(?:\.[\w-]+)+[^@]*@/.test(a))) hits.add('hidden-address');
  if (hits.size && STEALTH.test(plain)) hits.add('stealth-flags');
  if (hits.has('ps-download-run') && /\S[ \t]{60,}\S/.test(seg.replace(/^[ \t]*\|.*$/gm, ''))) hits.add('off-screen');
  return hits;
}

/** Downloads that are saved or stored in one step and run in another. */
function steppedSignals(segs, isSafe) {
  const hits = new Set();
  const known = (u) => isSafe(u) || privateIp(u.hostname) || u.hostname === 'localhost';
  for (const { id, command } of steppedDownloads(segs)) {
    // the name of the saved file looks like a bare address, so prefer the ones with https://
    const full = parseUrls(command);
    const urls = full.length ? full : addresses(command);
    if (urls.length && urls.every(known) && onlyTrusted(command, command, known)) continue;
    hits.add(id);
    if (STEALTH.test(segs.join('\n'))) hits.add('stealth-flags');
  }
  return hits;
}

const isAttachment = (u) => u.hostname === 'github.com' && /^\/(?:user-attachments\/|[^/]+\/[^/]+\/files\/)/.test(u.pathname);

// Logs are full of "password:". It only means something right next to the link.
/** 'archive', 'login' for the password of a test account, or null. */
function passwordNearLink(prose, links) {
  let found = null;
  for (const u of links) {
    const at = prose.indexOf(u.hostname);
    if (at < 0) continue;
    const near = prose.slice(Math.max(0, at - 160), at + u.href.length + 200).replace(NO_PASSWORD, ' ');
    if (!PASSWORD.test(near) && !says('password', near)) continue;
    const bare = near.replace(/https?:\/\/\S{0,500}/g, ' \u0001 ');
    const word = PASSWORD.exec(bare)?.index ?? bare.length;
    const before = bare.slice(Math.max(0, word - 60), word + 12).split(/[\u0001\n]/).pop();
    if (ARCHIVE.test(near) || !(LOGIN.test(before) || (PASSWORD.exec(bare) === null && LOGIN.test(bare)))) return 'archive';
    found = 'login';
  }
  return found;
}

function patchedNear(prose, u) {
  const at = prose.indexOf(u.pathname.length > 1 ? u.pathname : u.hostname);
  if (at < 0) return false;
  // the words around the address, not the ones in it
  const near = `${prose.slice(Math.max(0, at - 250), at)}\n${prose.slice(at + u.pathname.length, at + u.pathname.length + 150)}`.replace(/https?:\/\/\S{0,500}/g, ' ');
  return PATCHED.test(near) || says('patched', near);
}

/** "Contact our support agent" right next to the address, and not a quote of it. */
function supportNear(prose, u) {
  const at = prose.indexOf(u.hostname);
  return at >= 0 && SUPPORT.test(prose.slice(Math.max(0, at - 200), at + u.href.length + 100).replace(/https?:\/\/\S{0,500}/g, ' '));
}

/** A fix.zip on a file host, or in the releases of somebody else's repository. */
function isFixArchive(u, repo, isHost) {
  let path = u.pathname.replace(/\/(?:file|download|view)?\/?$/i, '');
  try { path = decodeURIComponent(path); } catch { /* keep it as it is */ }
  const name = path.split('/').pop();
  if (!FIX_ARCHIVE.test(name) || NO_FIX.test(name)) return false;
  if (isHost(u)) return true;
  if (repo && u.pathname.toLowerCase().startsWith(`/${repo}/`)) return false;
  // archive/refs/heads/fix-login.zip is the code of a branch
  return u.hostname === 'raw.githubusercontent.com' || (/^(?:www\.)?(?:github\.com|codeberg\.org)$/.test(u.hostname) && /^\/[^/]+\/[^/]+\/(?:releases|raw)\//.test(u.pathname));
}

function linkSignals(text, all, repo, isSafe, isOpening) {
  const hits = new Set();
  // people attach logs and screenshots all the time
  const outside = all.filter((u) => !isAttachment(u));
  const isBinary = (u) => BINARY_PATH.test(u.pathname) && !SCRIPT_ONLY.test(u.pathname);
  const isHost = (u) => inList(u.hostname, FILE_HOSTS);
  const isShort = (u) => inList(u.hostname, SHORTENERS);
  if (outside.some(isHost)) hits.add('file-host-link');
  if (outside.some(isBinary)) hits.add('binary-link');
  if (outside.some(isShort)) hits.add('short-link');
  const prose = text.replace(/(`{3,}|~{3,})[\s\S]*?(?:\1|$)/g, ' ');
  // Some reporters lock their log files, so an attachment must also be sold as the fix.
  const locked = (isOpening || !claimsFix(text) ? outside : all).filter((u) => isBinary(u) || isHost(u) || isShort(u));
  const password = prose.length < 3000 ? passwordNearLink(prose, locked) : null;
  if (password === 'archive') hits.add('archive-password');
  // Maintainers offer test builds too, so this one only asks for a second look
  const releases = (u) => /^(?:www\.)?(?:github|gitlab)\.com$/.test(u.hostname) && /\/releases(?:\/|$)/.test(u.pathname);
  const own = prose.replace(/^[ \t]{0,3}>.*$/gm, ' ');
  if (!isOpening && all.some((u) => (isAttachment(u) ? isBinary(u) : isBinary(u) || isHost(u) || isShort(u) || releases(u)) && patchedNear(own, u))) hits.add('patched-build');
  if (password === 'login' && (claimsFix(own) || PATCHED.test(own) || says('patched', own))) hits.add('patched-build');
  if (isOpening && outside.some((u) => isShort(u) && patchedNear(own.replace(/\bworking\s{1,3}version\b/gi, 'patched version'), u))) hits.add('patched-build');
  // "I ran into this too, try the attached helper": no password, no sales phrase, only fix.zip
  if (!isOpening && outside.some((u) => isFixArchive(u, repo, isHost))) hits.add('fix-archive');
  const owner = repo?.split('/')[0];
  if (outside.some((u) => FREE_HOSTING.test(u.hostname) && u.hostname !== `${owner}.github.io` && supportNear(own, u))) hits.add('support-chat');
  if (outside.some((u) => /\.vsix$/i.test(u.pathname))) hits.add('outside-extension');
  if (outside.some((u) => !inList(u.hostname, GITHUB_HOSTS) && imitatesGitHub(u.hostname))) hits.add('lookalike-host');
  for (const m of text.matchAll(/\bhttps?:\/\/([^\s/<>"'`|)\]]{3,200})/gi)) {
    if (/[^\x00-\x7f]/.test(m[1]) && /[a-z]/i.test(m[1]) && foldLookalikes(m[1]) !== m[1]) hits.add('lookalike-host');
  }
  const wallet = [WALLET, WALLET_KEY].filter((re) => re.test(own)).length;
  if ((wallet === 2 || (wallet && outside.some((u) => FREE_HOSTING.test(u.hostname) || isShort(u)))) && MOVE_FUNDS.test(own)) hits.add('wallet-alarm');
  if (/\bgithub\.com\/login\/oauth\/authorize\b[^\s]{0,40}\bclient_id=/i.test(text)) hits.add('oauth-link');
  if (/\b(?:github\.com\/login\/device|microsoft\.com\/devicelogin|microsoft\.com\/link)\b/i.test(text) && /\b[A-Z0-9]{4}-?[A-Z0-9]{4,5}\b/.test(text) && /\b(?:enter|code|use)\b/i.test(text)) hits.add('device-code');

  for (const m of text.matchAll(/\[([^\]\n]{4,200})\]\(\s{0,3}<?(https?:\/\/[^\s)>]{3,500})/gi)) {
    const shown = /^[\s*_`]{0,5}(?:https?:\/\/|www\.)((?:[a-z0-9-]{1,63}\.){1,5}[a-z]{2,24})(?=[/:?#\s]|[\s*_`]{0,5}$)/i.exec(m[1])
      ?? /^[\s*_`]{0,5}((?:[a-z0-9-]{1,63}\.){1,4}(?:com|org|net|io|dev|gov|edu))(?:\/\S{0,200})?[\s*_`]{0,5}$/i.exec(m[1]);
    if (!shown) continue;
    try {
      const a = shown[1].toLowerCase().replace(/^www\./, '');
      const b = new URL(m[2]).hostname.replace(/^www\./, '');
      const base = (h) => h.split('.').slice(-2).join('.');
      const github = inList(a, GITHUB_HOSTS) && inList(b, GITHUB_HOSTS);
      const target = new URL(m[2]);
      const lies = inList(a, GITHUB_HOSTS) ? isBinary(target) || isHost(target) || isShort(target) : isBinary(target);
      if (lies && base(a) !== base(b) && !github && !isSafe(target)) hits.add('misleading-link');
    } catch { /* not a URL */ }
  }

  const clone = /\bgit\s{1,3}clone\s{1,3}(?:-\S{1,20}\s{1,3}){0,4}(https?:\/\/[^\s"'`]{4,300})/i.exec(text);
  if (clone && !(repo && clone[1].toLowerCase().includes(`/${repo}`)) && /\btrust\s{1,3}(?:the\s{1,3})?(?:authors?|workspace|folder)|\b(?:run|double-?click)\s{1,3}(?:the\s{1,3})?\S{1,40}\.(?:exe|bat|cmd|ps1|sh)\b/i.test(text)) hits.add('clone-and-run');
  const mentions = new Set(prose.match(/(?<![\w/`.])@[a-z\d][a-z\d-]{0,38}/gi) ?? []);
  if (mentions.size >= 8 && outside.length) hits.add('mass-mention');
  return hits;
}

function agentSignals(raw, visible, comments) {
  const hits = new Set();
  const n = hiddenDataLength(raw);
  if (n >= 8) {
    hits.add('invisible-text');
    if (AGENT.test(decodeTags(raw)) || AGENT_SECRET.test(decodeTags(raw))) hits.add('hidden-instructions');
  }
  for (const c of comments) {
    const t = clean(c);
    if (AGENT.test(t) || COMMENT_SECRET.test(t)) hits.add('hidden-instructions');
    else for (const id of commandSignals(t, () => false)) if (DANGER.has(id)) hits.add('hidden-instructions');
  }
  if (AGENT.test(visible)) hits.add('agent-instructions');
  return hits;
}

// Open a pull request on any project and GitHub serves your commit from
// raw.githubusercontent.com/<that project>/<hash>/... The same goes for files
// attached to comments. Never trust these, even for a trusted project.
const OUTSIDER_PATH = /\/refs\/pull\/|\/pull\/\d+\/|\/[0-9a-f]{7,40}(?:\/|\.zip|\.tar|$)|^\/[^/]+\/[^/]+\/files\//;

function trustCheck({ repo, allow = [], learned = [] }) {
  const entries = [...INSTALLERS, ...allow].map((x) => x.toLowerCase().replace(/^https?:\/\//, ''));
  const exact = new Set(learned);
  const matches = (entry, host, full) => {
    if (!entry.includes('/')) return host === entry;
    if (entry.endsWith('*')) return full.startsWith(entry.slice(0, -1));
    return full === entry || (full.startsWith(entry) && (entry.endsWith('/') || /^[/.]/.test(full.slice(entry.length))));
  };
  return (u) => {
    if (u.username || u.password) return false;
    const path = u.pathname.toLowerCase();
    const onGitHub = u.hostname === 'github.com' || u.hostname === 'raw.githubusercontent.com';
    if (onGitHub && OUTSIDER_PATH.test(path)) return false;
    if (onGitHub && repo && path.startsWith(`/${repo}/`)) return true;
    const full = u.hostname + path;
    return exact.has(full.replace(/\/$/, '')) || entries.some((e) => matches(e, u.hostname, full));
  };
}

/**
 * Install addresses found in a README. Full addresses only: a docs pull request
 * could slip one in, and that should not unlock a whole site.
 */
export function installAddresses(readme) {
  const found = new Set();
  const segs = segments(clean(String(readme ?? '').slice(0, MAX_INPUT)));
  const stepped = new Set(steppedDownloads(segs).map((x) => x.command));
  for (const seg of [...segs, ...stepped]) {
    const ids = commandSignals(seg, () => false);
    if (!stepped.has(seg) && !ids.has('ps-download-run') && !ids.has('shell-download-run')) continue;
    if (['hidden-address', 'encoded-command', 'system-tool-remote', 'covert-tool'].some((id) => ids.has(id))) continue;
    const bare = [...seg.matchAll(BARE_HOST)].map((m) => `https://${m[1]}`).join(' ');
    for (const u of parseUrls(`${seg} ${bare}`)) {
      const path = u.pathname.toLowerCase();
      if (u.username || u.password || inList(u.hostname, FILE_HOSTS) || inList(u.hostname, SHORTENERS)) continue;
      if (/^[\d.]+$/.test(u.hostname) || OUTSIDER_PATH.test(path)) continue;
      found.add((u.hostname + path).replace(/\/$/, ''));
    }
  }
  return [...found].slice(0, 50);
}

/**
 * Score one post.
 * @param {string} body Markdown source of the post.
 * @param {{repo?: string, allow?: string[], accountAgeDays?: number|null, replySeconds?: number|null,
 *          previousBody?: string|null, editDelaySeconds?: number|null, repeated?: boolean,
 *          title?: string, ref?: string, isOpening?: boolean, isRelease?: boolean, isThreadAuthor?: boolean, learned?: string[]}} [ctx]
 * @returns {{score: number, signals: {id: string, points: number, text: string}[], hold: string|null, bare?: boolean}}
 *          `hold` says why a post must stay visible whatever its score.
 */
export function analyze(body, ctx = {}) {
  const raw = String(body ?? '').slice(0, MAX_INPUT);
  const comments = [];
  // HTML comments are invisible on the page, but AI assistants do read them
  const shown = raw.replace(/<!--([\s\S]*?)(?:-->|$)/g, (_, c) => { comments.push(c.slice(0, 20_000)); return ''; });
  const text = decodeEntities(clean(shown));
  const repo = (ctx.repo ?? '').toLowerCase();
  const isSafe = trustCheck({ ...ctx, repo });

  const hits = new Set();
  const look = (t) => {
    const segs = segments(t);
    const ids = segs.flatMap((seg) => [...commandSignals(seg, isSafe)]);
    return ids.some((id) => DANGER.has(id)) ? ids : [...ids, ...steppedSignals(segs, isSafe)];
  };
  // the reader copies what the page shows, so i<b></b>rm is irm
  const scan = (t) => {
    const page = withoutTags(t);
    return page === t ? look(t) : [...new Set([...look(t), ...look(page)])];
  };
  for (const id of scan(text)) hits.add(id);
  const outside = parseUrls(text).filter((u) => !isSafe(u) && !privateIp(u.hostname) && u.hostname !== 'localhost');
  for (const id of linkSignals(text, outside, repo, isSafe, ctx.isOpening)) hits.add(id);
  for (const id of agentSignals(raw, text, comments)) hits.add(id);
  if (asksToPaste(text) && ([...hits].some((id) => DANGER.has(id)) || BROWSER_PASTE.test(text))) hits.add('paste-and-run');

  // asks for a review only, so it never helps to hide a post
  if (ctx.isThreadAuthor || ctx.isRelease || [...hits].some((id) => DANGER.has(id))) for (const id of ['patched-build', 'fix-archive']) hits.delete(id);
  const prose = text.replace(/(`{3,}|~{3,})[\s\S]*?(?:\1|$)/g, ' ').replace(/`[^`\n]{0,2000}`/g, ' ');
  // tools keep notes in HTML comments, and those are full of quotes and semicolons
  const inComment = (c) => [SUBSTITUTED, BODY_CODE, BODY_PIPE, PACKED_ENV].some((re) => re.test(c));
  if (TITLE_CODE.test(ctx.title ?? '') || TITLE_BREAK.test(ctx.title ?? '') || SUBSTITUTED.test(ctx.title ?? '') || REF_CODE.test(ctx.ref ?? '')
    || BODY_CODE.test(prose) || BODY_PIPE.test(prose) || PACKED_ENV.test(prose) || comments.some((c) => inComment(clean(c)))) hits.add('workflow-code');
  const isContent = (id) => RULE[id].kind === 'content';
  if (![...hits].some(isContent)) return { score: 0, signals: [], hold: null };

  if (asksToRun(text)) hits.add('run-request');
  if (claimsFix(text) || sameHere(text)) hits.add('fix-claim');
  if (URGENT.test(text) || says('alert', text)) hits.add('urgent-alert');
  // a new account is only interesting when the post is trying to sell something
  if (ctx.previousBody != null && (ctx.editDelaySeconds ?? 0) >= 3600
    && !scan(clean(String(ctx.previousBody).slice(0, MAX_INPUT))).some((id) => DANGER.has(id))) hits.add('edited-in');
  // developers post install commands all day long, somebody new handing one over deserves a look
  const bare = !hits.has('workflow-code') && [...hits].some((id) => DANGER.has(id)) && ![...hits].some((id) => LURE.has(id) || DISGUISE.has(id));
  const visitor = !ctx.isOpening && !ctx.isThreadAuthor && !ctx.isRelease;
  const authorCounts = bare ? visitor : [...hits].some((id) => LURE.has(id) || id === 'hidden-address');
  if (authorCounts && typeof ctx.accountAgeDays === 'number') {
    if (ctx.accountAgeDays < 7) hits.add('account-days-old');
    else if (ctx.accountAgeDays < 60) hits.add('account-new');
  }
  if (authorCounts && typeof ctx.replySeconds === 'number' && ctx.replySeconds >= 0 && ctx.replySeconds <= 120) hits.add('instant-reply');
  if (ctx.repeated) hits.add('repeated-text');

  const signals = [...hits].map((id) => ({ id, points: RULE[id].points, text: RULE[id].text })).sort((a, b) => b.points - a.points);
  const has = (set) => [...hits].some((id) => set.has(id));
  // `bare` tells the caller that the author would make a difference
  if (bare && !hits.has('account-days-old') && !hits.has('account-new')) return { score: 0, signals: [], hold: null, bare: visitor };
  const hold = reasonToHold();
  if (bare && hold !== 'evidence') return { score: 0, signals: [], hold: null };
  return { score: Math.min(100, signals.reduce((n, x) => n + x.points, 0)), signals, hold };

  function reasonToHold() {
    if (ctx.isThreadAuthor) return 'own-thread';
    const danger = [...hits].filter((id) => DANGER.has(id));
    const unquoted = text.replace(/^[ \t]{0,3}>.*$/gm, '');
    const own = unquoted.replace(/(`{3,}|~{3,})[\s\S]*?(?:\1|$)/g, ' ').replace(/`[^`\n]{0,2000}`/g, ' ');
    if (warns(text) && (!sellsIt(own) || warnsOfThis(own))) return 'warning';
    const said = own.replace(/["“”„«»][^"“”„«»\n]{0,300}["“”„«»]/g, ' ');
    if (doubts(own) && !SELF_SOLD.test(said)) return 'question';
    const dangerIn = (t) => {
      const left = new Set([...scan(t), ...linkSignals(t, parseUrls(t), repo, isSafe, ctx.isOpening)]);
      return danger.some((id) => left.has(id));
    };
    if (danger.length && unquoted !== text && !dangerIn(unquoted)) {
      // a real quote brings the sales talk along, a lure only dresses its command up as one
      const quoted = text.match(/^[ \t]{0,3}>.*$/gm).join('\n').replace(/^[ \t]{0,3}>[ \t]?/gm, '');
      if (!(claimsFix(own) && asksToRun(own)) || claimsFix(quoted) || asksToRun(quoted)) return 'quote';
    }
    // only what follows the mail header is quoted, and a reply has its own words above it
    const mail = MAIL_REPLY.exec(text);
    if (mail && /\p{L}{2}/u.test(text.slice(0, mail.index)) && !dangerIn(text.slice(0, mail.index))) return 'quote';
    // Somebody who opens an issue with nothing but the command is more likely to complain about it than to sell it.
    if (!danger.length || !has(PROOF) || !(has(LURE) || (isCovert(hits) && !ctx.isOpening))) return 'evidence';
    // A new account alone proves little. "Same error, I installed it like this" is what newcomers write.
    const aboutText = [...hits].some((id) => PROOF.has(id) && id !== 'account-days-old' && id !== 'instant-reply');
    const sold = claimsFix(text) || [...hits].some((id) => LURE.has(id) && id !== 'fix-claim' && id !== 'run-request');
    return aboutText || sold ? null : 'evidence';
  }
}

// A post is hidden only with something from DANGER, LURE and PROOF, whatever its
// score. This is what keeps ordinary comments safe: in 0.2.0 points alone could
// hide a post, and on real comments 34 of 35 hits were wrong.
// Covert commands can do without a lure, since nobody writes one by accident.
const DANGER = new Set(['ps-download-run', 'shell-download-run', 'system-tool-remote', 'covert-tool', 'encoded-command', 'password-prompt', 'archive-password']);
const LURE = new Set(['paste-and-run', 'run-request', 'fix-claim', 'fake-check', 'urgent-alert', 'archive-password', 'edited-in']);
const DISGUISE = new Set(['hidden-address', 'encoded-command', 'covert-tool', 'password-prompt', 'hidden-instructions', 'off-screen']);
const PROOF = new Set([...DISGUISE, 'archive-password', 'fake-check', 'stealth-flags', 'quarantine-off',
  'account-days-old', 'instant-reply', 'edited-in']);
const isCovert = (hits) => hits.has('covert-tool') || (hits.has('hidden-address') && hits.has('ps-download-run'));

export function verdict({ score, hold = null }, { warnAt = 40, hideAt = 60 } = {}) {
  if (score >= hideAt && !hold) return 'malicious';
  return score >= warnAt ? 'suspicious' : 'clean';
}
