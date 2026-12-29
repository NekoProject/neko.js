class WithPrivate {
    #hidden = 1;
    shown = 2;
    [Symbol('local')] = 3;

    hasHidden() {
        return #hidden in this;
    }
}

self.onmessage = e => {
    const own = new WithPrivate();

    self.postMessage({
        receivedKeys: Reflect.ownKeys(e.data).map(String),
        hasHidden: own.hasHidden(),
        own
    });
};
