addEventListener('load', () => {
    console.log('load');
    throw new Error('from the listener');
});
setTimeout(() => console.log('timer'), 1);
