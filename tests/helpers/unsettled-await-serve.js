export default {
    fetch() {
        return new Response('hello');
    },
};

await new Promise(() => {});
