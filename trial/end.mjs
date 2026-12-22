import { api, log } from './run.mjs';
const list = await api(`/repos/${process.env.GITHUB_REPOSITORY}/issues?state=all&creator=github-actions%5Bbot%5D&per_page=20`);
for (const i of list) log(`#${i.number} ${i.state} ${i.user.login} ${i.title}\n${i.body}\n`);
