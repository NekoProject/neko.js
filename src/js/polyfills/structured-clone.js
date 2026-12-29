import core from 'tjs:internal/core';

import { cloneWithTransfer } from './message-channel.js';

/**
 * A somewhat naive implementation. It will always copy array buffers, but this drawback
 * comes with the upside of a very simple implementation. We rely on QuickJS's ability
 * to serialize / deserialize objects.
 */
globalThis.structuredClone = (value, options = {}) => {
    const transfer = [ ...(options?.transfer ?? []) ];

    return transfer.length === 0 ? core.structuredClone(value) : cloneWithTransfer(value, transfer);
};
