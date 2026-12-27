/* global tjs */

import { getTjsHome } from 'tjs:internal/home';
import path from 'tjs:path';


const encoder = new TextEncoder();
const stderrWriter = tjs.stderr.getWriter();

// The database keeps more than this.
export const HISTORY_SIZE = 1000;

let historyDb;
let insertEntry;
let lastEntry = '';
let failed = false;


/**
 * Saves a command right away, because the REPL doesn't notice when the process ends.
 */
export function recordHistory(line) {
    const entry = line.trimEnd();

    if (!entry || entry === lastEntry) {
        return;
    }

    lastEntry = entry;

    try {
        insertEntry?.run(entry);
    } catch (e) {
        if (!failed) {
            stderrWriter.write(encoder.encode(`Failed to save history: ${e}\n`));
        }

        failed = true;
    }
}

export function closeHistory() {
    historyDb?.close();
}

export async function loadHistory(rl) {
    const historyDbPath = path.join(getTjsHome(), 'history.db');

    try {
        await tjs.makeDir(path.dirname(historyDbPath), { recursive: true });
    } catch (_) {
        // Ignore.
    }

    let Database;

    try {
        ({ Database } = await import('tjs:sqlite'));
    } catch (_) {
        // sqlite not available in this build; history disabled.
        return;
    }

    try {
        historyDb = new Database(historyDbPath);
    } catch (_) {
        // Ignore.
        return;
    }

    try {
        // Other REPLs may be saving a command at the same time.
        historyDb.exec('PRAGMA busy_timeout = 1000');
        historyDb.prepare('CREATE TABLE IF NOT EXISTS history (entry TEXT NOT NULL)').run();
    } catch (_) {
        historyDb.close();
        historyDb = null;

        return;
    }

    try {
        // Otherwise each command would wait until it is on the disk.
        historyDb.exec('PRAGMA journal_mode = WAL');
        historyDb.exec('PRAGMA synchronous = NORMAL');
    } catch (_) {
        // Works without them, too.
    }

    insertEntry = historyDb.prepare('INSERT INTO history (entry) VALUES(?)');

    const data = historyDb.prepare('SELECT entry FROM history ORDER BY rowid DESC LIMIT ?').all(HISTORY_SIZE);

    rl.history = data.map(row => row.entry).reverse();
    lastEntry = rl.history.at(-1) ?? '';
}

export function clearHistory(rl) {
    try {
        historyDb.exec('DELETE FROM history');
        historyDb.exec('VACUUM');
    } catch (_) {
        // Ignore.
    }

    rl.history = [];
    lastEntry = '';
}
