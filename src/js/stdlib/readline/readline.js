/* global tjs */

import core from 'tjs:internal/core';

import { c } from './color.js';
import { characterWidth, textWidth } from './width.js';

// --- Utility functions ---

function ucsLength(str) {
    let len = 0;
    const strLen = str.length;

    for (let i = 0; i < strLen; i++) {
        const cp = str.charCodeAt(i);

        if (cp < 0xdc00 || cp >= 0xe000) {
            len++;
        }
    }

    return len;
}

function isTrailingSurrogate(ch) {
    if (typeof ch !== 'string') {
        return false;
    }

    const d = ch.codePointAt(0);

    return d >= 0xdc00 && d < 0xe000;
}

function isWord(ch) {
    return typeof ch === 'string' &&
        ((ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') ||
         (ch >= '0' && ch <= '9') || ch === '_' || ch === '$');
}

function isMark(line, index) {
    return index < line.length && characterWidth(String.fromCodePoint(line.codePointAt(index))) === 0;
}

const TAB_SIZE = 8;

/**
 * Returns where the cursor is after text was written at a position of the terminal. The column is
 * the width if a row is full, because the terminal only continues on the next row when it gets
 * another character.
 */
function advance({ row, column }, text, width) {
    for (const character of text) {
        if (character === '\n') {
            row++;
            column = 0;
        } else if (character === '\t') {
            column = Math.max(column, Math.min(column - column % TAB_SIZE + TAB_SIZE, width - 1));
        } else {
            const columns = characterWidth(character);

            if (column + columns > width) {
                row++;
                column = 0;
            }

            column += columns;
        }
    }

    return { row, column };
}

// Return codes from key handlers.
const ACCEPT = -1;
const ABORT = -2;
const EOF = -3;

// --- ReadlineInterface ---

class ReadlineInterface {
    #input;
    #output;
    #reader;
    #writer;
    #encoder = new TextEncoder();
    #terminal;
    #closed = false;
    #inputEnded = false;
    #inputFailure = null;
    #interrupted = false;
    #line = '';
    #cursor = 0;
    #historyArr = [];
    #historyIndex = 0;
    #historyDraft = '';
    #pending = null;
    #lineQueue = [];
    #lastLine = '';
    #lastCursorPos = 0;
    // Of the cursor on the terminal. The prompt starts in row 0.
    #position = { row: 0, column: 0 };
    // What is before the line, from row 0 on: usually the prompt.
    #beforeLine = '';
    // Where the line starts, after the prompt.
    #lineStart = { row: 0, column: 0 };
    #termWidth = 80;
    #onResize = () => this.#followWidth();
    #killRing = [];
    #killRingIndex = 0;
    #yankLen = 0;
    #undoStack = [];
    #redoStack = [];
    #searchMode = false;
    #searchDirection = -1;
    #searchQuery = '';
    #searchMatchIndex = -1;
    #searchFailing = false;
    #searchSavedLine = '';
    #searchSavedCursor = 0;
    #utf8State = 0;
    #utf8Val = 0;
    #escState = 0;
    #escKeys = '';
    #thisFun = null;
    #lastFun = null;
    #multilineEnabled;
    #multilineBuffer = '';
    #prompt;
    #historySize;
    #completer;
    #colorize;
    #onInterrupt;
    #prompted = false;

    constructor(options = {}) {
        core.markUncloneable(this);

        const {
            input,
            output,
            prompt = '> ',
            historySize = 100,
            terminal,
            completer = null,
            colorize = null,
            multiline = false,
            onInterrupt = null,
        } = options;

        if (!input) {
            throw new TypeError('input is required');
        }

        if (!output) {
            throw new TypeError('output is required');
        }

        this.#input = input;
        this.#output = output;
        this.#reader = input.getReader();
        this.#writer = output.getWriter();

        if (terminal !== undefined) {
            this.#terminal = terminal;
        } else {
            this.#terminal = typeof input.isTerminal === 'boolean' ? input.isTerminal : false;
        }

        this.#prompt = prompt;
        this.#historySize = historySize;
        this.#completer = completer;
        this.#colorize = colorize;
        this.#multilineEnabled = multiline;
        this.#onInterrupt = onInterrupt;

        if (this.#terminal) {
            this.#followWidth();
            tjs.addSignalListener('SIGWINCH', this.#onResize);
        }

        this.#startReadLoop();
    }

    // --- Public getters/setters ---

    get line() {
        return this.#line;
    }

    get cursor() {
        return this.#cursor;
    }

    get history() {
        return this.#historyArr;
    }

    set history(arr) {
        this.#historyArr = arr;
        this.#historyIndex = arr.length;
    }

    get multiline() {
        return this.#multilineEnabled;
    }

    set multiline(val) {
        this.#multilineEnabled = !!val;
    }

    // --- Public methods ---

    addHistoryEntry(str) {
        if (this.#historySize === 0) {
            return;
        }

        str = str.trimEnd();

        if (!str) {
            return;
        }

        if (this.#historyArr.length && this.#historyArr[this.#historyArr.length - 1] === str) {
            return;
        }

        this.#historyArr.push(str);

        if (this.#historySize > 0 && this.#historyArr.length > this.#historySize) {
            this.#historyArr = this.#historyArr.slice(-this.#historySize);
        }

        this.#historyIndex = this.#historyArr.length;
    }

    write(text) {
        if (this.#closed) {
            return;
        }

        text = String(text);
        this.#puts(text);

        if (this.#terminal) {
            this.#follow(text);
        }
    }

    writeAbove(text) {
        text = String(text);

        if (!text.endsWith('\n')) {
            text += '\n';
        }

        if (!this.#prompted) {
            this.write(text);

            return;
        }

        const beforeLine = this.#beforeLine;

        this.clearLine();
        this.write(text);
        this.#printPrompt(beforeLine);
        this.#update();
    }

    clearLine() {
        if (!this.#terminal) {
            return;
        }

        // The prompt and the line can take several rows.
        if (this.#prompted) {
            this.#moveTo({ row: 0, column: 0 });
        }

        this.#startLine();
        this.#puts(`\r${this.#eraseRest}`);
    }

    moveCursor(dx) {
        if (!this.#terminal) {
            return;
        }

        const { row, column } = this.#position;
        const offset = Math.max(0, row * this.#termWidth + column + dx);

        this.#moveTo({ row: Math.floor(offset / this.#termWidth), column: offset % this.#termWidth });
    }

    async question(prompt) {
        const saved = this.#prompt;

        this.#prompt = prompt;

        try {
            const answer = await this.readline();

            if (answer === null && this.#interrupted) {
                throw new DOMException('Aborted with Ctrl+C', 'AbortError');
            }

            return answer;
        } finally {
            this.#prompt = saved;
        }
    }

    close() {
        if (this.#closed) {
            return;
        }

        this.#closed = true;
        this.#endInput();

        try {
            this.#writer.releaseLock();
        } catch {
            // Ignore.
        }
    }

    [Symbol.dispose]() {
        this.close();
    }

    async readline() {
        if (this.#lineQueue.length > 0) {
            return this.#lineQueue.shift();
        }

        if (this.#inputFailure && !this.#closed) {
            throw this.#inputFailure.reason;
        }

        if (this.#inputEnded) {
            return null;
        }

        if (this.#terminal) {
            this.#followWidth();
            this.#printPrompt();
            this.#prompted = true;
            this.#update();
        } else {
            this.#puts(this.#prompt);
        }

        this.#pending = Promise.withResolvers();

        return this.#pending.promise;
    }

    [Symbol.asyncIterator]() {
        return {
            next: async () => {
                const line = await this.readline();

                if (line === null) {
                    return { value: undefined, done: true };
                }

                return { value: line, done: false };
            }
        };
    }

    // --- Private: Output helpers ---

    #puts(str) {
        this.#writer.write(this.#encoder.encode(str));
    }

    #printCsi(n, code) {
        this.#puts('\x1b[' + (n !== 1 ? n : '') + code);
    }

    #moveTo({ row, column }) {
        const rows = row - this.#position.row;
        // The cursor is still on the last column when the row is full.
        const columns = column - Math.min(this.#position.column, this.#termWidth - 1);

        if (rows !== 0) {
            this.#printCsi(Math.abs(rows), rows < 0 ? 'A' : 'B');
        }

        if (columns !== 0) {
            this.#printCsi(Math.abs(columns), columns < 0 ? 'D' : 'C');
        }

        this.#position = { row, column };
    }

    // Writes text, which can have styles that don't take up space.
    #print(text, styled = text) {
        this.#position = advance(this.#position, text, this.#termWidth);

        // Makes the terminal continue on the next row, so the cursor can be there.
        if (this.#position.column === this.#termWidth) {
            styled += ' \x08';
            this.#position = { row: this.#position.row + 1, column: 0 };
        }

        this.#puts(styled);
    }

    // Erases what is at the cursor and after it.
    get #eraseRest() {
        // Not from the first column. That would also make the row above end there, so terminals no
        // longer join the two when they get wider. And in the top left corner, tmux takes it for
        // clearing the screen and keeps the old rows in its history.
        return this.#position.column === 0 ? ' \x1b[J\x08' : '\x1b[J';
    }

    // --- Private: Display ---

    #startLine() {
        this.#position = { row: 0, column: 0 };
        this.#beforeLine = '';
        this.#lineStart = this.#position;
        this.#lastLine = '';
        this.#lastCursorPos = 0;
    }

    // Continues below the line. The cursor may be in the middle of it, and rows may follow.
    #leaveLine() {
        if (this.#prompted) {
            this.#moveTo(this.#positionOf(this.#lastLine.length));
        }

        this.#puts('\n');
        this.#startLine();
    }

    // Keeps the position when the program writes something itself. Unless a line is on the
    // terminal, the next one starts there.
    #follow(text) {
        if (this.#lastLine === '') {
            const lastRow = text.substring(text.lastIndexOf('\n') + 1);

            if (lastRow !== text) {
                this.#startLine();
            }

            text = lastRow;
            this.#beforeLine += text;
        }

        this.#position = advance(this.#position, c.strip(text), this.#termWidth);

        if (this.#lastLine === '') {
            this.#lineStart = this.#position;
        }
    }

    // Returns where the cursor has to be for an index of the line on the terminal.
    #positionOf(index) {
        const line = this.#lastLine;
        const { row, column } = index < this.#lastCursorPos
            ? advance(this.#lineStart, line.substring(0, index), this.#termWidth)
            : advance(this.#position, line.substring(this.#lastCursorPos, index), this.#termWidth);

        return column === this.#termWidth ? { row: row + 1, column: 0 } : { row, column };
    }

    // Draws the line again if the terminal has another width than before.
    #followWidth() {
        let width;

        try {
            width = this.#output.width || 80;
        } catch {
            // Not a terminal, or no longer.
            return;
        }

        if (width === this.#termWidth) {
            return;
        }

        const start = { row: 0, column: 0 };
        const beforeLine = this.#beforeLine;
        const before = c.strip(beforeLine);
        const line = this.#lastLine;
        const fillsRow = text => advance(start, before + text, this.#termWidth).column === this.#termWidth;
        let cursor = this.#lastCursorPos;

        // After a full row the cursor is in the next one, which is already behind a line break.
        if (line[cursor] === '\n' && fillsRow(line.substring(0, cursor))) {
            cursor++;
        }

        // #print() writes a space after text that ends with a full row.
        const [ next = '' ] = line.substring(cursor) + (fillsRow(line) ? ' ' : '');

        // Most terminals wrap their rows again for the new width. The cursor stays on its character,
        // or after the last one, also if the row is full.
        this.#lineStart = advance(start, before, width);
        this.#position = advance(this.#lineStart, line.substring(0, cursor), width);
        this.#termWidth = width;

        if (next && next !== '\n' && advance(this.#position, next, width).row > this.#position.row) {
            this.#position = { row: this.#position.row + 1, column: 0 };
        }

        if (this.#prompted) {
            this.clearLine();
            this.#printPrompt(beforeLine);
            this.#update();
        }
    }

    #colorizeLine(line) {
        const tokens = this.#colorize?.(line);

        if (!Array.isArray(tokens)) {
            return line;
        }

        return tokens.map(({ text, style }) => style ? `${style}${text}\x1b[0m` : text).join('');
    }

    #update() {
        const line = this.#line;

        if (line !== this.#lastLine) {
            // Without colors, what is before the cursor can stay if it is the same. A mark after the
            // cursor belongs to the character before it, though.
            if (this.#colorize || !line.startsWith(this.#lastLine.substring(0, this.#lastCursorPos)) ||
                isMark(line, this.#lastCursorPos) || isMark(this.#lastLine, this.#lastCursorPos)) {
                this.#moveTo(this.#lineStart);
                this.#lastCursorPos = 0;
            }

            const text = line.substring(this.#lastCursorPos);

            // Erases before writing, because a wide character that doesn't fit into a row skips its
            // last column.
            this.#print(text, `${this.#eraseRest}${this.#colorizeLine(text)}`);
            this.#lastLine = line;
            this.#lastCursorPos = line.length;
        }

        if (this.#cursor !== this.#lastCursorPos) {
            this.#moveTo(this.#positionOf(this.#cursor));
            this.#lastCursorPos = this.#cursor;
        }
    }

    #printPrompt(prompt = this.#prompt) {
        this.#startLine();
        this.#beforeLine = prompt;
        this.#print(c.strip(prompt), prompt);
        this.#lineStart = this.#position;
    }

    // --- Private: Editing ---

    #insert(str, skipUndo) {
        if (str) {
            if (!skipUndo) {
                this.#saveUndo();
            }

            this.#line = this.#line.substring(0, this.#cursor) + str + this.#line.substring(this.#cursor);
            this.#cursor += str.length;
        }
    }

    #skipWordForward(pos) {
        while (pos < this.#line.length && !isWord(this.#line.charAt(pos))) {
            pos++;
        }

        while (pos < this.#line.length && isWord(this.#line.charAt(pos))) {
            pos++;
        }

        return pos;
    }

    #skipWordBackward(pos) {
        while (pos > 0 && !isWord(this.#line.charAt(pos - 1))) {
            pos--;
        }

        while (pos > 0 && isWord(this.#line.charAt(pos - 1))) {
            pos--;
        }

        return pos;
    }

    #skipCharForward(pos) {
        do {
            pos++;
        } while (isTrailingSurrogate(this.#line.charAt(pos)));

        return pos;
    }

    #skipCharBackward(pos) {
        do {
            pos--;
        } while (isTrailingSurrogate(this.#line.charAt(pos)));

        return pos;
    }

    #deleteCharDir(dir) {
        const start = dir < 0 ? this.#skipCharBackward(this.#cursor) : this.#cursor;
        const end = this.#skipCharForward(start);

        if (start >= 0 && start < this.#line.length) {
            if (this.#lastFun === 'killRegion') {
                this.#killRegion(start, end, dir);
            } else {
                this.#saveUndo();
                this.#line = this.#line.substring(0, start) + this.#line.substring(end);
                this.#cursor = start;
            }
        }
    }

    #saveUndo() {
        this.#undoStack.push({ line: this.#line, cursor: this.#cursor });
        this.#redoStack.length = 0;
    }

    // For the next line. Undo must not bring back what was in this one.
    #resetLine() {
        this.#line = '';
        this.#cursor = 0;
        this.#undoStack.length = 0;
        this.#redoStack.length = 0;
    }

    #killRegion(start, end, dir) {
        this.#saveUndo();

        const s = this.#line.substring(start, end);

        if (this.#lastFun !== 'killRegion') {
            this.#killRing.push(s);

            if (this.#killRing.length > 32) {
                this.#killRing.shift();
            }
        } else if (dir < 0) {
            this.#killRing[this.#killRing.length - 1] = s + this.#killRing[this.#killRing.length - 1];
        } else {
            this.#killRing[this.#killRing.length - 1] = this.#killRing[this.#killRing.length - 1] + s;
        }

        this.#killRingIndex = this.#killRing.length - 1;
        this.#line = this.#line.substring(0, start) + this.#line.substring(end);

        if (this.#cursor > end) {
            this.#cursor -= end - start;
        } else if (this.#cursor > start) {
            this.#cursor = start;
        }

        this.#thisFun = 'killRegion';
    }

    #clampCursor() {
        if (this.#cursor < 0) {
            this.#cursor = 0;
        } else if (this.#cursor > this.#line.length) {
            this.#cursor = this.#line.length;
        }
    }

    // --- Private: Tab completion ---

    async #doCompletion() {
        if (!this.#completer) {
            return;
        }

        let result;

        try {
            result = await this.#completer(this.#line, this.#cursor);
        } catch {
            return;
        }

        if (!result || !result.completions || !result.completions.length) {
            return;
        }

        const tab = result.completions;
        const s = result.substring || '';

        // Find common prefix among all completions.
        let len = tab[0].length;

        for (let i = 1; i < tab.length; i++) {
            for (let j = 0; j < len; j++) {
                if (tab[i][j] !== tab[0][j]) {
                    len = j;

                    break;
                }
            }
        }

        // Different emoji can start with the same half.
        if (isTrailingSurrogate(tab[0][len])) {
            len--;
        }

        // Insert the common part beyond what's already typed. All at once, so undo removes all of it.
        this.#insert(tab[0].slice(s.length, len));

        // If double-tab and multiple completions, display them.
        if (this.#lastFun === 'completion' && tab.length >= 2) {
            let maxWidth = 0;

            for (let m = 0; m < tab.length; m++) {
                maxWidth = Math.max(maxWidth, textWidth(tab[m]));
            }

            maxWidth += 2;

            const nCols = Math.max(1, Math.floor((this.#termWidth + 1) / maxWidth));
            const nRows = Math.ceil(tab.length / nCols);

            this.#leaveLine();

            for (let row = 0; row < nRows; row++) {
                for (let col = 0; col < nCols; col++) {
                    const idx = col * nRows + row;

                    if (idx >= tab.length) {
                        break;
                    }

                    let entry = tab[idx];

                    if (col !== nCols - 1) {
                        entry += ' '.repeat(maxWidth - textWidth(entry));
                    }

                    this.#puts(entry);
                }

                this.#puts('\n');
            }

            this.#printPrompt();
        }

        this.#thisFun = 'completion';
        this.#update();
    }

    // --- Private: Key handlers ---
    // Each returns ACCEPT/ABORT/EOF to stop further processing, or undefined to continue.

    #beginningOfLine() {
        this.#cursor = 0;
    }

    #endOfLine() {
        this.#cursor = this.#line.length;
    }

    #forwardChar() {
        if (this.#cursor < this.#line.length) {
            this.#cursor = this.#skipCharForward(this.#cursor);
        }
    }

    #backwardChar() {
        if (this.#cursor > 0) {
            this.#cursor = this.#skipCharBackward(this.#cursor);
        }
    }

    #forwardWord() {
        this.#cursor = this.#skipWordForward(this.#cursor);
    }

    #backwardWord() {
        this.#cursor = this.#skipWordBackward(this.#cursor);
    }

    #deleteChar() {
        this.#deleteCharDir(1);
    }

    #backwardDeleteChar() {
        this.#deleteCharDir(-1);
    }

    #transposeChars() {
        // At the end of the line, the two characters before the cursor are swapped.
        const middle = this.#cursor === this.#line.length ? this.#skipCharBackward(this.#cursor) : this.#cursor;

        if (middle > 0) {
            const start = this.#skipCharBackward(middle);
            const end = this.#skipCharForward(middle);

            this.#saveUndo();
            this.#line = this.#line.substring(0, start) + this.#line.substring(middle, end) +
                this.#line.substring(start, middle) + this.#line.substring(end);
            this.#cursor = end;
        }
    }

    #transposeWords() {
        const p1 = this.#skipWordBackward(this.#cursor);
        const p2 = this.#skipWordForward(p1);
        const p4 = this.#skipWordForward(this.#cursor);
        const p3 = this.#skipWordBackward(p4);

        if (p1 < p2 && p2 <= this.#cursor && this.#cursor <= p3 && p3 < p4) {
            this.#saveUndo();
            this.#line = this.#line.substring(0, p1) + this.#line.substring(p3, p4) +
                this.#line.substring(p2, p3) + this.#line.substring(p1, p2);
            this.#cursor = p4;
        }
    }

    #upcaseWord() {
        const end = this.#skipWordForward(this.#cursor);

        if (end !== this.#cursor) {
            this.#saveUndo();
            this.#line = this.#line.substring(0, this.#cursor) +
                this.#line.substring(this.#cursor, end).toUpperCase() +
                this.#line.substring(end);
        }
    }

    #downcaseWord() {
        const end = this.#skipWordForward(this.#cursor);

        if (end !== this.#cursor) {
            this.#saveUndo();
            this.#line = this.#line.substring(0, this.#cursor) +
                this.#line.substring(this.#cursor, end).toLowerCase() +
                this.#line.substring(end);
        }
    }

    #killLine() {
        this.#killRegion(this.#cursor, this.#line.length, 1);
    }

    #backwardKillLine() {
        this.#killRegion(0, this.#cursor, -1);
    }

    #killWord() {
        this.#killRegion(this.#cursor, this.#skipWordForward(this.#cursor), 1);
    }

    #backwardKillWord() {
        this.#killRegion(this.#skipWordBackward(this.#cursor), this.#cursor, -1);
    }

    #yank() {
        if (this.#killRing.length === 0) {
            return;
        }

        this.#killRingIndex = this.#killRing.length - 1;

        const text = this.#killRing[this.#killRingIndex];

        this.#insert(text);
        this.#yankLen = text.length;
        this.#thisFun = 'yank';
    }

    #yankPop() {
        if (this.#lastFun !== 'yank' || this.#killRing.length === 0) {
            return;
        }

        this.#saveUndo();

        // Remove the previously yanked text.
        const start = this.#cursor - this.#yankLen;

        this.#line = this.#line.substring(0, start) + this.#line.substring(this.#cursor);
        this.#cursor = start;

        // Cycle backward through the kill ring.
        this.#killRingIndex = (this.#killRingIndex - 1 + this.#killRing.length) % this.#killRing.length;

        const text = this.#killRing[this.#killRingIndex];

        this.#insert(text, true);
        this.#yankLen = text.length;
        this.#thisFun = 'yank';
    }

    #undo() {
        if (this.#undoStack.length === 0) {
            return;
        }

        this.#redoStack.push({ line: this.#line, cursor: this.#cursor });

        const state = this.#undoStack.pop();

        this.#line = state.line;
        this.#cursor = state.cursor;
    }

    #redo() {
        if (this.#redoStack.length === 0) {
            return;
        }

        this.#undoStack.push({ line: this.#line, cursor: this.#cursor });

        const state = this.#redoStack.pop();

        this.#line = state.line;
        this.#cursor = state.cursor;
    }

    #previousHistory() {
        if (this.#historyIndex > 0) {
            if (this.#historyIndex === this.#historyArr.length) {
                this.#historyDraft = this.#line;
            }

            this.#historyIndex--;
            this.#line = this.#historyArr[this.#historyIndex];
            this.#cursor = this.#line.length;
        }
    }

    #nextHistory() {
        if (this.#historyIndex < this.#historyArr.length) {
            this.#historyIndex++;
            this.#line = this.#historyArr[this.#historyIndex] ?? this.#historyDraft;
            this.#cursor = this.#line.length;
        }
    }

    // --- Private: Incremental search (Ctrl+R / Ctrl+S) ---

    #searchStart(direction) {
        if (this.#searchMode) {
            this.#searchNext(direction);

            return;
        }

        this.#searchMode = true;
        this.#searchDirection = direction;
        this.#searchQuery = '';
        this.#searchMatchIndex = -1;
        this.#searchFailing = false;
        this.#searchSavedLine = this.#line;
        this.#searchSavedCursor = this.#cursor;
        this.#searchUpdateDisplay();
    }

    #searchNext(direction) {
        this.#searchDirection = direction;

        if (this.#searchQuery.length === 0) {
            this.#searchPerform();

            return;
        }

        // Advance past the current match before searching again.
        const next = this.#searchMatchIndex + direction;

        if (next < 0 || next >= this.#historyArr.length) {
            this.#searchFailing = true;
            this.#searchUpdateDisplay();

            return;
        }

        this.#searchMatchIndex = next;
        this.#searchPerform();
    }

    #searchPerform() {
        const query = this.#searchQuery;
        const arr = this.#historyArr;
        const dir = this.#searchDirection;

        if (arr.length === 0) {
            this.#searchFailing = true;
            this.#searchUpdateDisplay();

            return;
        }

        // Starting index for the scan.
        let start = this.#searchMatchIndex;

        if (start < 0 || start >= arr.length) {
            start = dir === -1 ? arr.length - 1 : 0;
        }

        const len = arr.length;

        for (let i = 0; i < len; i++) {
            const idx = dir === -1
                ? (start - i + len) % len
                : (start + i) % len;

            if (query.length === 0 || arr[idx].includes(query)) {
                this.#searchMatchIndex = idx;
                this.#searchFailing = false;
                this.#line = arr[idx];
                this.#cursor = query.length > 0 ? arr[idx].indexOf(query) : arr[idx].length;
                this.#searchUpdateDisplay();

                return;
            }
        }

        this.#searchFailing = true;
        this.#searchUpdateDisplay();
    }

    #searchUpdateDisplay() {
        const dirLabel = this.#searchDirection === -1 ? 'reverse-i-search' : 'i-search';
        const prefix = this.#searchFailing ? `(failing ${dirLabel})` : `(${dirLabel})`;
        const searchPrompt = `${prefix}\`${this.#searchQuery}': `;

        this.clearLine();
        this.#printPrompt(searchPrompt);
        this.#update();
    }

    #searchAccept() {
        this.#searchMode = false;
        this.clearLine();
        this.#printPrompt();
        this.#update();
    }

    #searchAbort() {
        this.#searchMode = false;
        this.#line = this.#searchSavedLine;
        this.#cursor = this.#searchSavedCursor;
        this.clearLine();
        this.#printPrompt();
        this.#update();
    }

    #searchHandleKey(keys) {
        switch (keys) {
            case '\x12': // Ctrl+R
                this.#searchNext(-1);

                return;
            case '\x13': // Ctrl+S
                this.#searchNext(1);

                return;
            case '\x07': // Ctrl+G
                this.#searchAbort();

                return;
            case '\x7f': // Backspace
            case '\x08': // Ctrl+H
                if (this.#searchQuery.length === 0) {
                    this.#searchAbort();
                } else {
                    // By character: half an emoji would match others that start with the same half.
                    this.#searchQuery = [ ...this.#searchQuery ].slice(0, -1).join('');
                    // Reset match index to search from the end again.
                    this.#searchMatchIndex = this.#searchDirection === -1
                        ? this.#historyArr.length - 1
                        : 0;
                    this.#searchPerform();
                }

                return;
            case '\x0a': // Line Feed (Enter)
            case '\x0d': // Carriage Return
                this.#searchAccept();
                this.#handleKey(keys);

                return;
            default:
                break;
        }

        // Printable character: append to query and re-search.
        if (ucsLength(keys) === 1 && keys >= ' ') {
            this.#searchQuery += keys;

            // When adding a char, search from the current match position.
            if (this.#searchMatchIndex < 0) {
                this.#searchMatchIndex = this.#searchDirection === -1
                    ? this.#historyArr.length - 1
                    : 0;
            }

            this.#searchPerform();

            return;
        }

        // Any other key: accept and re-dispatch.
        this.#searchAccept();
        this.#handleKey(keys);
    }

    #completion() {
        this.#doCompletion();
        this.#thisFun = 'completion';
    }

    #clearScreen() {
        this.#puts('\x1b[H\x1b[J');
        this.#printPrompt();
        this.#update();

        return ABORT;
    }

    #acceptLine() {
        this.#leaveLine();

        if (this.#multilineEnabled) {
            // In multiline mode, Enter inserts a newline.
            this.#multilineBuffer += (this.#multilineBuffer ? '\n' : '') + this.#line;
            this.#resetLine();
            this.#printPrompt('... ');

            return undefined;
        }

        this.addHistoryEntry(this.#line);
        this.#enqueueLine(this.#line);

        return ACCEPT;
    }

    #controlC() {
        const canceled = this.#line;

        this.#leaveLine();
        this.#resetLine();
        this.#historyDraft = '';
        this.#multilineBuffer = '';

        if (!this.#onInterrupt) {
            this.#interrupted = true;
            this.#lineQueue.length = 0;
            this.close();

            return EOF;
        }

        this.#prompt = this.#onInterrupt(canceled) ?? this.#prompt;

        // Without a readline() in progress, the next one prints the prompt.
        if (this.#prompted) {
            this.#printPrompt();
        }

        return undefined;
    }

    #controlD() {
        if (this.#multilineEnabled) {
            // In multiline mode, Ctrl+D submits.
            const full = this.#takeInput();

            this.#leaveLine();

            if (full) {
                this.addHistoryEntry(full);
                this.#enqueueLine(full);

                return ACCEPT;
            }

            this.#endInput();

            return EOF;
        }

        if (this.#line.length === 0) {
            this.#leaveLine();
            this.#endInput();

            return EOF;
        }

        this.#deleteCharDir(1);

        return undefined;
    }

    // --- Private: Key map ---
    // Maps key sequences to bound methods. Built once in the constructor area
    // but defined as a getter for access to private methods.

    get #keyMap() {
        // Cache on first access.
        if (this._km) {
            return this._km;
        }

        this._km = new Map([
            // Ctrl keys
            [ '\x01', () => this.#beginningOfLine() ],        // Ctrl+A
            [ '\x02', () => this.#backwardChar() ],            // Ctrl+B
            [ '\x03', () => this.#controlC() ],                // Ctrl+C
            [ '\x04', () => this.#controlD() ],                // Ctrl+D
            [ '\x05', () => this.#endOfLine() ],               // Ctrl+E
            [ '\x06', () => this.#forwardChar() ],             // Ctrl+F
            [ '\x08', () => this.#backwardDeleteChar() ],      // Ctrl+H / Backspace
            [ '\x09', () => this.#completion() ],              // Tab
            [ '\x0a', () => this.#acceptLine() ],              // Line Feed
            [ '\x0b', () => this.#killLine() ],                // Ctrl+K
            [ '\x0c', () => this.#clearScreen() ],             // Ctrl+L
            [ '\x0d', () => this.#acceptLine() ],              // Carriage Return
            [ '\x0e', () => this.#nextHistory() ],             // Ctrl+N
            [ '\x10', () => this.#previousHistory() ],         // Ctrl+P
            [ '\x12', () => this.#searchStart(-1) ],           // Ctrl+R
            [ '\x13', () => this.#searchStart(1) ],            // Ctrl+S
            [ '\x14', () => this.#transposeChars() ],          // Ctrl+T
            [ '\x15', () => this.#backwardKillLine() ],        // Ctrl+U
            [ '\x17', () => this.#backwardKillWord() ],        // Ctrl+W
            [ '\x19', () => this.#yank() ],                    // Ctrl+Y
            [ '\x1e', () => this.#redo() ],                    // Ctrl+6
            [ '\x1f', () => this.#undo() ],                    // Ctrl+-

            // Arrow keys (ANSI)
            [ '\x1b[A', () => this.#previousHistory() ],      // Up
            [ '\x1b[B', () => this.#nextHistory() ],           // Down
            [ '\x1b[C', () => this.#forwardChar() ],           // Right
            [ '\x1b[D', () => this.#backwardChar() ],          // Left

            // Arrow keys (SS3 / application mode)
            [ '\x1bOA', () => this.#previousHistory() ],      // Up
            [ '\x1bOB', () => this.#nextHistory() ],           // Down
            [ '\x1bOC', () => this.#forwardChar() ],           // Right
            [ '\x1bOD', () => this.#backwardChar() ],          // Left

            // Home/End
            [ '\x1b[H', () => this.#beginningOfLine() ],      // Home (xterm)
            [ '\x1b[F', () => this.#endOfLine() ],            // End (xterm)
            [ '\x1b[1~', () => this.#beginningOfLine() ],     // Home (vt)
            [ '\x1b[4~', () => this.#endOfLine() ],           // End (vt)
            [ '\x1bOH', () => this.#beginningOfLine() ],      // Home (SS3)
            [ '\x1bOF', () => this.#endOfLine() ],            // End (SS3)

            // Delete
            [ '\x1b[3~', () => this.#deleteChar() ],          // Delete
            [ '\x7f', () => this.#backwardDeleteChar() ],      // Backspace

            // Ctrl+Arrow (word movement)
            [ '\x1b[1;5C', () => this.#forwardWord() ],       // Ctrl+Right
            [ '\x1b[1;5D', () => this.#backwardWord() ],      // Ctrl+Left

            // Meta (Alt) sequences
            [ '\x1bf', () => this.#forwardWord() ],            // Meta+F
            [ '\x1bb', () => this.#backwardWord() ],           // Meta+B
            [ '\x1bd', () => this.#killWord() ],               // Meta+D
            [ '\x1bk', () => this.#backwardKillLine() ],       // Meta+K
            [ '\x1bl', () => this.#downcaseWord() ],           // Meta+L
            [ '\x1bu', () => this.#upcaseWord() ],             // Meta+U
            [ '\x1bt', () => this.#transposeWords() ],         // Meta+T
            [ '\x1by', () => this.#yankPop() ],                // Meta+Y
            [ '\x1b\x7f', () => this.#backwardKillWord() ],   // Meta+Backspace
        ]);

        return this._km;
    }

    // --- Private: Key dispatch ---

    #handleByte(byte) {
        if (this.#utf8State !== 0 && byte >= 0x80 && byte < 0xc0) {
            this.#utf8Val = (this.#utf8Val << 6) | (byte & 0x3f);
            this.#utf8State--;

            if (this.#utf8State === 0) {
                this.#handleChar(this.#utf8Val);
            }
        } else if (byte >= 0xc0 && byte < 0xf8) {
            this.#utf8State = 1 + (byte >= 0xe0) + (byte >= 0xf0);
            this.#utf8Val = byte & ((1 << (6 - this.#utf8State)) - 1);
        } else {
            this.#utf8State = 0;
            this.#handleChar(byte);
        }
    }

    #handleChar(codepoint) {
        const ch = String.fromCodePoint(codepoint);

        switch (this.#escState) {
            case 0:
                if (ch === '\x1b') {
                    this.#escKeys = ch;
                    this.#escState = 1;
                } else {
                    this.#handleKey(ch);
                }

                break;
            case 1:
                this.#escKeys += ch;

                if (ch === '[') {
                    this.#escState = 2;
                } else if (ch === 'O') {
                    this.#escState = 3;
                } else {
                    this.#handleKey(this.#escKeys);
                    this.#escState = 0;
                }

                break;
            case 2: // CSI
                this.#escKeys += ch;

                if (!(ch === ';' || (ch >= '0' && ch <= '9'))) {
                    this.#handleKey(this.#escKeys);
                    this.#escState = 0;
                }

                break;
            case 3: // ESC O
                this.#escKeys += ch;
                this.#handleKey(this.#escKeys);
                this.#escState = 0;

                break;
        }
    }

    #handleKey(keys) {
        if (this.#searchMode) {
            this.#searchHandleKey(keys);

            return;
        }

        const handler = this.#keyMap.get(keys);

        if (handler) {
            this.#thisFun = null;

            const result = handler();

            this.#lastFun = this.#thisFun;

            if (result === ACCEPT || result === ABORT || result === EOF) {
                return;
            }
        } else if (ucsLength(keys) === 1 && keys >= ' ') {
            this.#insert(keys);
            this.#lastFun = 'insert';
        }

        this.#clampCursor();

        if (this.#prompted) {
            this.#update();
        }
    }

    // --- Private: Line delivery ---

    #takeInput() {
        const full = this.#multilineBuffer + (this.#multilineBuffer ? '\n' : '') + this.#line;

        this.#multilineBuffer = '';

        return full;
    }

    #enqueueLine(line) {
        this.#resetLine();
        this.#historyIndex = this.#historyArr.length;
        this.#prompted = false;

        if (this.#pending) {
            const { resolve } = this.#pending;

            this.#pending = null;
            resolve(line);
        } else {
            this.#lineQueue.push(line);
        }
    }

    /**
     * No more lines come after this. Gives the input back to the program, so it can read from it
     * again and a terminal or pipe that stays open doesn't keep the process running.
     */
    #endInput(failure = null) {
        if (this.#inputEnded) {
            return;
        }

        this.#inputEnded = true;
        this.#inputFailure = failure;
        this.#prompted = false;
        this.#reader.releaseLock();

        if (this.#terminal) {
            tjs.removeSignalListener('SIGWINCH', this.#onResize);

            try {
                this.#input.setRawMode(false);
            } catch {
                // Ignore.
            }
        }

        if (this.#pending) {
            const { resolve, reject } = this.#pending;

            this.#pending = null;

            if (failure) {
                reject(failure.reason);
            } else {
                resolve(null);
            }
        }
    }

    // --- Private: Read loop ---

    async #startReadLoop() {
        try {
            if (this.#terminal) {
                await this.#ttyReadLoop();
            } else {
                await this.#lineReadLoop();
            }

            this.#endInput();
        } catch (reason) {
            // Does nothing for the read that #endInput() itself abandoned.
            this.#endInput({ reason });
        }
    }

    async #ttyReadLoop() {
        try {
            this.#input.setRawMode(true);
        } catch {
            // Ignore.
        }

        while (!this.#inputEnded) {
            const { value, done } = await this.#reader.read();

            if (done) {
                const rest = this.#takeInput();

                if (rest) {
                    this.#enqueueLine(rest);
                }

                break;
            }

            // The keys can arrive before the signal.
            this.#followWidth();

            for (let i = 0; i < value.byteLength && !this.#inputEnded; i++) {
                this.#handleByte(value[i]);
            }
        }
    }

    async #lineReadLoop() {
        const decoder = new TextDecoder();
        let buffer = '';

        while (!this.#inputEnded) {
            const { value, done } = await this.#reader.read();

            if (done) {
                if (buffer.length > 0) {
                    this.#enqueueLine(buffer);
                }

                break;
            }

            buffer += decoder.decode(value, { stream: true });

            let nlIndex;

            while ((nlIndex = buffer.indexOf('\n')) !== -1) {
                let line = buffer.substring(0, nlIndex);

                if (line.endsWith('\r')) {
                    line = line.slice(0, -1);
                }

                buffer = buffer.substring(nlIndex + 1);
                this.#enqueueLine(line);
            }
        }
    }
}

function createInterface(options) {
    return new ReadlineInterface(options);
}

export { createInterface, ReadlineInterface };
