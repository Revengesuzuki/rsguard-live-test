// Stops this process right after GitHub answered a certain request, or lets the clock jump.
const { KILL_AFTER, JUMP_AFTER } = process.env;
const real = globalThis.fetch;
const now = Date.now;
let jump = 0;
Date.now = () => now() + jump;
globalThis.fetch = async (url, opts) => {
  const res = await real(url, opts);
  const what = `${opts?.method ?? 'GET'} ${url} ${opts?.body ?? ''}`;
  if (KILL_AFTER && what.includes(KILL_AFTER) && res.ok) { console.log(`TRIAL stopped after ${KILL_AFTER}`); process.kill(process.pid, 'SIGKILL'); }
  if (JUMP_AFTER && what.includes(JUMP_AFTER) && !jump) { console.log(`TRIAL clock jumps after ${JUMP_AFTER}`); jump = 5 * 60_000; }
  return res;
};
