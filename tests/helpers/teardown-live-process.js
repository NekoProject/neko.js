import path from 'tjs:path';

// Keep a child process running, then throw at top level. On this abnormal exit
// the runtime must tear down cleanly (no use-after-free / crash).
// Nothing can kill the child once this process is gone, so it has to be one that
// exits by itself when its stdin pipe closes. Reading `child` in the error keeps
// the pipe from being collected, which would end the child too early.
const args = [ tjs.exePath, 'run', path.join(import.meta.dirname, 'stdin-cat.js') ];
const child = tjs.spawn(args, { stdin: 'pipe', stdout: 'ignore', stderr: 'ignore' });
await new Promise(r => setTimeout(r, 30));
throw new Error(`uncaught with a running child (pid ${child.pid})`);
