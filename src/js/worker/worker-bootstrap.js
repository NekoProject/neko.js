import core from 'tjs:internal/core';
import messagePipe from 'tjs:internal/worker';

// mod_channel.c CHANNEL_DELIVER_MESSAGE_ERROR (a payload that failed to clone).
const DELIVER_MESSAGE_ERROR = 1;

self.postMessage = (message, transferOrOptions) => {
    core.postMessageWithTransfer(messagePipe, message, transferOrOptions, null);
};

self.close = () => core.workerClose();

core.defineEventAttribute(Object.getPrototypeOf(self), 'message');
core.defineEventAttribute(Object.getPrototypeOf(self), 'messageerror');
core.defineEventAttribute(Object.getPrototypeOf(self), 'error');

core.workerRunPreloads = async (preloads, evalEntry) => {
    for (const preload of preloads) {
        core.entryName = preload;
        await import(preload);
    }

    evalEntry();
};

function deliver(data, ports, kind) {
    if (kind === DELIVER_MESSAGE_ERROR) {
        core.fireEvent(self, new MessageEvent('messageerror', {}));

        return;
    }

    core.fireEvent(self, new MessageEvent('message', { data, ports }));
}

// As in Node.js, messages wait in the port while there is no listener for them. The
// entry module may only add it after a top-level await, or that await may itself be
// for the first message.
core.observeListeners(self, (_, eventName, hasListeners) => {
    if (eventName !== 'message') {
        return;
    }

    if (hasListeners) {
        messagePipe.start(deliver);
    } else {
        messagePipe.stop();
    }
});
