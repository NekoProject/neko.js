import {
    allocStruct, AdvancedType, ArrayType, createPointer, defineStruct, PointerType, StaticStringType, stringToBuffer,
    StructType, types,
} from 'neko:ffi';
import { createHash } from 'neko:hashing';
import { PosixSocket } from 'neko:posix-socket';
import { createInterface } from 'neko:readline';
import { parse, v1ToV6, v4, v6ToV1 } from 'neko:uuid';

declare const wide: Uint8Array;

const file = await neko.readFile('data.bin');
new Response(file);
new Blob([file]);

const proc = neko.spawn(['true'], { stdin: 'pipe', stdout: 'pipe', stderr: 'pipe' });
const output = await proc.stdout!.bytes();
new Response(output);
new Blob([output]);

const named: neko.NonSharedUint8Array = file;
const exact: Uint8Array<ArrayBuffer> = output;
const plain: Uint8Array = file;

// @ts-expect-error
const text: string = file;
// @ts-expect-error
const shared: neko.NonSharedUint8Array = new Uint8Array(new SharedArrayBuffer(1));

const handle = await neko.open('data.gz', 'r+');
const tcp = await new TCPSocket('localhost', 80).opened;
const tls = await new TLSSocket('localhost', 443).opened;
const pipe = await new PipeSocket('/tmp/socket').opened;

for (const { readable } of [handle, tcp, tls, pipe]) {
    readable.pipeThrough(new TextDecoderStream());
    readable.pipeThrough(new DecompressionStream('gzip'));
}

proc.stdout!.pipeThrough(new TextDecoderStream());
proc.stderr!.pipeThrough(new DecompressionStream('gzip'));
neko.stdin.pipeThrough(new TextDecoderStream());
neko.stdin.pipeThrough(new DecompressionStream('gzip'));

for await (const chunk of handle.readable) {
    new Blob([chunk]);
}

// Code that asks for a stream of plain Uint8Arrays still gets one.
const stream: ReadableStream<Uint8Array> = proc.stdout!;
const plainTransform = new TransformStream<Uint8Array, Uint8Array>();
handle.readable.pipeThrough(plainTransform).pipeTo(tcp.writable);
tcp.readable.pipeTo(handle.writable);
createInterface({ input: neko.stdin, output: neko.stdout });

const udp = await new UDPSocket({ localAddress: '127.0.0.1' }).opened;
const { value: received } = await udp.readable.getReader().read();
new Blob([received!.data]);
udp.readable.pipeTo(udp.writable);

const message: UDPMessage = { data: wide, remoteAddress: '127.0.0.1', remotePort: 9 };
udp.writable.getWriter().write(message);
// @ts-expect-error
new Blob([message.data]);

const ws = await new WebSocketStream('ws://localhost').opened;
for await (const chunk of ws.readable) {
    new Blob([chunk]);
}

new Blob([neko.engine.serialize(neko.engine.compile(wide))]);
neko.engine.deserialize(wide);

new Blob([createHash('sha256').update(wide).bytes()]);

new Blob([parse('6ba7b810-9dad-11d1-80b4-00c04fd430c8'), v1ToV6(wide), v6ToV1(wide)]);
new Blob([v4(undefined, new Uint8Array(16))]);
// @ts-expect-error
new Blob([v4(undefined, wide)]);

const socket = PosixSocket.createFromFD(3);
const { data, addr, control } = socket.recvmsg(16, 16);
new Blob([data, addr, control, socket.recvmsg(16).data, socket.recv(16), socket.read(16)]);
new Blob([socket.getopt(1, 2), PosixSocket.createSockaddrIn('127.0.0.1', 80)]);
socket.sendmsg(wide, wide, 0, wide);
socket.setopt(1, 2, wide);

const Point = defineStruct([['x', 'i32']]);
const { bytes, arrays } = allocStruct(Point);
new Blob([Point.pack({ x: 1 }), Point.toBuffer({ x: 1 }), bytes, arrays.items]);
new Blob([createPointer(1n)!.toUint8Array(1), stringToBuffer('a')]);
new Blob([
    new StructType<{ x: number }, [['x', typeof types.sint32]]>([['x', types.sint32]], 'point').toBuffer({ x: 1 }),
    new ArrayType(types.sint32, 1, 'int[1]').toBuffer([1]),
    new StaticStringType(8, 'char[8]').toBuffer('a'),
    new PointerType(types.sint32).toBuffer(null),
]);

// The bytes of a type come from its own toBuffer(), which can return any Uint8Array.
const custom = new AdvancedType(types.sint32, { toBuffer: () => wide });
// @ts-expect-error
new Blob([custom.toBuffer(1)]);
