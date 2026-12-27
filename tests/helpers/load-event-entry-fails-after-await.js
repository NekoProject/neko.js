addEventListener('load', () => console.log('load'));

await Promise.resolve();
throw new Error('the entry failed');
