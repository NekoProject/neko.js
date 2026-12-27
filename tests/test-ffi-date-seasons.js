import assert from 'neko:assert';
import FFI from 'neko:ffi';
import path from 'neko:path';

// Date and the C library agree on the local time of a date, in summer and in winter.
const isWindows = navigator.userAgentData.platform === 'Windows';

if (!isWindows && !neko.args.includes('child')) {
    for (const TZ of [ 'PST8PDT,M3.2.0,M11.1.0', 'AEST-10AEDT,M10.1.0,M4.1.0/3' ]) {
        const proc = neko.spawn([ neko.exePath, 'run', path.join(import.meta.dirname, 'test-ffi-date-seasons.js'), 'child' ], { env: { ...neko.env, TZ } });
        const status = await proc.wait();

        assert.eq(status.exit_status, 0, TZ);
    }
}

const tm = new FFI.StructType([
    'sec', 'min', 'hour', 'mday', 'mon', 'year', 'wday', 'yday', 'isdst',
].map(name => [ name, FFI.types.sint ]), 'tm');
const { symbols, close } = FFI.dlopen('c', {
    localtime: { args: [ new FFI.PointerType(FFI.types.sint64, 1) ], returns: new FFI.PointerType(tm, 1) },
});
const offsets = new Set();

for (let month = 0; month < 12; month++) {
    const date = new Date(Date.UTC(2022, month, 15, 12, 34, 56));
    const time = FFI.Pointer.createRef(FFI.types.sint64, date.getTime() / 1000);
    const c = symbols.localtime(time).deref();

    assert.eq(
        [ date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes() ].join(),
        [ c.year + 1900, c.mon, c.mday, c.hour, c.min ].join(),
        date.toISOString()
    );
    offsets.add(date.getTimezoneOffset());
}

if (neko.args.includes('child')) {
    assert.eq(offsets.size, 2, 'the time zone has daylight saving time');
}

close();
