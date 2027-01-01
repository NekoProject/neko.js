// Terminates a Worker while a call of neko:posix-socket waits in the system.
//
// Usage: posix-socket-worker-terminate.js <accept|accepted|connect|recv|recvmsg|read|late|write|sendmsg|close|idle>
// "accepted" gets a connection at the same moment. "late" is stopped just before it waits. "idle" is in no call, but
// closing its socket would wait.
import assert from 'neko:assert';
import { PosixSocket } from 'neko:posix-socket';

const call = neko.args.at(-1);
const isLinux = navigator.userAgentData.platform === 'Linux';

const url = URL.createObjectURL(new Blob([ `
    import { PosixSocket } from 'neko:posix-socket';

    const { AF_INET, SOCK_DGRAM, SOCK_STREAM, SOL_SOCKET, SO_LINGER, SO_SNDTIMEO } = PosixSocket.defines;
    const sockets = [];

    function create(type) {
        const sock = new PosixSocket(AF_INET, type, 0);

        sockets.push(sock);

        return sock;
    }

    // There is no getsockname(), so the port cannot be left to the system.
    function listen() {
        const server = create(SOCK_STREAM);

        for (let attempt = 1; ; attempt++) {
            const port = 49152 + Math.floor(Math.random() * (65536 - 49152));
            const addr = PosixSocket.createSockaddrIn('127.0.0.1', port);

            try {
                server.bind(addr);
                server.listen(1);

                return { server, addr, port };
            } catch (e) {
                // "Address already in use" with glibc and on macOS, "Address in use" with musl.
                if (attempt === 20 || !e.message.includes('in use')) {
                    throw e;
                }
            }
        }
    }

    // Nobody reads from the other end.
    function connected() {
        const client = create(SOCK_STREAM);

        client.connect(listen().addr);

        return client;
    }

    function lingering() {
        const client = connected();

        // A struct timeval of 1 ms, so that write() returns once the buffers are full.
        client.setopt(SOL_SOCKET, SO_SNDTIMEO, new Uint8Array(new BigInt64Array([ 0n, 1000n ]).buffer));
        client.write(new Uint8Array(64 << 20));
        // For hours on Linux, for minutes on macOS, which doesn't count in seconds.
        client.setopt(SOL_SOCKET, SO_LINGER, new Uint8Array(new Int32Array([ 1, 30000 ]).buffer));

        return client;
    }

    // Each of them returns the call that waits.
    const calls = {
        accept() {
            const { server, port } = listen();

            return { port, wait: () => server.accept() };
        },
        connect() {
            const { addr } = listen();

            return {
                wait() {
                    // Until the queue of the server is full.
                    for (let i = 0; i < 200; i++) {
                        create(SOCK_STREAM).connect(addr);
                    }
                },
            };
        },
        recv() {
            const sock = create(SOCK_DGRAM);

            return { wait: () => sock.recv(10) };
        },
        recvmsg() {
            const sock = create(SOCK_DGRAM);

            return { wait: () => sock.recvmsg(10, 100) };
        },
        read() {
            const sock = create(SOCK_DGRAM);

            return { wait: () => sock.read(10) };
        },
        late() {
            const sock = create(SOCK_DGRAM);
            let text, pattern, time;

            // One call that takes long enough for terminate() to come first. How long differs a lot between machines.
            for (let length = 1000; !(time > 50); length *= 2) {
                text = 'a'.repeat(2 * length);
                pattern = 'a'.repeat(length) + 'b';

                const begin = performance.now();

                text.indexOf(pattern);
                time = performance.now() - begin;
            }

            const size = {
                valueOf() {
                    postMessage({});
                    // Nothing else may follow, as JS stops at the next call.
                    text.indexOf(pattern);

                    return 10;
                },
            };

            return { wait: () => sock.recv(size) };
        },
        write() {
            const client = connected();

            return { wait: () => client.write(new Uint8Array(64 << 20)) };
        },
        sendmsg() {
            const client = connected();

            return { wait: () => client.sendmsg(undefined, undefined, 0, new Uint8Array(64 << 20)) };
        },
        close() {
            const client = lingering();

            return { wait: () => client.close() };
        },
        idle() {
            lingering();

            return {};
        },
    };

    onmessage = ({ data: { call, ran } }) => {
        const { wait, port } = calls[call === 'accepted' ? 'accept' : call]();

        if (call !== 'late') {
            postMessage({ port });
        }

        if (!wait) {
            return;
        }

        // No branch or call in between, as JS would stop there anyway.
        try {
            wait();
            ran[0] = 1;
        } catch {
            ran[0] = 2;
        } finally {
            ran[1] = 1;
        }
    };
` ]));

async function countSockets() {
    let count = 0;

    for await (const { name } of await neko.readDir('/proc/self/fd')) {
        // The descriptor of the directory itself is closed by the time that this reads it.
        const target = await neko.readLink(`/proc/self/fd/${name}`).catch(() => '');

        count += target.startsWith('socket:');
    }

    return count;
}

async function terminate() {
    const w = new Worker(url);
    const ran = new Int32Array(new SharedArrayBuffer(8));

    w.onerror = e => assert.fail(`error event: ${e.message}`);

    const { data: { port } } = await new Promise(resolve => {
        w.onmessage = resolve;
        w.postMessage({ call, ran });
    });

    if (call !== 'late') {
        // The Worker has posted its message just before the call.
        await new Promise(resolve => setTimeout(resolve, 50));
    }

    assert.eq(ran.join(), '0,0', 'the call waits');

    const { AF_INET, SOCK_STREAM } = PosixSocket.defines;
    using client = call === 'accepted' ? new PosixSocket(AF_INET, SOCK_STREAM, 0) : undefined;
    const begin = performance.now();

    client?.connect(PosixSocket.createSockaddrIn('127.0.0.1', port));
    w.terminate();
    assert.ok(performance.now() - begin < 5000, 'terminate() does not wait for the call');

    return ran.join();
}

const before = isLinux ? await countSockets() : 0;

// "accepted" may go on with the connection if the Worker is faster than this thread. "late" may already stop while its
// argument is converted, and JS gets a TypeError for that.
const mayRun = call === 'accepted' || call === 'late';

for (let i = 0; i < (call === 'accepted' ? 20 : 1); i++) {
    const ran = await terminate();

    assert.ok(ran === '0,0' || mayRun, `nothing runs after the call: ${ran}`);
}

// Only here, because other systems don't have /proc. The code is the same.
if (isLinux) {
    assert.eq(await countSockets(), before, 'the sockets of the Worker are closed');
}
