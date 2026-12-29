// `text` in a Blob that is inside of `depth` other ones. A Blob takes the parts of a small
// one instead of nesting it, so each of them also gets 64 parts of one space, before or
// after what it contains.
export const PADDING = 64;

export function nestedBlob(text, depth, { before = false, type = '' } = {}) {
    const padding = new Blob(Array(PADDING).fill(' '));
    let blob = new Blob([ text ]);

    for (let i = 0; i < depth; i++) {
        blob = new Blob(before ? [ padding, blob ] : [ blob, padding ], { type });
    }

    return blob;
}
