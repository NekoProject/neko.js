setTimeout(() => {
    throw new Error('from the timer');
}, 1);

await new Promise(() => {});
