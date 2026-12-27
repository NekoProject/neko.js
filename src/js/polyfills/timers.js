import core from 'tjs:internal/core';

const { setTimeout, clearTimeout, setInterval, clearInterval } = core.globalTimers;

globalThis.setTimeout = setTimeout;
globalThis.clearTimeout = clearTimeout;

globalThis.setInterval = setInterval;
globalThis.clearInterval = clearInterval;
