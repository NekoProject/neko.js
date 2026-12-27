/**
 * Trailer for standalone binaries. When some code gets bundled with the tjs
 * executable we add a 12 byte trailer. The first 8 bytes are the magic
 * string that helps us understand this is a standalone binary, and the
 * remaining 4 are the offset (from the beginning of the binary) where the
 * bundled data is located.
 *
 * The offset is stored as a 32bit little-endian number.
 */
export const Trailer = {
    Magic: 'tx1k1.js',
    MagicSize: 8,
    DataSize: 4,
    Size: 12
};

/**
 * TPK trailer for bundled app packages.
 *
 * Binary layout (appended to the tjs executable):
 *   [Build UUID - 32 bytes, ASCII string without dashes]
 *   [SHA-256 of ZIP data - 32 bytes]
 *   [ZIP data - N bytes]
 *   [ZIP data size - 8 bytes, little-endian uint64]
 *   [Magic - 4 bytes: "TPK\0"]
 */
export const TpkTrailer = {
    Magic: 'TPK\0',
    MagicSize: 4,
    ZipSizeFieldSize: 8,
    HashSize: 32,
    UuidSize: 32,
    // Size of the fixed trailer (magic + zip size field)
    FixedSize: 12,
};

/**
 * Returns the trailer that `file` ends with, or undefined if it is not a
 * standalone executable.
 */
export async function findTrailer(file, size) {
    if (size < Trailer.Size) {
        return undefined;
    }

    const decoder = new TextDecoder();
    const end = new Uint8Array(Trailer.Size);

    await file.read(end, size - Trailer.Size);

    if (decoder.decode(end.subarray(-TpkTrailer.MagicSize)) === TpkTrailer.Magic) {
        return TpkTrailer;
    }

    if (decoder.decode(end.subarray(0, Trailer.MagicSize)) === Trailer.Magic) {
        return Trailer;
    }

    return undefined;
}
