// The Expires of a cookie is UTC. It was taken for local time: in Asia a cookie expired hours
// early, and in America one that had expired was still sent.

import assert from 'neko:assert';

import { keptCookies } from './helpers/kept-cookies.js';

const inMinutes = min => new Date(Date.now() + min * 60_000).toUTCString();
const cookies = [
    `future=1; Expires=${inMinutes(60)}`,
    'past=1',
    `past=1; Expires=${inMinutes(-60)}`,
    // The usual way to delete a cookie.
    'epoch=1',
    'epoch=; Expires=Thu, 01 Jan 1970 00:00:00 GMT',
];

// These names work everywhere, also on Windows. The number is how far UTC is ahead.
const zones = [ 'UTC0', 'CST-8', 'PST8' ];
const kept = await Promise.all(zones.map(TZ => keptCookies(cookies, { TZ })));

assert.eq(kept, [ 'future', 'future', 'future' ]);
