---
sidebar_position: 3
title: Child Processes
---

# Child Processes

neko.js can launch and control other programs with `neko.spawn()`. You get a [`Process`](/docs/api/global.neko.Interface.Process) handle to wait for exit, capture or feed its standard streams, and send signals — and you can replace the current process image entirely with `neko.exec()`.

## Spawning a process

`neko.spawn(args, options?)` starts a child and returns immediately with a `Process`. Pass a single string to run a command, or an array to control `argv` directly.

```js
// Single command (no arguments).
const proc = neko.spawn('uname');

// Full argv: program plus its arguments.
const ls = neko.spawn(['ls', '-la', '/tmp']);

console.log('child pid:', proc.pid);
```

By default the child inherits the parent's standard streams, so its output goes straight to your terminal. You can wait for it to finish:

```js
const proc = neko.spawn([neko.exePath, '-e', 'console.log(1 + 1)']);
const status = await proc.wait();
console.log(status); // { exit_status: 0, term_signal: null }
```

`neko.exePath` is the path to the running `neko` binary — handy for spawning another instance of the runtime.

### Options

`neko.spawn()` accepts a [`ProcessOptions`](/docs/api/global.neko.Interface.ProcessOptions) object:

| Option | Type | Description |
|--------|------|-------------|
| `env` | object | Environment variables for the child. Replaces the inherited environment. |
| `cwd` | string | Working directory for the child. |
| `uid` | number | User id to run the child as (POSIX, requires privileges). |
| `gid` | number | Group id to run the child as (POSIX, requires privileges). |
| `stdin` | `ProcessStdio` | How to set up the child's standard input. |
| `stdout` | `ProcessStdio` | How to set up the child's standard output. |
| `stderr` | `ProcessStdio` | How to set up the child's standard error. |
| `windowsVerbatimArguments` | boolean | Pass the arguments without quoting or escaping them (Windows only, ignored elsewhere). See [Running a `cmd.exe` command line](#running-a-cmdexe-command-line). |

Each stdio option is a [`ProcessStdio`](/docs/api/global.neko.TypeAlias.ProcessStdio) value:

| Value | Behavior |
|-------|----------|
| `"inherit"` | Share the parent's stream (the default behavior). |
| `"pipe"` | Create a pipe; exposed on `proc.stdin` / `proc.stdout` / `proc.stderr`. |
| `"ignore"` | Connect the stream to the equivalent of `/dev/null`. |

Setting the environment and working directory:

```js
const proc = neko.spawn([neko.exePath, '-e', 'console.log(JSON.stringify(neko.env))'], {
    env: { FOO: 'BAR', SPAM: 'EGGS' },
    cwd: '/tmp',
});
await proc.wait();
```

### Running a `cmd.exe` command line

A Windows program receives its arguments as a single string. `neko.spawn()` builds that string from the array: it puts arguments that contain spaces in double quotes, and writes a double quote inside an argument as `\"`. Most programs turn the string back into the same arguments, but `cmd.exe` does not understand `\"`.

To give `cmd.exe` a command line that contains double quotes, set `windowsVerbatimArguments`. The arguments are then joined with spaces and not changed in any other way:

```js
const command = '"C:\\my tools\\ed.exe" --wait "my file.txt"';
const proc = neko.spawn(['cmd.exe', '/d', '/s', '/c', `"${command}"`], {
    windowsVerbatimArguments: true,
});
await proc.wait();
```

The extra double quotes around the command are required: with `/s`, `cmd.exe` removes the first and the last one and runs what is left. `/d` skips the commands that the registry can set to run whenever `cmd.exe` starts. Node.js starts `cmd.exe` in the same way for its `shell` option.

:::warning
`cmd.exe` interprets characters such as `&`, `|` and `%` in the command, so never put untrusted input in it.
:::

### Running a batch file on Windows

`neko.spawn()` refuses to run `.bat` and `.cmd` files and throws an error with the code `EINVAL`, as Node.js does. This includes `npm.cmd`, `npx.cmd` and `pnpm.cmd`. Windows runs these files with `cmd.exe`, which reads the arguments as part of a command: with the argument `left-pad&calc.exe`, it would also start `calc.exe`.

If you wrote the whole command yourself, run it with `cmd.exe`:

```js
const command = 'npm.cmd view left-pad version';
const proc = neko.spawn(['cmd.exe', '/d', '/s', '/c', `"${command}"`], {
    windowsVerbatimArguments: true,
});
await proc.wait();
```

If an argument comes from somewhere else, don't use the batch file. Start the program behind it instead: `npm.cmd`, for example, runs `node.exe` with the path of `npm-cli.js`.

## Capturing output

Set `stdout` (and/or `stderr`) to `"pipe"`, then drain the stream. `proc.stdout` is a [`ProcessReadableStream`](/docs/api/global.neko.Interface.ProcessReadableStream) — a `ReadableStream<Uint8Array>` with convenience methods that read the stream to completion:

| Method | Returns |
|--------|---------|
| `text()` | `Promise<string>` — decodes the output as UTF-8. |
| `bytes()` | `Promise<Uint8Array>` — the raw bytes. |
| `arrayBuffer()` | `Promise<ArrayBuffer>` — the raw bytes as an `ArrayBuffer`. |

```js
const proc = neko.spawn(['echo', 'hello from a child'], { stdout: 'pipe' });
const output = await proc.stdout.text();
console.log(output.trimEnd()); // "hello from a child"
await proc.wait();
```

Capture stderr separately by piping it too:

```js
const proc = neko.spawn(['ls', '/does-not-exist'], {
    stdout: 'pipe',
    stderr: 'pipe',
});
// Drain both pipes and wait for exit concurrently. Awaiting one stream fully
// before the other risks deadlocking if the child fills the second pipe's buffer.
const [out, err, status] = await Promise.all([
    proc.stdout.text(),
    proc.stderr.text(),
    proc.wait(),
]);
console.log({ exit_status: status.exit_status, err });
```

`proc.stdin`, `proc.stdout`, and `proc.stderr` are `null` unless the matching option was set to `"pipe"`.

## Writing to stdin

With `stdin: 'pipe'`, `proc.stdin` is a `WritableStream<Uint8Array>`. Get a writer, encode your data, and write it. Close the writer to signal end-of-input.

```js
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const proc = neko.spawn('cat', { stdin: 'pipe', stdout: 'pipe' });
const writer = proc.stdin.getWriter();
const reader = proc.stdout.getReader();

await writer.write(encoder.encode('hello!'));
let chunk = await reader.read();
console.log(decoder.decode(chunk.value)); // "hello!"

await writer.write(encoder.encode('hello again!'));
chunk = await reader.read();
console.log(decoder.decode(chunk.value)); // "hello again!"

writer.close();
const status = await proc.wait();
console.log(status);
```

`write()` rejects if the child has exited or closed its standard input. On Linux and macOS, the `code` of the error is `"EPIPE"`. The stream can't be used after that: every later `write()` rejects too. A child may stop before it has read everything, so handle the error even if you don't wait for the write. Otherwise it is an unhandled rejection, which ends your program.

## Waiting for exit

`proc.wait()` resolves once the child exits, returning a [`ProcessStatus`](/docs/api/global.neko.Interface.ProcessStatus):

| Field | Type | Description |
|-------|------|-------------|
| `exit_status` | number | The process exit code. |
| `term_signal` | `Signal \| null` | The signal that terminated the process, or `null` if it exited normally. One without a name, such as a real-time signal, is given by its number: `"SIG34"`. |

```js
const proc = neko.spawn([neko.exePath, '-e', 'neko.exit(3)']);
const { exit_status, term_signal } = await proc.wait();
console.log(exit_status, term_signal); // 3 null
```

`wait()` can be awaited more than once; later calls resolve with the same status.

## Sending signals

Use `proc.kill(signal?)` to send a signal to the child. The signal defaults to `SIGTERM`. When a process is killed by a signal, `term_signal` in its status reflects which one.

```js
const proc = neko.spawn('cat'); // reads stdin forever
proc.kill('SIGTERM');
const status = await proc.wait();
console.log(status.term_signal); // "SIGTERM"
```

To signal an arbitrary process by pid, use `neko.kill(pid, sig?)` (also defaulting to `SIGTERM`):

```js
neko.kill(proc.pid, 'SIGKILL');
```

See the [`Signal`](/docs/api/global.neko.TypeAlias.Signal) type for the full list of accepted signal names (`"SIGINT"`, `"SIGTERM"`, `"SIGKILL"`, `"SIGHUP"`, and so on).

## Automatic cleanup with `await using`

`Process` is `AsyncDisposable`, so `await using` ties the child's lifetime to a scope. When the scope exits, neko.js sends `SIGTERM` (best effort) and awaits `wait()` — even if you return early or an exception is thrown.

```js
async function tailLog() {
    await using proc = neko.spawn(['tail', '-f', '/var/log/system.log'], {
        stdout: 'pipe',
    });
    const reader = proc.stdout.getReader();
    for (let i = 0; i < 5; i++) {
        const { value } = await reader.read();
        console.log(new TextDecoder().decode(value));
    }
    // Leaving the scope sends SIGTERM and awaits the process.
}
```

This is the simplest way to make sure long-running children don't outlive the code that started them.

## Replacing the current process

`neko.exec(args)` replaces the running process image with a new program via [`execvp(3)`](https://man7.org/linux/man-pages/man3/execvp.3.html). Unlike `spawn`, it does **not** create a child and **does not return** on success — the new program takes over the same pid. Any code after a successful `exec` never runs.

```js
// Hand control over to another program. Nothing below runs if exec succeeds.
neko.exec(['env', 'FOO=bar', 'printenv', 'FOO']);
console.log('this only prints if exec failed');
```

Use `exec` for wrapper scripts that set up state and then become another program; use `spawn` whenever you need to keep running alongside the child.

## How it works

`neko.spawn()` is a thin wrapper over libuv's process spawning. The child is launched asynchronously and the event loop keeps running while it executes, so awaiting `wait()` or reading a piped stream never blocks other work. Piped streams are real `ReadableStream`/`WritableStream` objects, which means you can pipe them through transform streams, `tee()` them, or hand them to any Web Streams consumer.

## Process-wide signal handling

To react to signals delivered to the neko.js process itself (rather than signalling a child), register a listener with `neko.addSignalListener(sig, listener)` and remove it with `neko.removeSignalListener(sig, listener)`:

```js
// Stands in for the work of the program, and keeps it running.
setInterval(() => console.log('working...'), 1000);

function onInterrupt() {
    console.log('caught SIGINT, cleaning up...');
    neko.removeSignalListener('SIGINT', onInterrupt);
    neko.exit(0);
}

neko.addSignalListener('SIGINT', onInterrupt);
```

As in Node.js, a signal listener does not keep the program running. Without the timer, this program would end right away instead of waiting for the signal.

## See also

- [Modules](modules.md) — importing code and stdlib modules.
- [Web Platform APIs](../features/web-platform-apis.md) — streams and encoders used with piped stdio.
- API reference: [`neko.spawn`](/docs/api/global.neko.Function.spawn), [`neko.exec`](/docs/api/global.neko.Function.exec), [`neko.kill`](/docs/api/global.neko.Function.kill), [`neko.addSignalListener`](/docs/api/global.neko.Function.addSignalListener).
