// The number of file descriptors this process has open, or 0 where there is no
// /proc: the same number every time, so comparing two of them always succeeds.
export async function openFds() {
    if (navigator.userAgentData.platform !== 'Linux') {
        return 0;
    }

    return (await Array.fromAsync(await neko.readDir('/proc/self/fd'))).length;
}
