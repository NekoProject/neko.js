import { dlopen } from 'neko:ffi';

const GENERIC_WRITE = 0x40000000;
const OPEN_EXISTING = 3;
const FILE_FLAG_OVERLAPPED = 0x40000000;
const STARTF_USESTDHANDLES = 0x100;
const STILL_ACTIVE = 259;

function wide(text) {
    return new Uint8Array(Uint16Array.from(`${text}\0`, c => c.charCodeAt(0)).buffer);
}

/**
 * Runs `code` on Windows with a stdout pipe that was opened for overlapped I/O, which neko.spawn() can't
 * make. `use` gets the other end, a PipeSocket. The exit status is null if the program was still
 * running after 10 s.
 */
export async function runWithOverlappedStdout(code, use) {
    const { symbols: kernel32, close } = dlopen('kernel32.dll', {
        CreateFileW: { args: [ 'buffer', 'u32', 'u32', 'buffer', 'u32', 'u32', 'u64' ], returns: 'u64' },
        CreateProcessW: {
            args: [ 'u64', 'buffer', 'u64', 'u64', 'i32', 'u32', 'u64', 'u64', 'buffer', 'buffer' ], returns: 'i32'
        },
        GetExitCodeProcess: { args: [ 'u64', 'buffer' ], returns: 'i32' },
        TerminateProcess: { args: [ 'u64', 'u32' ], returns: 'i32' },
        CloseHandle: { args: [ 'u64' ], returns: 'i32' },
    });
    const server = new PipeServerSocket(`\\\\.\\pipe\\neko-test-${crypto.randomUUID()}`);
    const { readable: connections, localAddress } = await server.opened;

    // SECURITY_ATTRIBUTES: the program inherits the handle.
    const attributes = new DataView(new ArrayBuffer(24));

    attributes.setUint32(0, 24, true);
    attributes.setInt32(16, 1, true);

    const stdout = kernel32.CreateFileW(wide(localAddress), GENERIC_WRITE, 0, new Uint8Array(attributes.buffer),
        OPEN_EXISTING, FILE_FLAG_OVERLAPPED, 0);
    const { value: connection } = await connections.getReader().read();

    // STARTUPINFOW
    const startup = new DataView(new ArrayBuffer(104));

    startup.setUint32(0, 104, true);
    startup.setUint32(60, STARTF_USESTDHANDLES, true);
    startup.setUint32(88, stdout, true);

    const info = new DataView(new ArrayBuffer(24));
    const created = kernel32.CreateProcessW(0, wide(`"${neko.exePath}" eval "${code}"`), 0, 0, 1, 0, 0, 0,
        new Uint8Array(startup.buffer), new Uint8Array(info.buffer));

    kernel32.CloseHandle(stdout);

    if (!created) {
        throw new Error('CreateProcessW failed');
    }

    // Only the low 32 bits of a handle are used.
    const process = info.getUint32(0, true);
    const status = new Uint32Array([ STILL_ACTIVE ]);
    const result = use(connection);
    const end = performance.now() + 10_000;

    while (status[0] === STILL_ACTIVE && performance.now() < end) {
        await new Promise(resolve => setTimeout(resolve, 20));
        kernel32.GetExitCodeProcess(process, new Uint8Array(status.buffer));
    }

    if (status[0] === STILL_ACTIVE) {
        kernel32.TerminateProcess(process, 1);
    }

    const output = await result;

    kernel32.CloseHandle(process);
    kernel32.CloseHandle(info.getUint32(8, true));
    server.close();
    close();

    return { status: status[0] === STILL_ACTIVE ? null : status[0], output };
}
