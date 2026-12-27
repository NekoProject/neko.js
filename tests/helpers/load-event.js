addEventListener('load', () => console.log('load'));

await Promise.resolve();
await new Promise(resolve => setTimeout(resolve, 1));
console.log('done');
