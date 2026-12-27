/* global tjs */

import { getTjsHome } from 'tjs:internal/home';
import path from 'tjs:path';


const encoder = new TextEncoder();
const stderrWriter = tjs.stderr.getWriter();

// The database keeps more than this.
export const HISTORY_SIZE = 1000;

let historyDb;
let lastEntry = '';
let unsavedEntries = [];


/**
 * Remembers a command for saveHistory(). rl.history can't tell which of its entries are new,
 * because it drops the oldest ones when it is full.
 */
export function recordHistory(line) {
    const entry = line.trimEnd();

    if (entry && entry !== lastEntry) {
        unsavedEntries.push(entry);
        lastEntry = entry;
    }
}

export function saveHistory() {
    if (historyDb) {
        try {
            const insert = historyDb.prepare('INSERT INTO history (entry) VALUES(?)');
            const insertMany = historyDb.transaction(entries => {
                for (const str of entries) {
                    insert.run(str);
                }
            });

            insertMany(unsavedEntries);
            unsavedEntries = [];
        } catch (e) {
            stderrWriter.write(encoder.encode(`Failed to save history: ${e}\n`));
        }
    }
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
        historyDb.prepare('CREATE TABLE IF NOT EXISTS history (entry TEXT NOT NULL)').run();
    } catch (_) {
        historyDb.close();
        historyDb = null;

        return;
    }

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
    unsavedEntries = [];
}
