import assert from 'neko:assert';

// The next double below a power of two is closer than the next one above, so the shortest digits
// that give the same number are not always the nearest ones with that many digits.
assert.eq(String(2 ** -140), '7.174648137343064e-43');
assert.eq(String(-(2 ** -24)), '-5.960464477539063e-8');
assert.eq(String(2 ** 89), '6.189700196426902e+26');
assert.eq(String(2 ** 149), '7.1362384635298e+44', 'zeros at the end are left out');
assert.eq(JSON.stringify([ 2 ** -44 ]), '[5.684341886080802e-14]');
assert.eq((2 ** -24).toExponential(), '5.960464477539063e-8');
assert.eq((0.5).toString(3), '0.1111111111111111111111111111111112');

// Both of these have symmetric neighbours.
assert.eq(String(2 ** -1074), '5e-324');
assert.eq(String(2 ** -1022), '2.2250738585072014e-308');

function fewestDigits(x) {
    for (let digits = 1; ; digits++) {
        const [ mantissa, exponent ] = x.toExponential(digits - 1).split('e');
        const nearest = BigInt(mantissa.replace('.', ''));

        for (const candidate of [ nearest, nearest + 1n ]) {
            if (Number(`${candidate}e${exponent - digits + 1}`) === x) {
                return digits;
            }
        }
    }
}

const wrong = [];

for (let e = -1074; e <= 1023; e++) {
    const x = 2 ** e;
    const digits = x.toExponential().split('e')[0].replace('.', '').length;

    if (digits !== fewestDigits(x) || Number(String(x)) !== x) {
        wrong.push(`2 ** ${e}: ${x}`);
    }
}

assert.eq(wrong.join(', '), '');
