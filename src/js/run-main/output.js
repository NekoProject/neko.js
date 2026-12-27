/* global tjs */

import { findTrailer } from './trailer.js';

export function executableName(name) {
    if (navigator.userAgentData.platform === 'Windows' && !name.endsWith('.exe')) {
        return `${name}.exe`;
    }

    return name;
}

/**
 * Throws if writing `outfile` would destroy one of the `inputs` it is made from
 * or, with a name that the user did not choose, a file that is not an earlier
 * result.
 */
export async function checkOutput(outfile, { inputs, isDefaultName = false, usage }) {
    const existing = await tjs.stat(outfile).catch(() => undefined);
    const hint = `Choose another name: ${usage}`;

    if (existing?.isDirectory) {
        throw new Error(`'${outfile}' is a directory. ${hint}`);
    }

    if (!existing?.isFile) {
        return;
    }

    for (const input of inputs) {
        if (isSameFile(await tjs.stat(input), existing)) {
            throw new Error(`'${outfile}' would be overwritten, but it goes into the result. ${hint}`);
        }
    }

    if (isDefaultName && !await isStandalone(outfile, existing.size)) {
        throw new Error(`'${outfile}' already exists and is not an executable made by neko. ${hint}`);
    }
}

/**
 * Compares files and not paths, since a file can have several: through a symbolic
 * link, or with other letter case. On Windows, `ino` has 64 bits and is rounded.
 */
function isSameFile(a, b) {
    return a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtim.getTime() === b.mtim.getTime();
}

async function isStandalone(filePath, size) {
    const file = await tjs.open(filePath, 'rb');

    try {
        return await findTrailer(file, size) !== undefined;
    } finally {
        await file.close();
    }
}
