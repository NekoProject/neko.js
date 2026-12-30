import { makeStreams, useStreams } from './transfer-streams.js';

// Uses the streams it gets, and sends its own.
self.onmessage = async ({ data }) => {
    const used = await useStreams(data);
    const { streams, written } = makeStreams('worker');

    self.postMessage({ used, streams }, Object.values(streams));
    self.postMessage({ written: await written });
};
