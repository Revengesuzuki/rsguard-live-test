import { readFileSync } from 'node:fs';
import { show } from './run.mjs';
for (const n of JSON.parse(readFileSync(new URL('plan.json', import.meta.url), 'utf8')).issues) await show(n);
