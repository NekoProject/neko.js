import { runProgram } from './run-program.js';

/**
 * Runs `code` in a process that can't make a file larger than `ulimit -f 1`: 512 or 1024 bytes,
 * depending on the shell. A write across that limit takes what fits and succeeds, and the next
 * one is an EFBIG. A disk that fills up behaves like this too, with ENOSPC.
 *
 * `script` starts the process as `"$0" "$@"`, with `file` as $OUT.
 */
export function runWithFileSizeLimit(code, file, script = 'exec "$0" "$@"') {
    return runProgram([
        'sh', '-c', `trap '' XFSZ && ulimit -f 1 && ${script}`, neko.exePath, 'eval', code,
    ], { env: { OUT: file } });
}
