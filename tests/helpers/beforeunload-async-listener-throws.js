addEventListener('beforeunload', async () => {
    console.log('beforeunload');

    throw new Error('bu-async-throws');
});
