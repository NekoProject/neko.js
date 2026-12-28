self.onmessage = e => {
    const { data, ports } = e;
    const own = new MessageChannel();

    data.p.onmessage = ev => data.p.postMessage(`worker: ${ev.data}`);
    own.port1.onmessage = ev => own.port1.postMessage(`worker's own: ${ev.data}`);

    self.postMessage({ same: data.p === ports[0], own: own.port2 }, [ own.port2 ]);
};
