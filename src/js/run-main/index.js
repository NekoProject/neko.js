/* global tjs */

import getopts from 'tjs:getopts';
import core from 'tjs:internal/core';
import { ensureTjsHome, getTjsHome } from 'tjs:internal/home';
import path from 'tjs:path';

import { bundle } from './bundle.js';
import { evalStdin } from './eval-stdin.js';
import { checkOutput, executableName, writeExecutable } from './output.js';
import { runTests } from './run-tests.js';
import { runTpk, appInit, appPack, appCompile } from './tpk.js';
import { Trailer, TpkTrailer, findTrailer } from './trailer.js';


const TJS_HOME = getTjsHome();

// Captured before the program runs, which may replace them.
const { dispatchEvent, Event } = globalThis;

/**
 * For the CLI and for TPK apps, which are extracted into the home directory
 * anyway. A program made with `neko compile` must not leave files in its user's
 * home, so it doesn't call this, and its cookies are only in memory.
 */
function setupCookieJar() {
    core.setCookieJarPath(path.join(ensureTjsHome(), 'cookies.txt'));
}

/**
 * CA bundle override.
 * Precedence: --tls-ca > NEKO_CA_BUNDLE > TJS_CA_BUNDLE > SSL_CERT_FILE > embedded bundle and the
 * CAs installed in the system.
 * The value is applied later in option parsing, but we resolve the env
 * var fallback here so it's available regardless of subcommand.
 */
const TJS_CA_BUNDLE = tjs.env.NEKO_CA_BUNDLE ?? tjs.env.TJS_CA_BUNDLE ?? tjs.env.SSL_CERT_FILE ?? null;

/**
 * Files with certificates to trust on top of the bundle. The names are the ones
 * Node.js and Deno use.
 */
const EXTRA_CA_CERTS_VARS = [ 'NODE_EXTRA_CA_CERTS', 'DENO_CERT' ];

/**
 * Has to run before any user code: lws loads the certificates on the first
 * request. The paths are resolved here because the program may change the
 * current directory before that.
 */
function setupCACerts(caBundlePath) {
    if (caBundlePath) {
        core.setCABundlePath(path.resolve(caBundlePath));
    }

    // Node.js has the same variable, but needs it set to 1.
    if (tjs.env.NODE_USE_SYSTEM_CA !== '0') {
        core.setUseSystemCA();
    }

    const extra = EXTRA_CA_CERTS_VARS.filter(name => tjs.env[name]);

    if (extra.length) {
        core.setExtraCACerts(extra.flatMap(name => [ name, path.resolve(tjs.env[name]) ]));
    }
}

const exeName = path.basename(tjs.args[0]);
const help = `Usage: ${exeName} [options] [subcommand]

Options:
  -v, --version
        Print version information

  -h, --help
        Print help

  -e, --eval EXPRESSION
        Evaluate a JavaScript expression, like the eval subcommand

  --memory-limit LIMIT
        Set the memory limit for the JavaScript runtime

  --stack-size STACKSIZE
        Set the maximum JavaScript stack size

  --wasm-stack-size SIZE
        Set the WebAssembly stack size (default: 524288)

  --tls-ca FILE
        Path to a custom CA bundle PEM file
        (env: NEKO_CA_BUNDLE, SSL_CERT_FILE)

  --preload FILE
        Load a module before the program and in every Worker
        (can be repeated; modules load in the given order)

Subcommands:
  run
        Run a JavaScript program

  eval
        Evaluate a JavaScript expression

  serve
        Serve an HTTP application

  test
        Run tests in the given directory

  bundle [options] infile [outfile]
        Bundle a JavaScript/TypeScript file using esbuild

  compile infile [outfile]
        Compile the given file into a standalone executable

  app <subcommand>
        Manage tpk app packages`;

const helpBundle = `Usage: ${exeName} bundle [options] infile [outfile]

Bundle a JavaScript/TypeScript file using esbuild. If outfile is not
specified it defaults to <infile-stem>.bundle.js.

Options:
  -m, --minify    Minify the output

Any other --option flags are passed through to esbuild.`;

const helpEval = `Usage: ${exeName} eval EXPRESSION
       ${exeName} -e EXPRESSION`;

const helpRun = `Usage: ${exeName} run [options] FILE

Options:
  --import-map FILE
        Path to an import map JSON file, for the program and every Worker`;

const helpApp = `Usage: ${exeName} app <subcommand>

Subcommands:
  init
        Create a template app in the current directory

  pack [outfile]
        Package the app into a .tpk file

  compile [outfile]
        Compile the app into a standalone executable
        (default: the name of the current directory)`;

