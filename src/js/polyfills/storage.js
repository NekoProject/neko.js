import core from 'tjs:internal/core';
import { ensureTjsHome } from 'tjs:internal/home';
import path from 'tjs:internal/path';

const sqlite3 = core.sqlite3;

class Storage {
    #map = new Map();

    getItem(key) {
        const stringKey = String(key);

        if (this.#map.has(stringKey)) {
            return this.#map.get(stringKey);
        }

        return null;
    }

    setItem(key, val) {
        this.#map.set(String(key), String(val));
    }

    removeItem(key) {
        this.#map.delete(String(key));
    }

    clear() {
        this.#map.clear();
    }

    key(i) {
        if (typeof i === 'undefined') {
            throw new TypeError('Failed to execute \'key\' on \'Storage\': 1 argument required, but only 0 present.');
        }

        const keys = Array.from(this.#map.keys());

        return keys[i];
    }

    get length() {
        return this.#map.size;
    }

    get [Symbol.toStringTag]() {
        return 'Storage';
    }
}

const storageProxyHandler = {
    set: function (target, prop, value) {
        target.setItem(prop, value);

        return true;
    },
    get: function (target, prop) {
        if (prop in Storage.prototype) {
            if (typeof target[prop] === 'function') {
                return (...args) => target[prop].apply(target, args);
            }

            return target[prop];
        }

        return target.getItem(prop);
    }
};

let _sessionStorage;

Object.defineProperty(globalThis, 'sessionStorage', {
    enumerable: true,
    configurable: true,
    get: () => {
        if (!_sessionStorage) {
            _sessionStorage = new Proxy(new Storage(), storageProxyHandler);
        }

        return _sessionStorage;
    }
});


function initDb() {
    const localStorageDb = path.join(ensureTjsHome(), 'localStorage.db');
    const flags = sqlite3.SQLITE_OPEN_CREATE | sqlite3.SQLITE_OPEN_READWRITE;

    let db;

    try {
        db = sqlite3.open(localStorageDb, flags);
    } catch (_e) {
        // Ignore.

        return;
    }

    try {
        const stmt = sqlite3.prepare(db,
            'CREATE TABLE IF NOT EXISTS kv (key TEXT NOT NULL UNIQUE, value TEXT NOT NULL)');

        sqlite3.stmt_run(stmt);
        sqlite3.stmt_finalize(stmt);
    } catch (_) {
        sqlite3.close(db);
        db = null;
    }

    return db;
}

// For writes: when the database can't be written, the value stays in memory only.
function runIgnoringErrors(db, sql, params = []) {
    try {
        const stmt = sqlite3.prepare(db, sql);

        try {
            sqlite3.stmt_run(stmt, params);
        } finally {
            // Throws the error of the failed run again.
            sqlite3.stmt_finalize(stmt);
        }
    } catch (_) {
        // Ignore.
    }
}

class PersistentStorage extends Storage {
    #db;

    constructor() {
        super();

        const db = this.#db = initDb();

        if (!db) {
            return;
        }

        /* Load existing values. */
        const stmt = sqlite3.prepare(db, 'SELECT * from kv');
        let r = [];

        try {
            r = sqlite3.stmt_all(stmt);
        } catch (_) {
            // Ignore.
        }

        sqlite3.stmt_finalize(stmt);

        for (const item of r) {
            super.setItem(item.key, item.value);
        }
    }

    setItem(key, val) {
        super.setItem(key, val);

        const db = this.#db;

        if (db) {
            runIgnoringErrors(db, 'INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', [ String(key), String(val) ]);
        }
    }

    removeItem(key) {
        super.removeItem(key);

        const db = this.#db;

        if (db) {
            runIgnoringErrors(db, 'DELETE FROM kv WHERE key = ?', [ String(key) ]);
        }
    }

    clear() {
        super.clear();

        const db = this.#db;

        if (db) {
            runIgnoringErrors(db, 'DELETE FROM kv');
        }
    }
}

let _localStorage;

Object.defineProperty(globalThis, 'localStorage', {
    enumerable: true,
    configurable: true,
    get: () => {
        if (!_localStorage) {
            // Persistence is backed by SQLite; on builds without it (BUILD_WITH_SQLITE=OFF)
            // fall back to an in-memory store so localStorage stays usable (non-persistent).
            const storage = sqlite3 ? new PersistentStorage() : new Storage();

            _localStorage = new Proxy(storage, storageProxyHandler);
        }

        return _localStorage;
    }
});
