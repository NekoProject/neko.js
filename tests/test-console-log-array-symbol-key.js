import { runTest, checkResult } from './helpers.js';

// Every console method that prints a value formats it the same way, so each of
// them used to throw a TypeError for an array with an enumerable symbol key.
const tests = [
	{ code: 'const a = [1]; a[Symbol("foo")] = 42; console.log(a);', resultStdout: '[ 1, [Symbol(foo)]: 42 ]\n' },
	{ code: 'const a = [1]; a[Symbol("foo")] = 42; console.log("a:", a);', resultStdout: 'a: [ 1, [Symbol(foo)]: 42 ]\n' },
	{ code: 'const a = [1]; a[Symbol("foo")] = 42; console.dir(a);', resultStdout: '[ 1, [Symbol(foo)]: 42 ]\n' },
	{ code: 'const a = [1]; a[Symbol("foo")] = 42; console.error(a);', resultStderr: '[ 1, [Symbol(foo)]: 42 ]\n' },

	{ code: 'const a = []; a[Symbol("foo")] = 42; console.log(a);', resultStdout: '[ [Symbol(foo)]: 42 ]\n' },
	{ code: 'const a = [1]; a[Symbol()] = 42; console.log(a);', resultStdout: '[ 1, [Symbol()]: 42 ]\n' },
	{ code: 'const a = [1]; a[Symbol.iterator] = 42; console.log(a);', resultStdout: '[ 1, [Symbol(Symbol.iterator)]: 42 ]\n' },
	{ code: 'const a = [1]; a[Symbol("foo")] = 42; a.x = 2; console.log(a);', resultStdout: '[ 1, x: 2, [Symbol(foo)]: 42 ]\n' },
	{ code: 'const a = [1]; a[Symbol("foo")] = a; console.log({ a });', resultStdout: '{ a: [ 1, [Symbol(foo)]: [Circular] ] }\n' },

	// A description that looks like an index does not make the key one.
	{ code: 'const a = [1]; a[Symbol("0")] = 42; console.log(a);', resultStdout: '[ 1, [Symbol(0)]: 42 ]\n' },

	// As with any other object, a key that is not enumerable is left out.
	{ code: 'const a = [1]; Object.defineProperty(a, Symbol("foo"), { value: 42 }); console.log(a);', resultStdout: '[ 1 ]\n' },
];

for (const test of tests) {
	const jscode = test.code;

	const {code, stdout, stderr} = await runTest(jscode);
	if(code !== 0){
		console.error(`Test failed with code ${code}: ${jscode}`);
		console.error(stderr);
		throw new Error('Test failed due to invalid exit code');
	}
	checkResult(stdout, test.resultStdout ?? '', 'stdout');
	checkResult(stderr, test.resultStderr ?? '', 'stderr');
}
