import path from 'neko:path';

/**
 * Has a server set the cookies, a list of Set-Cookie headers, in a new process with the given
 * variables. Returns the names of those that a later request has, sorted.
 */
export async function keptCookies(cookies, env = {}) {
    const home = await neko.makeTempDir(path.join(neko.tmpDir, 'neko-cookies-XXXXXX'));

    try {
        const proc = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'cookie-expires.js') ], {
            env: { ...neko.env, NEKO_HOME: home, COOKIES: JSON.stringify(cookies), ...env },
            stdout: 'pipe',
        });

        return (await Promise.all([ proc.stdout.text(), proc.wait() ]))[0].trim();
    } finally {
        await neko.remove(home, { recursive: true });
    }
}
