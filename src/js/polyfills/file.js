import { getFileInfo, restoreBlob, setFileInfo, writeBlob } from './blob.js';
import { registerCloneable } from './cloneable.js';

const { now } = Date;
const { isNaN } = Number;

class File extends Blob {
    /**
     * @param {*[]} fileBits
     * @param {string} fileName
     * @param {{lastModified?: number, type?: string}} options
     */
    constructor (fileBits, fileName, options = {}) {
        if (arguments.length < 2) {
            throw new TypeError(
                `Failed to construct 'File': 2 arguments required, but only ${arguments.length} present.`
            );
        }

        super(fileBits, options);

        // Simulate WebIDL type casting for NaN value in lastModified option.
        const lastModified = options.lastModified === undefined
            ? now()
            : Number(options.lastModified);

        setFileInfo(this, {
            name: String(fileName),
            lastModified: isNaN(lastModified) ? 0 : lastModified,
        });
    }

    get name () {
        return getFileInfo(this).name;
    }

    get lastModified () {
        return getFileInfo(this).lastModified;
    }

    get [Symbol.toStringTag] () {
        return 'File';
    }
}

registerCloneable(object => getFileInfo(object) && writeBlob(object), data => restoreBlob(data, File));

Object.defineProperty(globalThis, 'File', {
    enumerable: true,
    configurable: true,
    writable: true,
    value: File
});
