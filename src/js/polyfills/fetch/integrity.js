import { digest } from '../crypto/digest.js';

// From weak to strong.
const algorithms = [ 'sha256', 'sha384', 'sha512' ];

// The hashes that count, which are those of the strongest algorithm, and the index of that.
// It is -1 if there are none: values with an unknown algorithm are ignored.
// https://w3c.github.io/webappsec-subresource-integrity/#parse-metadata
function parseIntegrity(integrity) {
    let strongest = -1;
    let hashes = [];

    for (const item of integrity.split(/[\t\n\f\r ]+/)) {
        const [ expression ] = item.split('?');
        // All names have 6 characters. The next one should be a '-', but Node.js takes any.
        const index = algorithms.indexOf(expression.slice(0, 6).toLowerCase());

        if (index > strongest) {
            strongest = index;
            hashes = [];
        }

        if (index !== -1 && index === strongest) {
            hashes.push(expression.slice(7));
        }
    }

    return { strongest, hashes };
}

// Like Node.js, take base64url too, and hashes without their padding.
function normalizeHash(hash) {
    return hash.replace(/={1,2}$/, '').replaceAll('+', '-').replaceAll('/', '_');
}

// Throws unless the bytes have one of the hashes in the integrity option of a request.
// https://w3c.github.io/webappsec-subresource-integrity/#does-response-match-metadatalist
export async function checkIntegrity(bytes, integrity) {
    const { strongest, hashes } = parseIntegrity(integrity);

    if (strongest === -1) {
        return;
    }

    const algorithm = algorithms[strongest];
    const actual = new Uint8Array(await digest(algorithm.replace('sha', 'SHA-'), bytes));

    if (!hashes.map(normalizeHash).includes(actual.toBase64({ alphabet: 'base64url', omitPadding: true }))) {
        throw new TypeError('Network request failed: the body does not match the integrity option, ' +
            `its hash is ${algorithm}-${actual.toBase64()}`);
    }
}
