/**
 * Start a child that leaves a process running in the background and exits. Not on Windows: there is no
 * `sh`, and processes started by neko end together with the one that started them.
 * @param {string} code What the background process evaluates. It inherits stdin, stdout and stderr.
 * @param {object} options Options of `neko.spawn()`.
 * @returns {object} The child.
 */
export function spawnBackground(code, options) {
    // Without a redirection, the shell gives a process in the background an empty stdin.
    return neko.spawn([ 'sh', '-c', '{ "$0" eval "$1" <&3 & } 3<&0', neko.exePath, code ], options);
}
