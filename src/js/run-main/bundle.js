/* global tjs */

import { UntarStream } from '@jsr/std__tar/untar-stream';
import path from 'tjs:path';

import pkgJson from '../../../package.json' with { type: 'json' };

const ESBUILD_VERSION = pkgJson['dependencies']['esbuild'];


async function getPackageInfo() {
    const ua = navigator.userAgentData;
    const { architecture, bitness } = await ua.getHighEntropyValues([
        'architecture',
        'bitness',
    ]);

    const platformMap = { macOS: 'darwin', Linux: 'linux', Windows: 'win32' };
    const archMap = { 'arm-64': 'arm64', 'x86-64': 'x64', 'x86-32': 'ia32' };

    const esPlatform = platformMap[ua.platform];
    const esArch = archMap[`${architecture}-${bitness}`];

    if (!esPlatform || !esArch) {
        throw new Error(
            `Unsupported platform/arch: ${ua.platform} ${architecture} ${bitness}`,
        );
    }

    return {
        packageName: `@esbuild/${esPlatform}-${esArch}`,
        isWindows: ua.platform === 'Windows',
    };
}


async function isFile(filePath) {
    try {
        const st = await tjs.stat(filePath);

        return st.isFile;
    } catch (_) {
        return false;
    }
}


async function downloadEsbuild(destDir) {
    const info = await getPackageInfo();
    const binaryName = info.isWindows ? 'esbuild.exe' : 'esbuild';
    const tarPath = info.isWindows ? 'esbuild.exe' : 'bin/esbuild';
    const destPath = path.join(destDir, binaryName);

    const scope = info.packageName.split('/');
    const tarballUrl =
        `https://registry.npmjs.org/${info.packageName}/-/${scope[1]}-${ESBUILD_VERSION}.tgz`;

    console.log(`Downloading esbuild v${ESBUILD_VERSION}...`);

    const res = await fetch(tarballUrl);

    if (!res.ok) {
        throw new Error(`Download failed: ${res.status} ${res.statusText}`);
    }

    const entries = res.body
        .pipeThrough(new DecompressionStream('gzip'))
        .pipeThrough(new UntarStream());

    let found = false;

    for await (const entry of entries) {
        if (entry.path.endsWith(tarPath) && entry.readable) {
            // Other processes use destPath as soon as it exists, so it can only
            // appear there once it is complete, executable and no longer open.
            const fh = await tjs.makeTempFile(`${destPath}.XXXXXX`);
            const tmpPath = fh.path;

            try {
                await entry.readable.pipeTo(fh.writable);

                if (!info.isWindows) {
                    await tjs.chmod(tmpPath, 0o755);
                }

                await tjs.rename(tmpPath, destPath);
            } catch (e) {
                await tjs.remove(tmpPath);

                // Windows can't replace an executable that is running. Then
                // another process has installed this same version already.
                if (!await isFile(destPath)) {
                    throw e;
                }
            }

            found = true;
            break;
        } else if (entry.readable) {
            await entry.readable.cancel();
        }
    }

    if (!found) {
        throw new Error('Could not find esbuild binary inside the tarball');
    }

    return destPath;
}


async function ensureEsbuild(tjsHome) {
    const info = await getPackageInfo();
    const binaryName = info.isWindows ? 'esbuild.exe' : 'esbuild';
    const esbuildDir = path.join(tjsHome, 'esbuild', ESBUILD_VERSION);
    const esbuildPath = path.join(esbuildDir, binaryName);

    if (await isFile(esbuildPath)) {
        return esbuildPath;
    }

    await tjs.makeDir(esbuildDir, { recursive: true });

    return await downloadEsbuild(esbuildDir);
}


async function runEsbuild(esbuildPath, infile, outfile, minify, extraArgs) {
    const args = [
        esbuildPath,
        infile,
        '--bundle',
        `--outfile=${outfile}`,
        '--external:neko:*',
        '--external:tjs:*',
        '--target=esnext',
        '--platform=neutral',
        '--format=esm',
        '--main-fields=main,module',
    ];

    if (minify) {
        args.push('--minify', '--keep-names');
    }

    if (extraArgs.length > 0) {
        args.push(...extraArgs);
    }

    const proc = tjs.spawn(args, {
        stdout: 'inherit',
        stderr: 'inherit',
    });
    const status = await proc.wait();

    if (status.term_signal !== null) {
        throw new Error(`esbuild was terminated by ${status.term_signal}`);
    }

    if (status.exit_status !== 0) {
        throw new Error(`esbuild exited with code ${status.exit_status}`);
    }
}


export async function bundle(tjsHome, args) {
    const opts = {
        infile: undefined,
        outfile: undefined,
        minify: false,
        extraArgs: [],
    };

    for (let i = 0; i < args.length; i++) {
        const arg = args[i];

        if (arg === '--minify' || arg === '-m') {
            opts.minify = true;
        } else if (arg.startsWith('-')) {
            opts.extraArgs.push(arg);
        } else if (!opts.infile) {
            opts.infile = arg;
        } else if (!opts.outfile) {
            opts.outfile = arg;
        }
    }

    if (!opts.infile) {
        return false;
    }

    if (!opts.outfile) {
        const parsed = path.parse(opts.infile);

        opts.outfile = path.join(parsed.dir, `${parsed.name}.bundle.js`);
    }

    const esbuildPath = await ensureEsbuild(tjsHome);

    await runEsbuild(esbuildPath, opts.infile, opts.outfile, opts.minify, opts.extraArgs);

    return true;
}
