// A worker runtime is torn down on the thread of whoever terminates it, not the
// thread that created it. Here that is another worker's, and a digest is in flight.

import assert from 'tjs:assert';

import { runTeardownThreadpoolChild } from './helpers/teardown-threadpool-run.js';

const { status, stdout, stderr } = await runTeardownThreadpoolChild('worker-terminate-threadpool-nested.js');

assert.eq(status.exit_status, 0, `child exited cleanly:\n${stderr}`);
assert.eq(stdout.trim(), 'nested: ok', 'the child terminated its workers and the digest continuation did not run');
