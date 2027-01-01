/// <reference lib="esnext.disposable" />

/**
 * SQLite3 module.
 *
 * This module borrows a lot of inspiration from [better-sqlite3](https://github.com/WiseLibs/better-sqlite3) and
 * the [Bun sqlite module](https://bun.sh/docs/api/sqlite).
 *
 * ```js
 * import { Database } from 'neko:sqlite';
 *
 * const db = new Database(':memory:');
 * db.exec('CREATE TABLE greetings (message TEXT)');
 * const ins = db.prepare('INSERT INTO greetings (message) VALUES (?)');
 * ins.run('Hello world!');
 * const rows = db.prepare('SELECT * FROM greetings').all();
 * console.log(rows); // [{ message: 'Hello world!' }]
 * db.close();
 * ```
 *
 * A query blocks the thread that runs it, so run one that takes long in a `Worker`.
 * `worker.terminate()` stops the query. SQLite rolls back the statement that it was
 * running, and the transaction if one is open. Earlier statements stay.
 *
 * SQLite can't stop while it waits for a lock (`PRAGMA busy_timeout`) or sorts many
 * rows. `terminate()` returns after about 20 ms then, and SQLite goes on in the
 * background until it can stop. It changes nothing in the database any more, unless it
 * was already writing a commit to the disk. Until it has stopped, the program doesn't
 * end, the database stays open, and other Workers that this Worker has started go on.
 * No JS of the Worker itself runs any more.
 *
 * @module neko:sqlite
 */
declare module 'neko:sqlite'{
    /**
     * A prepared statement.
     *
     * {@link run} and {@link all} take the values for the parameters of the statement:
     * one argument for each positional parameter, an array with all of them, or an
     * object with the named ones. The names include the prefix.
     *
     * ```js
     * db.prepare('SELECT ?, ?').all(1, 'foo');
     * db.prepare('SELECT ?, ?').all([ 1, 'foo' ]);
     * db.prepare('SELECT $id, $name').all({ $id: 1, $name: 'foo' });
     * ```
     *
     * A value can be `null`, a boolean, a number, a string, a `bigint` that fits in
     * 64 bits, or an `ArrayBuffer`, a `SharedArrayBuffer` or a view on one, whose
     * bytes are stored as a `BLOB`. Anything else throws a `TypeError`. Parameters
     * without a value are `NULL`.
     *
     * Any object that is passed on its own and is neither an array nor a buffer is
     * taken for named parameters, which are its own enumerable properties. It can be
     * an instance of a class. A `Date` has no such properties, so it leaves all
     * parameters `NULL`: convert it to a string or a number.
     */
    export interface IStatement extends Disposable {
        /**
         * Runs the SQL statement to the end, ignoring any rows it returns. This is
         * commonly used for CREATE, INSERT and statements of that sort.
         *
         * @param args The bound parameters for the statement.
         */
        run(...args: any[]): void;

        /**
         * Runs the SQL statement, returning an array of objects with the name of the
         * columns and matching values.
         *
         * | SQLite type | JavaScript type |
         * |---|---|
         * | `NULL` | `null` |
         * | `INTEGER` | `number`, or `bigint` with {@link setReadBigInts} |
         * | `REAL` | `number` |
         * | `TEXT` | `string` |
         * | `BLOB` | `Uint8Array` |
         *
         * An `INTEGER` that a `number` can't hold exactly, one outside of
         * `Number.MIN_SAFE_INTEGER` to `Number.MAX_SAFE_INTEGER`, throws a
         * `RangeError`. Read such values as `bigint`.
         *
         * @param args The bound parameters for the statement.
         */
        all(...args: any[]): any[];

        /**
         * Whether `INTEGER` values are read as `bigint` instead of `number`. This
         * applies to all of them, not only to those a `number` can't hold.
         *
         * ```js
         * const stmt = db.prepare('SELECT 9007199254740993 AS id');
         * stmt.setReadBigInts(true);
         * console.log(stmt.all()); // [{ id: 9007199254740993n }]
         * ```
         *
         * To set this for a whole database or when preparing the statement, see
         * {@link IDatabaseOptions.readBigInts} and {@link IPrepareOptions.readBigInts}.
         *
         * @param enabled Whether to read `INTEGER` values as `bigint`.
         */
        setReadBigInts(enabled: boolean): void;

