import core from 'tjs:internal/core';


const encoder = new TextEncoder();
const { Error, SyntaxError } = globalThis;

/**
 * Compiles code like evalScript does and returns where the parser gave up, or null if it didn't.
 */
function findSyntaxError(code) {
    // The position is only in the stack, whose format the program can change.
    const { prepareStackTrace, stackTraceLimit } = Error;

    Error.prepareStackTrace = undefined;
    Error.stackTraceLimit = 1;

    try {
        core.checkScript(code);
    } catch (error) {
        const position = error instanceof SyntaxError && /^ *at <evalScript>:(\d+):(\d+)$/m.exec(error.stack);

        if (position) {
            return { message: error.message, line: Number(position[1]), column: Number(position[2]) };
        }
    } finally {
        Error.prepareStackTrace = prepareStackTrace;
        Error.stackTraceLimit = stackTraceLimit;
    }

    return null;
}

/**
 * Whether code is the beginning of a program that can continue on the next line. As in the REPL of
 * Node.js, it is if the parser found nothing wrong before the end, or if what is left open there is
 * a comment, a template or a string that ends with a backslash.
 */
export function isIncomplete(code) {
    const lines = `${code}\n`.split('\n');
    const error = findSyntaxError(lines.join('\n'));

    if (!error) {
        return false;
    }

    // Nothing but the end can be on the last line, which is empty.
    if (error.line === lines.length || error.message === 'unexpected end of comment') {
        return true;
    }

    if (error.message !== 'unexpected end of string') {
        return false;
    }

    // Columns count bytes.
    const token = String.fromCharCode(encoder.encode(lines[error.line - 1])[error.column - 1]);

    return (token !== '"' && token !== '\'') || /(?<!\\)(?:\\\\)*\\$/.test(code);
}
