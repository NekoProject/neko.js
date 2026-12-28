// Sample Pipe echo client.
//


const client = new PipeSocket(neko.args[3] || '/tmp/fooPipe');
const { readable, writable, remoteAddress } = await client.opened;

console.log(`Connected to ${remoteAddress}`);

await readable.pipeTo(writable);
console.log('connection closed!');