        /**
         * Free all resources associated with this statement. No other function
         * can be called on it afterwards. Idempotent.
         *
         * Aliased as `Symbol.dispose`, so `using stmt = db.prepare(...)`
         * finalizes the statement at scope exit.
         */
        finalize(): void;

        /**
         * Stringify the statement by expanding the SQL query.
         */
        toString(): string;
    }

    export interface IDatabaseOptions {
        /**
         * Whether the database needs to be created if it doesn't exist.
         * Defaults to `true`. Has no effect with {@link readOnly}, which never
         * creates one.
         */
        create?: boolean;

        /**
         * Whether the database should be open in read-only mode or not.
         * Defaults to `false`.
         */
        readOnly?: boolean;

        /**
         * Whether statements of this database read `INTEGER` values as `bigint`,
         * see {@link IStatement.setReadBigInts}.
         * Defaults to `false`.
         */
        readBigInts?: boolean;
    }

    export interface IPrepareOptions {
        /**
         * Whether the statement reads `INTEGER` values as `bigint`, see
         * {@link IStatement.setReadBigInts}.
         * Defaults to the option of the same name of the database.
         */
        readBigInts?: boolean;
    }

    export interface ITransaction extends Function {
        deferred: Function;
        immediate: Function;
        exclusive: Function;
    }

    export class Database {
        /**
         * Opens a SQLite database.
         *
         * @param dbName The path of the database. Defaults to `:memory:`, which
         * opens an in-memory database.
         * @param options Options when opening the database.
         */
        constructor(dbName?: string, options?: IDatabaseOptions);

        /**
         * Execute the given SQL statement(s).
         *
         * @param sql - The SQL statement(s) that will run.
         */
        exec(sql: string): void;

        /**
         * Create a prepared statement, to run SQL queries.
         *
         * @param sql - The SQL query that will run.
         * @param options - Options for the statement.
         */
        prepare(sql: string, options?: IPrepareOptions): IStatement;

        /**
         * Wrap the given function so it runs in a [transaction](https://sqlite.org/lang_transaction.html).
         * When the (returned) function is invoked, it will start a new transaction. When the function returns,
         * the transaction will be committed. If an exception is thrown, the transaction will be rolled back.
         *
         * ```js
         * const ins = db.prepare('INSERT INTO test (txt, int) VALUES(?, ?)');
         * const insMany = db.transaction(datas => {
         *     for (const data of datas) {
         *         ins.run(data);
         *     }
         * });
         *
         * insMany([
         *     [ '1234', 1234 ],
         *     [ '4321', 4321 ],
         * ]);
         * ```
         * Transaction functions can be called from inside other transaction functions. When doing so,
         * the inner transaction becomes a [savepoint](https://www.sqlite.org/lang_savepoint.html). If an error
         * is thrown inside of a nested transaction function, the nested transaction function will roll back
         * to the state just before the savepoint. If the error is not caught in the outer transaction function,
         * this will cause the outer transaction function to roll back as well.
         *
         * Transactions also come with deferred, immediate, and exclusive versions:
         *
         * ```js
         * insertMany(datas); // uses "BEGIN"
         * insertMany.deferred(datas); // uses "BEGIN DEFERRED"
         * insertMany.immediate(datas); // uses "BEGIN IMMEDIATE"
         * insertMany.exclusive(datas); // uses "BEGIN EXCLUSIVE"
         * ```
         *
         * NOTE: This implementation was mostly taken from [better-sqlite3](https://github.com/WiseLibs/better-sqlite3/blob/6acc3fcebe469969aa29319714b187a53ada0934/docs/api.md#transactionfunction---function).
         *
         * @param fn - The function to be wrapped in a transaction.
         */
        transaction(fn: Function): ITransaction;

        /**
         * Whether the database currently has an open (uncommitted) transaction.
         * Returns `false` if the database is closed.
         */
        readonly inTransaction: boolean;

        /**
         * Closes the database. No further operations can be performed afterwards:
         * its statements are finalized, and an open transaction is rolled back.
         * Idempotent.
         *
         * Aliased as `Symbol.dispose`, so `using db = new Database(...)`
         * closes the database at scope exit.
         */
        close(): void;

        /**
         * Load an extension from file
         * @param file location of the shared library
         * @param entrypoint entrypoint, if left empty a guess is made by sqlite
         */
        loadExtension(file:string, entrypoint?:string): undefined;

    }
    export interface Database extends Disposable {}
}
