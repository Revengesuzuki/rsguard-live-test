export const FILE_HOSTS = [
  'mediafire.com', 'mega.nz', 'mega.io', 'mega.co.nz', 'gofile.io', 'dropbox.com', 'dropboxusercontent.com',
  'drive.google.com', 'drive.usercontent.google.com', 'onedrive.live.com', '1drv.ms', 'cdn.discordapp.com',
  'media.discordapp.net', 'anonfiles.com', 'pixeldrain.com', 'workupload.com', 'send.cm', 'krakenfiles.com',
  'catbox.moe', 'transfer.sh', 'limewire.com', 'wetransfer.com', 'we.tl', 'box.com', 'icedrive.net',
  'sendspace.com', 'zippyshare.com', 'file.io', 'tmpfiles.org', 'buzzheavier.com', 'disk.yandex.ru', 'yadi.sk',
];

export const SHORTENERS = [
  'bit.ly', 'tinyurl.com', 'cutt.ly', 'is.gd', 'v.gd', 'rb.gy', 't.co', 'goo.gl', 'ow.ly', 'shorturl.at',
  'rebrand.ly', 'clck.ru', 't.ly', 'buff.ly', 'tr.im', 'soo.gd', 'share.google', 'bl.ink', 'lnkd.in', 'shorte.st', 'qr.ae', 's.id',
];

// evidence:
//   github      seen in a reported attack on GitHub
//   elsewhere   seen in a reported attack, but not on GitHub
//   research    demonstrated on GitHub by researchers
//   precaution  no report that we know of
// kind:
//   content  can start a score
//   context  only adds to one
const r = (id, points, kind, group, evidence, text) => ({ id, points, kind, group, evidence, text });

export const RULES = [
  r('ps-download-run', 30, 'content', 'command', 'github', 'PowerShell command that downloads code and runs it'),
  r('hidden-address', 30, 'content', 'command', 'github', 'Command or address split up or disguised so it is hard to read'),
  r('encoded-command', 30, 'content', 'command', 'elsewhere', 'Command hidden in encoded text and then run'),
  r('system-tool-remote', 30, 'content', 'command', 'elsewhere', 'Windows tool used to download or install something from a link'),
  r('covert-tool', 45, 'content', 'command', 'elsewhere', 'Uses a system tool in a way that only malware does'),
  r('shell-download-run', 20, 'content', 'command', 'elsewhere', 'Shell command that downloads code and runs it'),
  r('password-prompt', 45, 'content', 'command', 'elsewhere', 'Script that asks for your computer password'),
  r('security-off', 25, 'content', 'command', 'elsewhere', 'Turns off or bypasses a security protection'),
  r('quarantine-off', 10, 'content', 'command', 'elsewhere', 'Removes the macOS download warning from a file'),
  r('paste-and-run', 25, 'content', 'lure', 'github', 'Tells you to paste something into Run, a terminal or the browser console'),
  r('fake-check', 20, 'content', 'lure', 'elsewhere', 'Command dressed up as a "not a robot" or verification step'),
  r('archive-password', 60, 'content', 'download', 'github', 'Download link posted together with a password'),
  r('file-host-link', 15, 'content', 'download', 'github', 'Link to a public file-sharing site'),
  r('binary-link', 5, 'content', 'download', 'github', 'Link to a program or archive outside this repository'),
  r('patched-build', 40, 'content', 'download', 'github', 'Offers a "patched" or "fixed" build from outside the project'),
  r('fix-archive', 40, 'content', 'download', 'github', 'Offers a "fix" or "patch" archive from a file-sharing site or another repository'),
  r('short-link', 15, 'content', 'download', 'github', 'Shortened link that hides its target'),
  r('outside-extension', 15, 'content', 'download', 'github', 'Editor extension offered outside the official store'),
  r('clone-and-run', 25, 'content', 'download', 'github', 'Asks you to clone another repository and run or trust it'),
  r('misleading-link', 30, 'content', 'link', 'precaution', 'Link text shows one site but the link opens another'),
  r('lookalike-host', 20, 'content', 'link', 'elsewhere', 'Address imitates another site'),
  r('oauth-link', 25, 'content', 'account', 'github', 'Link that gives an app access to your GitHub account'),
  r('device-code', 25, 'content', 'account', 'elsewhere', 'Asks you to enter a sign-in code for someone else\'s device'),
  r('agent-instructions', 10, 'content', 'agent', 'research', 'Text that gives orders to an AI assistant'),
  r('hidden-instructions', 45, 'content', 'agent', 'research', 'Invisible text that gives orders to an AI assistant or holds a command'),
  r('invisible-text', 45, 'content', 'agent', 'precaution', 'Message encoded in invisible characters'),
  r('workflow-code', 40, 'content', 'workflow', 'github', 'Shell code in a title, text, branch or file name, aimed at this project\'s own workflows'),
  r('wallet-alarm', 40, 'content', 'account', 'github', 'Says that a wallet is in danger and tells you to move the money or check the key on another site'),
  r('auto-run-task', 75, 'content', 'files', 'github', 'Adds an editor task that runs by itself when the folder is opened'),
  r('hidden-code', 60, 'content', 'files', 'github', 'Adds code far outside the visible part of a line, or inside a font or image file'),
  r('scrambled-code', 40, 'content', 'files', 'github', 'Adds code that was scrambled so nobody can read it'),
  r('install-code', 40, 'content', 'files', 'github', 'Adds an install script to package.json that downloads something or holds code'),
  r('secret-reader', 40, 'content', 'files', 'github', 'Adds code that runs by itself and reads passwords and tokens, or runs something hidden'),
  r('weaker-workflow', 40, 'content', 'files', 'github', 'Outsider takes a protection out of a workflow'),
  r('check-by-hand', 40, 'content', 'files', 'precaution', 'Changes a workflow or an editor task file in a way that rsGuard cannot judge'),
  r('agent-config', 40, 'content', 'files', 'research', 'Outsider changes settings, hooks or scripts of an AI assistant'),
  // no points, these two only appear in the report
  r('agent-text', 0, 'content', 'files', 'research', 'Outsider changes written instructions for AI assistants'),
  r('target-trigger', 0, 'content', 'files', 'github', 'Outsider starts a workflow with pull_request_target, which can reach secrets'),
  r('support-chat', 40, 'content', 'account', 'github', 'Sends you to a "support" chat on a free web host'),
  r('mass-mention', 10, 'content', 'lure', 'github', 'Many people mentioned next to an outside link'),
  r('fix-claim', 15, 'context', 'lure', 'github', 'Claims that the fix worked'),
  r('run-request', 15, 'context', 'lure', 'github', 'Asks you to run the command'),
  r('urgent-alert', 20, 'context', 'lure', 'github', 'Poses as an urgent security alert'),
  r('stealth-flags', 10, 'context', 'command', 'elsewhere', 'Hides the window or skips script checks'),
  r('off-screen', 15, 'context', 'command', 'github', 'Long run of spaces that pushes part of a command out of view'),
  r('account-days-old', 20, 'context', 'author', 'github', 'Account is less than 7 days old'),
  r('account-new', 10, 'context', 'author', 'github', 'Account is less than 60 days old'),
  r('instant-reply', 15, 'context', 'author', 'github', 'Posted within 2 minutes of the thread being opened'),
  r('edited-in', 15, 'context', 'author', 'precaution', 'Harmless post that was edited later to add this'),
  r('repeated-text', 20, 'context', 'author', 'github', 'The author posted almost the same text in several threads'),
];
export const RULE = Object.fromEntries(RULES.map((x) => [x.id, x]));
