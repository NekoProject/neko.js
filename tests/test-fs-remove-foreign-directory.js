// For a directory of someone else in a sticky one, rmdir() answers EPERM whether it is empty or not,
// and sshfs does so for every directory that is not empty. remove() has to look inside all the same.
import assert from 'neko:assert';

import { runProgram } from './helpers/run-program.js';

// Only root can become two different users, but anyone can be root in a user namespace.
const asRoot = neko.system.userInfo?.userId === 0
    ? [ 'unshare', '--mount' ]
    : [ 'unshare', '--user', '--map-auto', '--map-root-user', '--mount' ];

// The users can't reach the directory of the tests if it is in someone's home.
const setup = `
    set -e
    as() { user=$1; shift; HOME=/mnt setpriv --reuid "$user" --regid "$user" --clear-groups "$@"; }
    mount -t tmpfs -o mode=755 none /mnt
    mkdir /mnt/sticky
    chmod 1777 /mnt/sticky
    as 2000 mkdir /mnt/sticky/theirs
    as 2000 chmod 777 /mnt/sticky/theirs
    as 1000 mkdir /mnt/sticky/theirs/mine
    as 1000 touch /mnt/sticky/theirs/mine/file
`;

const program = `
    const code = await neko.remove('/mnt/sticky/theirs').then(() => 'removed', e => e.code);
    const left = await Array.fromAsync(await neko.readDir('/mnt/sticky/theirs'), entry => entry.name);

    console.log(code, left.length);
`;

if (navigator.userAgentData.platform === 'Linux') {
    const hasTwoUsers = await runProgram([ ...asRoot, 'sh', '-c', setup ])
        .then(({ status }) => status.exit_status === 0, () => false);

    if (hasTwoUsers) {
        const { stdout, stderr } = await runProgram([
            ...asRoot, 'sh', '-c', `${setup}\ncp "$1" /mnt/neko\nas 1000 /mnt/neko eval "$2"`, 'sh', neko.exePath, program
        ]);

        assert.eq(stdout, 'EPERM 0', `only the directory of the other user is left: ${stderr}`);
    }
}
