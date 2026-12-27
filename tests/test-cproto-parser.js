import assert from 'tjs:assert';
import { parseCProto } from '../src/js/stdlib/ffi/ffiutils.js';

const ast1 = parseCProto(`
	static inline JSValue JS_DupValue(JSContext *ctx, JSValue v);
	static unsigned long long int* bla(JSContext *ctx, const int32_t **pres, JSValue val);
	struct JSCFunctionListEntry {
		const char *name;
		uint8_t prop_flags;
		uint8_t def_type;
		int16_t magic; // line comment
		char bla[23];
		char abc[];
	};
	#preprocessor directive
	typedef int JSModuleInitFunc(JSContext *ctx, JSModuleDef *m);
	/* block comment */
	typedef struct JSRuntime JSRuntime;
	typedef int my_int;
	/* multiline block comment
		another line
	*/
	typedef unsigned long long int my_int2;
	// multiline line comment \
	another line \
	and another line
	struct struct_in_struct{
		int a;
		struct asd{
			int asd_b;
		} b;
	};
	typedef void * (*myfunc)(int* asd);
`);

// A type is a name or a struct. The steps lead from the type to the name that is declared.
const type = t => typeof t === 'string' ? { name: t } : { struct: t };
const declare = (t, name, ...steps) => ({ type: type(t), isTypedef: false, declarators: [ { name, steps } ] });
const typedef = (t, name, ...steps) => ({ ...declare(t, name, ...steps), isTypedef: true });
const struct = (name, ...members) => ({ type: { struct: { name, members } }, isTypedef: false, declarators: [] });
const param = (t, name, ...steps) => ({ type: type(t), name, steps });
const func = (...params) => ({ params, variadic: false });

const expected = [
	declare('JSValue', 'JS_DupValue', func(param('JSContext', 'ctx', '*'), param('JSValue', 'v'))),
	declare('unsigned long long int', 'bla', '*',
		func(param('JSContext', 'ctx', '*'), param('int32_t', 'pres', '*', '*'), param('JSValue', 'val'))),
	struct('JSCFunctionListEntry',
		declare('char', 'name', '*'),
		declare('uint8_t', 'prop_flags'),
		declare('uint8_t', 'def_type'),
		declare('int16_t', 'magic'),
		declare('char', 'bla', { array: [ '23' ] }),
		declare('char', 'abc', { array: [] }),
	),
	typedef('int', 'JSModuleInitFunc', func(param('JSContext', 'ctx', '*'), param('JSModuleDef', 'm', '*'))),
	typedef({ name: 'JSRuntime' }, 'JSRuntime'),
	typedef('int', 'my_int'),
	typedef('unsigned long long int', 'my_int2'),
	struct('struct_in_struct',
		declare('int', 'a'),
		declare({ name: 'asd', members: [ declare('int', 'asd_b') ] }, 'b'),
	),
	// A pointer to a function that returns a pointer.
	typedef('void', 'myfunc', '*', func(param('int', 'asd', '*')), '*'),
];

assert.eq(ast1, expected);

const ast2 = parseCProto(`
	typedef struct bla{
		int a;
	} bla_t;
	typedef struct{
		int a;
	}* bla2_t;
	typedef int asd_t[32];
	typedef int abc_t[];
	typedef struct{
		int asd[32];
		int abc[];
	} bla2_t;
`);

assert.eq(ast2, [
	typedef({ name: 'bla', members: [ declare('int', 'a') ] }, 'bla_t'),
	typedef({ members: [ declare('int', 'a') ] }, 'bla2_t', '*'),
	typedef('int', 'asd_t', { array: [ '32' ] }),
	typedef('int', 'abc_t', { array: [] }),
	typedef({ members: [ declare('int', 'asd', { array: [ '32' ] }), declare('int', 'abc', { array: [] }) ] }, 'bla2_t'),
]);

// Suffixes bind tighter than the star, unless there are parentheses.
assert.eq(parseCProto('int *a[2][3], (*b)[4], *(*c[5])(char, ...);'), [ {
	type: { name: 'int' },
	isTypedef: false,
	declarators: [
		{ name: 'a', steps: [ '*', { array: [ '3' ] }, { array: [ '2' ] } ] },
		{ name: 'b', steps: [ { array: [ '4' ] }, '*' ] },
		{
			name: 'c',
			steps: [ '*', { params: [ param('char', undefined) ], variadic: true }, '*', { array: [ '5' ] } ],
		},
	],
} ]);

// The length belongs to the name, not to the type.
assert.throws(() => parseCProto('typedef int[32] asd_t;'), /Expected a name after int/);
