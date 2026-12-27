// East Asian wide and fullwidth characters, from EastAsianWidth.txt of Unicode 16. Ranges include
// unassigned characters. \p{Emoji_Presentation} has the wide characters that are not listed.
const wide = new RegExp('[\\p{Emoji_Presentation}' +
    '\\u{1100}-\\u{115f}\\u{2329}-\\u{232a}\\u{2630}-\\u{2637}\\u{268a}-\\u{268f}' +
    '\\u{2e80}-\\u{303e}\\u{3041}-\\u{3247}\\u{3250}-\\u{a4c6}\\u{a960}-\\u{a97c}' +
    '\\u{ac00}-\\u{d7a3}\\u{f900}-\\u{faff}\\u{fe10}-\\u{fe19}\\u{fe30}-\\u{fe6b}' +
    '\\u{ff01}-\\u{ff60}\\u{ffe0}-\\u{ffe6}\\u{16fe0}-\\u{1b2fb}\\u{1d300}-\\u{1d376}' +
    '\\u{1f200}-\\u{1f265}\\u{20000}-\\u{3fffd}]', 'u');

// Marks and format characters, and the vowels and finals that a Hangul syllable is completed with.
const zeroWidth = new RegExp('[\\p{Cc}\\p{Cf}\\p{Me}\\p{Mn}\\u{1160}-\\u{11ff}\\u{d7b0}-\\u{d7fb}]', 'u');

// A flag is two of them, and as wide as another emoji.
const regionalIndicator = /[\u{1f1e6}-\u{1f1ff}]/u;

/**
 * Returns the columns that a character takes on a terminal. Characters that are combined into one
 * emoji are counted separately, as Node.js does, because terminals differ there.
 */
export function characterWidth(character) {
    const code = character.codePointAt(0);

    if (code >= 0x20 && code < 0x7f || code >= 0xa0 && code < 0x300) {
        return 1;
    }

    if (zeroWidth.test(character)) {
        return 0;
    }

    return wide.test(character) && !regionalIndicator.test(character) ? 2 : 1;
}

export function textWidth(text) {
    let width = 0;

    for (const character of text) {
        width += characterWidth(character);
    }

    return width;
}
