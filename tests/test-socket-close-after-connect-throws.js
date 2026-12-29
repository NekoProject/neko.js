// When the connect failed at once, close() rejected a promise that nobody had, so a
// program that had handled the error of `opened` ended with exit code 1.
import assert from 'neko:assert';

import { outcome } from './helpers/socket-pair.js';

const socket = new PipeSocket('');

assert.eq(await outcome(socket.opened), 'Error', 'an empty name is refused');
socket.close();

// An unhandled rejection ends the test here. A listener for it would also hide a failed assertion.
await new Promise(resolve => setTimeout(resolve, 0));
