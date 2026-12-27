/**
 * The part of a terminal that shows what a neko:readline interface writes, to tell where the
 * cursor ends up. It never scrolls.
 */
export class Screen {
    #columns;
    #rows = [ [] ];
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
        Object.defineProperty(this.output, 'width', { value: columns });
    }

    get rows() {
        return this.#rows.map(row => Array.from(row, character => character ?? ' ').join('').trimEnd());
    }

    get cursor() {
        return { row: this.#row, column: this.#column };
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
        if (this.#wrapPending) {
            this.#moveTo(this.#row + 1, 0);
        }

        this.#rows[this.#row][this.#column] = character;

        if (this.#column === this.#columns - 1) {
            this.#wrapPending = true;
        } else {
            this.#column++;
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
