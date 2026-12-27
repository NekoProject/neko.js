import path from 'neko:path';


const caVars = [ 'NEKO_CA_BUNDLE', 'TJS_CA_BUNDLE', 'SSL_CERT_FILE', 'NODE_EXTRA_CA_CERTS', 'DENO_CERT' ];

/**
 * Runs a program without the CA settings of the environment the tests run in.
 */
export async function runProgram(args, { env, ...options } = {}) {
    const baseEnv = { ...neko.env };

    for (const name of caVars) {
        delete baseEnv[name];
    }

    const proc = neko.spawn(args, { stdout: 'pipe', stderr: 'pipe', env: { ...baseEnv, ...env }, ...options });
    const [ status, stdout, stderr ] = await Promise.all([ proc.wait(), proc.stdout.text(), proc.stderr.text() ]);

    return { status, stdout: stdout.trim(), stderr };
}

/**
 * Compiles tests/helpers/<name>.js into dir and returns the path of the executable.
 */
export async function compileHelper(name, dir) {
    const exePath = path.join(dir, navigator.userAgentData.platform === 'Windows' ? `${name}.exe` : name);
    const { status, stderr } = await runProgram([
        neko.exePath, 'compile', path.join(import.meta.dirname, `${name}.js`), exePath
    ]);

    if (status.exit_status !== 0) {
        throw new Error(`neko compile failed: ${stderr}`);
    }

    return exePath;
}
