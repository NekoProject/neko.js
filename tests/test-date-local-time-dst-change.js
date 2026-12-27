import assert from 'neko:assert';
import path from 'neko:path';

// Only the hour that is skipped when the clock is set forward may be read back differently.
const helper = path.join(import.meta.dirname, 'helpers', 'date-local-time.js');

async function skippedHours(TZ) {
    const proc = neko.spawn([ neko.exePath, 'run', helper ], {
        env: TZ ? { ...neko.env, TZ } : neko.env,
        stdout: 'pipe',
    });
    const [ stdout, status ] = await Promise.all([ proc.stdout.text(), proc.wait() ]);

    assert.eq(status.exit_status, 0);

    return JSON.parse(stdout);
}

const system = await skippedHours();

assert.ok(system.skipped.length <= 1, `system time zone: ${system.skipped}`);
assert.eq(system.notFirst.length, 0, `system time zone: ${system.notFirst}`);

// Windows does not read TZ.
if (navigator.userAgentData.platform !== 'Windows') {
    for (const [ TZ, skipped ] of [
        [ 'PST8PDT,M3.2.0,M11.1.0', '2022-03-13T02:00' ],
        [ 'AEST-10AEDT,M10.1.0,M4.1.0/3', '2022-10-02T02:00' ],
        [ 'UTC0', '' ],
    ]) {
        const result = await skippedHours(TZ);

        assert.eq(result.skipped.join(), skipped, TZ);
        assert.eq(result.notFirst.join(), '', TZ);
    }
}
