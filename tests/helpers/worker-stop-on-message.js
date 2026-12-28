self.onmessage = ({ data }) => {
    self.postMessage(data.i);

    if (data.how === 'close') {
        self.close();
    } else {
        throw new Error('stop');
    }
};

self.postMessage('ready');
