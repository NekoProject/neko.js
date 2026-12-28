import core from 'tjs:internal/core';
import { ensureTjsHome } from 'tjs:internal/home';
import path from 'tjs:internal/path';

const sqlite3 = core.sqlite3;

let storedKeys;

class Storage {
    #map = new Map();

    static {
        storedKeys = storage => storage.#map.keys();
    }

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

        return keys[i >>> 0] ?? null;
    }

    get length() {
        return this.#map.size;
    }

    get [Symbol.toStringTag]() {
        return 'Storage';
    }
}

// Stored items show up as properties, the way Node.js does it. Two kinds of property are not items:
// - The members of the prototype hide items with the same name, which only getItem() can read.
// - Symbols are ordinary properties of the target and are not stored.
function isItemName(target, prop) {
    return typeof prop === 'string' && !(prop in target);
}

const storageProxyHandler = {
    set(target, prop, value) {
        if (typeof prop === 'symbol') {
            return Reflect.set(target, prop, value);
        }

        target.setItem(prop, value);

        return true;
    },
    get(target, prop) {
        if (isItemName(target, prop)) {
            return target.getItem(prop) ?? undefined;
        }

        const value = target[prop];

        // The methods of Storage need the target for its private fields. Those of Object.prototype,
        // such as hasOwnProperty(), need the proxy to see the items.
        if (typeof prop === 'string' && typeof value === 'function' && !(prop in Object.prototype)) {
            return (...args) => value.apply(target, args);
        }

        return value;
    },
    has(target, prop) {
        return prop in target || (typeof prop === 'string' && target.getItem(prop) !== null);
    },
    deleteProperty(target, prop) {
        if (typeof prop === 'symbol') {
            return Reflect.deleteProperty(target, prop);
        }

        target.removeItem(prop);

        return true;
    },
    ownKeys(target) {
        return [ ...storedKeys(target), ...Reflect.ownKeys(target) ];
    },
    getOwnPropertyDescriptor(target, prop) {
        if (!isItemName(target, prop)) {
            return Reflect.getOwnPropertyDescriptor(target, prop);
        }

        const value = target.getItem(prop);

        return value === null ? undefined : { value, writable: true, enumerable: true, configurable: true };
    },
    defineProperty(target, prop, descriptor) {
        if (typeof prop === 'symbol') {
            return Reflect.defineProperty(target, prop, descriptor);
        }

        // A proxy can't claim that a property its target lacks is not configurable.
        if (!('value' in descriptor) || descriptor.configurable === false) {
            return false;
        }

        target.setItem(prop, descriptor.value);

        return true;
    },
    // Once the target is not extensible, the proxy could no longer report any items.
    preventExtensions() {
        return false;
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
