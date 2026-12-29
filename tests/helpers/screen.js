// Independent of the table in neko:readline, and enough for the tests.
const wide = /[\p{Script=Han}\p{Script=Hiragana}\p{Emoji_Presentation}\uff01-\uff60]/u;
const combining = /[\p{Mn}\u200d]/u;

/**
 * The part of a terminal that shows what a neko:readline interface writes, to tell where the
 * cursor ends up. It never scrolls.
 */
export class Screen {
    #columns;
    #rows = [ [] ];
    // The rows that continue the one above, because it was full.
    #continued = new Set();
    #row = 0;
    #column = 0;
    // Whether the last column was written. Only the next character moves to the next row then.
    #wrapPending = false;

    /** What to pass as the output of the interface. */
    output;

    constructor(columns) {
        const decoder = new TextDecoder();

        this.#columns = columns;
        this.output = new WritableStream({
            write: chunk => this.#write(decoder.decode(chunk, { stream: true })),
        });
        Object.defineProperty(this.output, 'width', { get: () => this.#columns });
    }

    /**
     * Returns what a terminal shows after text was written, and where the next character goes.
     */
    static layout(columns, text) {
        const screen = new Screen(columns);

        screen.#write(text);

        if (screen.#wrapPending) {
            screen.#moveTo(screen.#row + 1, 0);
        }

        return { rows: screen.rows, cursor: screen.cursor };
    }

    get rows() {
        return this.#rows.map(row => Array.from(row, character => character ?? ' ').join('').trimEnd());
    }

    get cursor() {
        return { row: this.#row, column: this.#column };
    }

    /**
     * Changes the width and wraps the rows again, as tmux and most other terminals do. The cursor
     * stays on its character.
     */
    resize(columns) {
        const rows = [];
        let cursor;

        this.#rows.forEach((row, i) => {
            if (!this.#continued.has(i)) {
                rows.push([]);
            }

            if (i === this.#row) {
                cursor = { line: rows.length - 1, index: rows.at(-1).length + this.#column + this.#wrapPending };
            }

            rows.at(-1).push(...row);
        });

        this.#columns = columns;
        this.#rows = [];
        this.#continued.clear();

        rows.forEach((cells, line) => {
            this.#rows.push([]);

            cells.forEach((cell, index) => {
                // The second column of a wide character is an empty string.
                const width = cells[index + 1] === '' ? 2 : 1;

                if (cell !== '' && this.#rows.at(-1).length + width > columns) {
                    this.#continued.add(this.#rows.length);
                    this.#rows.push([]);
                }

                if (cursor.line === line && cursor.index === index) {
                    this.#row = this.#rows.length - 1;
                    this.#column = this.#rows.at(-1).length;
                    this.#wrapPending = false;
                }

                this.#rows.at(-1).push(cell);
            });

            if (cursor.line === line && cursor.index >= cells.length) {
                const column = this.#rows.at(-1).length + cursor.index - cells.length;

                this.#row = this.#rows.length - 1;
                this.#column = Math.min(column, columns - 1);
                this.#wrapPending = column >= columns;
            }
        });
    }

    #moveTo(row, column) {
        this.#row = Math.max(0, row);
        this.#column = Math.max(0, Math.min(column, this.#columns - 1));
        this.#wrapPending = false;

        while (this.#rows.length <= this.#row) {
            this.#rows.push([]);
        }
    }

    #put(character) {
        const width = wide.test(character) ? 2 : 1;
        const row = this.#rows[this.#row];

        if (combining.test(character)) {
            // The second column of a wide character is an empty string.
            const column = row.findLastIndex((cell, i) => cell && (i < this.#column || this.#wrapPending));

            row[column] += character;

            return;
        }

        // A wide character leaves the last column as it is if it doesn't fit.
        if (this.#wrapPending || this.#column + width > this.#columns) {
            this.#moveTo(this.#row + 1, 0);
            this.#continued.add(this.#row);
        }

        this.#rows[this.#row].splice(this.#column, width, character, ...Array(width - 1).fill(''));

        if (this.#column + width === this.#columns) {
            this.#column = this.#columns - 1;
            this.#wrapPending = true;
        } else {
            this.#column += width;
        }
    }

    #write(text) {
        // eslint-disable-next-line no-control-regex
        for (const [ part, count, command ] of text.matchAll(/\x1b\[(\d*)([A-Za-z])|[^]/gu)) {
            const n = Number(count || 1);

            if (command === 'A') {
                this.#moveTo(this.#row - n, this.#column);
            } else if (command === 'B') {
                this.#moveTo(this.#row + n, this.#column);
            } else if (command === 'C') {
                this.#moveTo(this.#row, this.#column + n);
            } else if (command === 'D') {
                this.#moveTo(this.#row, this.#column - n);
            } else if (command === 'J') {
                if (this.#row === 0 && this.#column === 0) {
                    throw new Error('tmux would keep the erased rows in its history');
                }

                for (const row of this.#continued) {
                    if (row > this.#row || (row === this.#row && this.#column === 0)) {
                        this.#continued.delete(row);
                    }
                }

                this.#rows.length = this.#row + 1;
                this.#rows[this.#row].length = Math.min(this.#rows[this.#row].length, this.#column);
            } else if (command === 'm') {
                // Colors don't take up space.
            } else if (command || part === '\x1b') {
                throw new Error(`unexpected sequence ${JSON.stringify(part)}`);
            } else if (part === '\n') {
                this.#moveTo(this.#row + 1, 0);
            } else if (part === '\r') {
                this.#moveTo(this.#row, 0);
            } else if (part === '\b') {
                this.#moveTo(this.#row, this.#column - 1);
            } else {
                this.#put(part);
            }
        }
    }
}
