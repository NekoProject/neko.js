// Like fetch-text.js, but the request is made in a Worker.
const source = `
fetch(neko.env.FETCH_URL)
    .then(res => res.text())
    .then(text => postMessage({ text }), error => postMessage({ error: String(error) }));
`;
const worker = new Worker(URL.createObjectURL(new Blob([ source ], { type: 'text/javascript' })));

worker.onmessage = ({ data }) => {
    worker.terminate();

    if (data.error) {
        throw new Error(data.error);
    }

    console.log(data.text);
};