const helpServe = `Usage: ${exeName} serve [options] FILE

The file must default export an object with a fetch method:

  export default {
      fetch(request, { server }) {
          if (request.headers.get('upgrade') === 'websocket') {
              server.upgrade(request);
              return;
          }
          return new Response('hello');
      },
      websocket: {
          open(ws) {},
          message(ws, msg) {},
          close(ws) {},
      },
  };

Options:
  -p, --port PORT
        Port to listen on (default: 8000)
  --tls-cert FILE
        Path to TLS certificate PEM file
  --tls-key FILE
        Path to TLS private key PEM file`;

const decoder = new TextDecoder();

// First, let's check if this is a standalone binary.
const isBundled = await (async () => {
    const exef = await tjs.open(tjs.exePath, 'rb');
    const exeSize = (await exef.stat()).size;

    const trailer = await findTrailer(exef, exeSize);

    if (trailer === TpkTrailer) {
        setupCookieJar();
        setupCACerts(TJS_CA_BUNDLE);
        await runTpk(exef, exeSize);

        return true;
    }

    if (trailer === Trailer) {
        const offsetBuf = new Uint8Array(Trailer.DataSize);

        await exef.read(offsetBuf, exeSize - Trailer.DataSize);

        const dw = new DataView(offsetBuf.buffer);
        const offset = dw.getUint32(0, true);
        const buf = new Uint8Array(exeSize - offset - Trailer.Size);

        await exef.read(buf, offset);
        await exef.close();

        const bytecode = tjs.engine.deserialize(buf);

        setupCACerts(TJS_CA_BUNDLE);

        core.entryName = tjs.exePath;
        await core.evalMainBytecode(bytecode);

        return true;
    }

    await exef.close();
})();

