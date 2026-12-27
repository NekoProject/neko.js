const { promise, resolve } = Promise.withResolvers();

addEventListener('beforeunload', resolve);
await promise;
console.log('done');
