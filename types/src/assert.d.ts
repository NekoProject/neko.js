/**
 * Assertions module.
 *
 * Provides a collection of assertion functions for testing and validation.
 * Assertions throw on failure, making them suitable for use in test suites.
 *
 * ```js
 * import assert from 'neko:assert';
 *
 * assert.eq(1 + 1, 2, 'math works');
 * assert.ok(true, 'is truthy');
 * assert.throws(() => { throw new Error('boom'); }, /boom/);
 * ```
 *
 * @module neko:assert
 */
declare module 'neko:assert'{
    export interface IAssertionResult<T> {
        pass: boolean;
        actual: unknown;
        expected: T;
        description: string;
        operator: string;
        at?: string;
    }

    export interface ComparatorAssertionFunction {
        <T>(actual: unknown, expected: T, description?: string): IAssertionResult<T>;
    }

    export interface BooleanAssertionFunction {
        (actual: unknown, description?: string): IAssertionResult<boolean>;
    }

    export type ErrorAssertionFunction = {
        (
            fn: Function,
            expected: RegExp | Function,
            description?: string
            ): IAssertionResult<string | Function>;
            (fn: Function, description?: string): IAssertionResult<string>;
    };

    export interface MessageAssertionFunction {
        (message?: string): IAssertionResult<string>;
    }

    export interface IAssert {
        /**
         * Compares deeply and strictly, by the rules of `deepStrictEqual()` in Node.js. Besides the own
         * enumerable properties, that includes the prototype and what a `Map`, a `Set`, a buffer, a
         * `Date`, an `Error` or a similar object holds. `0` and `-0` are different, `NaN` equals `NaN`.
         */
        equal: ComparatorAssertionFunction;
        
        equals: ComparatorAssertionFunction;
        
        eq: ComparatorAssertionFunction;
        
        deepEqual: ComparatorAssertionFunction;
        
        notEqual: ComparatorAssertionFunction;
        
        notEquals: ComparatorAssertionFunction;
        
        notEq: ComparatorAssertionFunction;
        
        notDeepEqual: ComparatorAssertionFunction;
        
        is: ComparatorAssertionFunction;
        
        same: ComparatorAssertionFunction;
        
        isNot: ComparatorAssertionFunction;
        
        notSame: ComparatorAssertionFunction;
        
        ok: BooleanAssertionFunction;
        
        truthy: BooleanAssertionFunction;
        
        notOk: BooleanAssertionFunction;
        
        falsy: BooleanAssertionFunction;
        
        fail: MessageAssertionFunction;

        throws: ErrorAssertionFunction;

        doesNotThrow: ErrorAssertionFunction;
    }

    function factory(options?: IAssertOptions): IAssert;

    export const Assert: IAssert;

    export interface IAssertOptions {
        onResult: (result: IAssertionResult<unknown>) => void;
    }

    export default Assert;
}