if (isBundled) {
    dispatchLoad();
} else {
    setupCookieJar();

    const options = getopts(tjs.args.slice(1), {
        alias: {
            eval: 'e',
            help: 'h',
            version: 'v'
        },
        boolean: [ 'h', 'v' ],
        // Without it, a missing option looks like an empty expression.
        default: { eval: null },
        string: [ 'e', 'tls-ca', 'preload' ],
        stopEarly: true,
        unknown: option => {
            if (![ 'memory-limit', 'stack-size', 'wasm-stack-size' ].includes(option)) {
                throw `unrecognized option: ${option}`;
            }

            return option;
        }
    });

    if (options.help) {
        console.log(help);
    } else if (options.version) {
        console.log(`v${tjs.version}`);
    } else {
        const memoryLimit = options['memory-limit'];
        const stackSize = options['stack-size'];

        if (typeof memoryLimit !== 'undefined') {
            core.setMemoryLimit(parseNumberOption(memoryLimit, 'memory-limit'));
        }

        if (typeof stackSize !== 'undefined') {
            core.setMaxStackSize(parseNumberOption(stackSize, 'stack-size'));
        }

        const wasmStackSize = options['wasm-stack-size'];

        if (typeof wasmStackSize !== 'undefined') {
            core.setWasmStackSize(parseNumberOption(wasmStackSize, 'wasm-stack-size'));
        }

        setupCACerts(options['tls-ca'] || TJS_CA_BUNDLE);

        const preloads = [ options.preload ].flat().filter(Boolean).map(p => path.resolve(p));

        if (preloads.length) {
            core.setPreloads(preloads);
        }

        // As in Node.js, the last -e counts, and what follows it is not a subcommand.
        const [ command, ...subargv ] = options.eval === null
            ? options._
            : [ 'eval', [ options.eval ].flat().at(-1) ];

        if (!command) {
            await runPreloads(preloads);

            if (tjs.stdin.isTerminal) {
                // The mistake of a line must not end the session.
                globalThis.addEventListener('error', event => {
                    event.preventDefault();
                    console.error(event.error);
                });
                core.runRepl();
            } else {
                evalStdin();
            }
        } else if (command === 'eval') {
            const [ expr ] = subargv;

            if (!expr) {
                throw helpEval;
            }

            await runPreloads(preloads);
            core.entryName = '<evalScript>';
            await core.evalScript(expr);
        } else if (command === 'run') {
            const runOpts = getopts(subargv, {
                string: [ 'import-map' ],
                stopEarly: true,
            });

            const [ filename ] = runOpts._;

            if (!filename) {
                throw helpRun;
            }

            const ext = path.extname(filename).toLowerCase();

            if (ext === '.wasm') {
                const { WASI } = await import('tjs:wasi');
                const bytes = await tjs.readFile(filename);
                const module = new WebAssembly.Module(bytes);
                const wasi = new WASI({
                    version: 'wasi_snapshot_preview1',
                    args: runOpts._,
                    preopens: {
                        '.': tjs.cwd,
                        '/': '/'
                    },
                    // As a WASI runner, mirror the guest's exit code onto our
                    // own process instead of returning it.
                    returnOnExit: false
                });
                // Old modules import wasi_unstable, and some import both.
                const instance = new WebAssembly.Instance(module, {
                    wasi_unstable: wasi.wasiImport,
                    wasi_snapshot_preview1: wasi.wasiImport,
                });

                wasi.start(instance);
            } else {
                const importMapPath = runOpts['import-map'];

                if (importMapPath) {
                    const resolvedMapPath = path.resolve(importMapPath);
                    const mapData = await tjs.readFile(resolvedMapPath);

                    core.initImportMap(decoder.decode(mapData), path.dirname(resolvedMapPath));
                }

                // Before the preloads, which may change the current directory.
                const entry = /^file:\/\//i.test(filename) ? filename : path.resolve(filename);

                await runPreloads(preloads);
                core.entryName = entry;
                await core.evalFile(entry);
                dispatchLoad();
            }
        } else if (command === 'serve') {
            const serveOpts = getopts(subargv, {
                alias: { port: 'p' },
                string: [ 'p', 'tls-cert', 'tls-key' ],
            });

            const [ filename ] = serveOpts._;

            if (!filename) {
                throw helpServe;
            }

            const port = serveOpts.port ? parseNumberOption(serveOpts.port, 'port') : 8000;
            const tlsCertPath = serveOpts['tls-cert'];
            const tlsKeyPath = serveOpts['tls-key'];

            if ((tlsCertPath && !tlsKeyPath) || (!tlsCertPath && tlsKeyPath)) {
                throw 'Both --tls-cert and --tls-key must be specified';
            }

            let tls;

            if (tlsCertPath && tlsKeyPath) {
                tls = {
                    cert: decoder.decode(await tjs.readFile(tlsCertPath)),
                    key: decoder.decode(await tjs.readFile(tlsKeyPath)),
                };
            }

            // Before the preloads, which may change the current directory.
            const entry = path.resolve(filename);

            await runPreloads(preloads);
            core.entryName = entry;

            const mod = await import(entry);
            const handler = mod.default?.fetch;

            if (typeof handler !== 'function') {
                throw 'Module must default export an object with a fetch method';
            }

            const server = tjs.serve({ fetch: handler, port, tls, websocket: mod.default.websocket });
            const scheme = tls ? 'https' : 'http';

            console.log(`Listening on ${scheme}://localhost:${server.port}/`);
        } else if (command === 'bundle') {
            const ok = await bundle(TJS_HOME, subargv);

            if (!ok) {
                throw helpBundle;
            }
        } else if (command === 'test') {
            const [ dir ] = subargv;

            runTests(dir);
        } else if (command === 'compile') {
            const [ infile, outfile ] = subargv;

            if (!infile) {
                throw help;
            }

            const infilePath = path.parse(infile);
            const data = await tjs.readFile(infile);
            const newFileName = executableName(outfile ?? infilePath.name);

            await checkOutput(newFileName, {
                inputs: [ infile, tjs.exePath ],
                isDefaultName: outfile === undefined,
                usage: 'neko compile <infile> <outfile>',
            });

            const bytecode = tjs.engine.serialize(tjs.engine.compile(data, infilePath.base));
            const exe = await tjs.readFile(tjs.exePath);
            const exeSize = exe.length;
            const newBuffer = exe.buffer.transfer(exeSize + bytecode.length + Trailer.Size);
            const newExe = new Uint8Array(newBuffer);

            newExe.set(bytecode, exeSize);
            newExe.set(new TextEncoder().encode(Trailer.Magic), exeSize + bytecode.length);

            const dw = new DataView(newBuffer, exeSize + bytecode.length + Trailer.MagicSize, Trailer.DataSize);

            dw.setUint32(0, exeSize, true);

            await writeExecutable(newFileName, newExe);
        } else if (command === 'app') {
            const [ appCommand, ...appSubargv ] = subargv;

            if (!appCommand) {
                throw helpApp;
            }

            if (appCommand === 'init') {
                await appInit();
            } else if (appCommand === 'pack') {
                const [ outfile ] = appSubargv;

                await appPack(outfile);
            } else if (appCommand === 'compile') {
                const [ outfile ] = appSubargv;

                await appCompile(outfile);
            } else {
                throw helpApp;
            }
        } else {
            throw help;
        }
    }
}

/** For a program that has run to its end, top-level await included. */
function dispatchLoad() {
    dispatchEvent(new Event('load'));
}

async function runPreloads(preloads) {
    for (const preload of preloads) {
        core.entryName = preload;
        await import(preload);
    }
}

function parseNumberOption(num, option) {
    const n = Number.parseInt(num, 10);

    if (Number.isNaN(n)) {
        throw new Error(`Invalid number ${num} for option ${option}`);
    }

    return n;
}

