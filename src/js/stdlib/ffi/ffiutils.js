const typeWords = new Set([ 'void', 'char', 'short', 'int', 'long', 'float', 'double', 'signed', 'unsigned' ]);

// Storage classes and qualifiers, which make no difference to a call.
const ignoredWords = new Set([ 'extern', 'static', 'inline', 'register', 'const', 'volatile', 'restrict' ]);

// Turn C declarations into a list of { type, isTypedef, declarators }. The type is what
// the declaration starts with, { name } or { struct }. A struct has a name, members or
// both, and members are declarations as well. A declarator is { name, steps }, see
// parseDeclarator().
export function parseCProto(header) {
    function tokenize(str) {
        const words = str.split(/[ \t\r\f\v]+/);
        const tokens = [];
        const tokenRegex = /(\w+|[^\w])/g;

        for (const w of words) {
            if (w.length === 0) {
                continue;
            }

            let m;

            while ((m = tokenRegex.exec(w))) {
                tokens.push(m[1]);
            }

            tokenRegex.lastIndex = 0;
        }

        return tokens;
    }

    function filterComments(tokens) {
        let comment = null;

        for (let i = 0; i < tokens.length; i++) {
            if (comment?.type === 'line' && tokens[i] === '\n' && tokens[i-1] !== '\\') {
                tokens.splice(comment.start, i - comment.start + 1);
                i = comment.start - 1;
                comment = null;
            } else if (tokens[i] === '*' && tokens[i+1] === '/') {
                if (!comment) {
                    throw new Error('Unexpected */');
                }

                tokens.splice(comment.start, i - comment.start + 2);
                i = comment.start - 1;
                comment = null;
            } else if (!comment) {
                if (tokens[i] === '/' && tokens[i+1] === '*') {
                    comment = { start: i, type: 'block' };
                    i++;
                // handle # preprocessor directives as comments
                } else if ((tokens[i] === '/' && tokens[i+1] === '/') || tokens[i] === '#') {
                    comment = { start: i, type: 'line' };
                    i++;
                } else if (tokens[i] === '\n') { // newlines are only needed for line comments
                    tokens.splice(i, 1);
                    i--;
                }
            }
        }

        if (comment?.type === 'block') {
            throw new Error('Expected closing comment */, but got EOF');
        }
    }

    function sepStatements(tokens, offs = 0) {
        const statements = [];
        let index = offs;
        const firstToken = tokens[index];

        if (firstToken === '[' || firstToken === '(' || firstToken === '{') {
            index++;
            statements._block = firstToken;
        }

        let stTokens = [];

        while (index < tokens.length) {
            const t = tokens[index];

            switch (t) {
                case '{': {
                    const [ sst, newOffs ] = sepStatements(tokens, index);

                    stTokens.push(sst);
                    index = newOffs;

                    break;
                }

                case '(':

                // eslint-disable-next-line no-fallthrough
                case '[': {
                    const [ sst, newOffs ] = sepStatements(tokens, index);

                    stTokens.push(sst);
                    index = newOffs;

                    break;
                }

                case '}':
                    if (firstToken !== '{') {
                        throw new Error('Unexpected '+t);
                    }

                    if (stTokens.length > 0) {
                        throw new Error('expected semicolon as last token of block');
                    }

                    return [ statements, index ];

                case ')':
                    if (firstToken !== '(') {
                        throw new Error('Unexpected '+t);
                    }

                    if (stTokens.length) {
                        statements.push(stTokens);
                    }

                    return [ statements, index ];

                case ']':
                    if (firstToken !== '[') {
                        throw new Error('Unexpected '+t);
                    }

                    if (stTokens.length) {
                        statements.push(stTokens);
                    }

                    return [ statements, index ];

                case ',':
                    // Only separates the items of a list. Outside of one, it is part of a
                    // declaration: `int a, *b;`.
                    if (!statements._block || statements._block === '{') {
                        stTokens.push(t);
                        break;
                    }

                // eslint-disable-next-line no-fallthrough
                case ';':
                    if (stTokens.length) {
                        statements.push(stTokens); // cutoff seperator
                    }

                    stTokens = [];
                    break;
                default:
                    stTokens.push(t);
            }

            index++;
        }

        if (stTokens.length || statements._block) {
            throw new Error('Expected ; or a closing bracket, but got EOF');
        }

        return [ statements, index ];
    }

    function isWord(token) {
        return typeof token === 'string' && /^[a-z_]\w*$/i.test(token);
    }

    function unexpected(token) {
        return new Error(`Unexpected ${token._block ?? token}`);
    }

    // The words in front of the first declarator, `static const struct foo` or
    // `unsigned long`. Returns the type they name and the position after them.
    function parseSpecifiers(st) {
        const words = [];
        let struct;
        let isTypedef = false;
        let pos = 0;

        for (; pos < st.length; pos++) {
            const token = st[pos];

            if (token === 'typedef') {
                isTypedef = true;
            } else if (token === 'enum' || token === 'union') {
                throw new Error(`${token} is not supported`);
            } else if (token === 'struct') {
                struct = {};

                if (isWord(st[pos + 1])) {
                    struct.name = st[++pos];
                }

                if (st[pos + 1]?._block === '{') {
                    struct.members = st[++pos].map(parseDeclaration);
                } else if (!struct.name) {
                    throw new Error('Expected a name or a { after struct');
                }
            } else if (typeWords.has(token)) {
                words.push(token);
            } else if (!ignoredWords.has(token)) {
                // Any other word is the name of a typedef, but only if there is no type
                // yet: `int f(size_t)` and `int f(unsigned size_t)`.
                if (!isWord(token) || words.length > 0 || struct) {
                    break;
                }

                words.push(token);
            }
        }

        if ((words.length > 0) === (struct !== undefined)) {
            throw new Error(`Expected a type${pos < st.length ? ` before ${st[pos]._block ?? st[pos]}` : ''}`);
        }

        return { type: struct ? { struct } : { name: words.join(' ') }, isTypedef, pos };
    }

    // What a declarator says about a name: `*(*f[4])(int)`. Returns the name, which is
    // missing in a parameter like `int *`, and the steps from the type in front of it to
    // the type of the name: '*' for a pointer, { array } with the tokens between the
    // brackets, and { params, variadic }. These come in the order in which they apply.
    // For the example, they are pointer, function, pointer and array: an array of
    // pointers to functions that return a pointer.
    function parseDeclarator(st, pos, outer = []) {
        const steps = [ ...outer ];
        const suffixes = [];
        let name, nested;

        for (; st[pos] === '*' || ignoredWords.has(st[pos]); pos++) {
            if (st[pos] === '*') {
                steps.push('*');
            }
        }

        if (isWord(st[pos])) {
            name = st[pos++];
        } else if (isNestedDeclarator(st, pos)) {
            nested = st[pos++][0];
        }

        for (; st[pos]?._block === '[' || st[pos]?._block === '('; pos++) {
            suffixes.push(st[pos]._block === '[' ? { array: st[pos].flat() } : parseParams(st[pos]));
        }

        // The suffix next to the name is the last step.
        steps.push(...suffixes.reverse());

        if (nested) {
            const inner = parseDeclarator(nested, 0, steps);

            if (inner.pos < nested.length) {
                throw unexpected(nested[inner.pos]);
            }

            return { ...inner, pos };
        }

        return { name, steps, pos };
    }

    // Whether the parentheses belong to a declarator, `(*f)(int)` or `(f)(int)`, and are
    // not the parameters of a function that has no name.
    function isNestedDeclarator(st, pos) {
        if (st[pos]?._block !== '(' || st[pos].length !== 1) {
            return false;
        }

        const [ content ] = st[pos];

        return content[0] === '*' || content[0]._block !== undefined ||
            (content.length === 1 && isWord(content[0]) && st[pos + 1]?._block !== undefined);
    }

    function parseParams(block) {
        const params = [];
        let variadic = false;

        for (const st of block) {
            if (st.join('') === '...') {
                variadic = true;
                continue;
            }

            const { type, pos } = parseSpecifiers(st);
            const { name, steps, pos: end } = parseDeclarator(st, pos);

            if (end < st.length) {
                throw unexpected(st[end]);
            }

            params.push({ type, name, steps });
        }

        return { params, variadic };
    }

    function parseDeclaration(st) {
        const { type, isTypedef, pos: start } = parseSpecifiers(st);
        const declarators = [];
        let pos = start;

        // Only a struct can stand alone: `struct foo { ... };`.
        while (pos < st.length || (!type.struct && declarators.length === 0)) {
            const { name, steps, pos: end } = parseDeclarator(st, pos);

            if (name === undefined) {
                throw new Error(`Expected a name after ${type.struct ? 'struct' : type.name}`);
            }

            declarators.push({ name, steps });
            pos = end;

            if (pos < st.length && st[pos++] !== ',') {
                throw unexpected(st[pos - 1]);
            }
        }

        return { type, isTypedef, declarators };
    }

    const tokens = tokenize(header);

    filterComments(tokens);
    const [ statements ] = sepStatements(tokens);

    return statements.map(parseDeclaration);
}

// Canonical key for a C type name: word order in a multi-word type is not
// significant in C ('unsigned long int' == 'long unsigned int'), so sort the
// words, keeping the 'struct' tag and any trailing '*' in place.
function formatTypeName(name) {
    if (name.includes(' ')) {
        const mPtr = name.match(/\*+/g);

        name = name.replace(/\*+/g, '');
        let parts = name.split(/\s+/);
        let struct = false;

        if (parts.includes('struct')) {
            parts = parts.filter(e=>e !== 'struct');
            struct = true;
        }

        name = parts.sort().join(' ');

        if (mPtr) {
            name += mPtr[0];
        }

        if (struct) {
            name = 'struct ' + name;
        }
    }

    return name;
}

// A struct that the header mentions without defining it, C's incomplete type. A
// pointer to one is an opaque handle. Everything else needs the layout, which only
// the library knows.
class IncompleteStruct {
    #name;

    constructor(name) {
        this.#name = name;
    }
    get name() {
        return this.#name;
    }
    get size() {
        return this.#fail();
    }
    get ffiType() {
        return this.#fail();
    }
    toBuffer() {
        return this.#fail();
    }
    fromBuffer() {
        return this.#fail();
    }
    #fail() {
        throw new TypeError(`struct ${this.#name} is an incomplete type, the header does not define it`);
    }
}

// The pointers that a list of steps, see parseDeclarator(), starts with.
function countStars(steps) {
    const other = steps.findIndex(step => step !== '*');

    return other === -1 ? steps.length : other;
}

// A function or a pointer to one, which is the same thing in a parameter.
function isCallback(steps) {
    return Boolean(steps.at(-1)?.params || (steps.at(-1) === '*' && steps.at(-2)?.params));
}

// The number between the brackets. Expressions and macros are not evaluated, and taking
// a part of one would give the struct the wrong layout.
function arrayLength(tokens, owner) {
    if (tokens.length === 0) {
        throw new Error(`unsized array member '${owner}' is not supported`);
    }

    const [ , digits ] = /^(0x[\da-f]+|0[0-7]*|[1-9]\d*)[ul]*$/i.exec(tokens.length === 1 ? tokens[0] : '') ?? [];
    const length = digits === undefined ? 0 : parseInt(digits, /^0\d/.test(digits) ? 8 : undefined);

    if (length === 0) {
        throw new Error(`The length of the array '${owner}' must be a positive integer literal`);
    }

    return length;
}

// The translator needs the type constructors and the built-in type aliases from
// ffi.js; taking them as arguments keeps this module importable from there
// without a cycle.
export default function buildAstToSymbols(
    { StructType, ArrayType, PointerType, setPointee, functionPointer, types, typeMap }) {
    // Turn a parsed header into a dlopen() symbol map plus the types the header
    // declared. Nothing here is bound to a library: dlopen() does the binding,
    // so header-declared functions get the same treatment (fast call path
    // included) as hand-written symbol definitions.
    return function astToSymbols(ast) {
        // Every type translated so far, by name and with the pointer level as
        // trailing stars. Seeded with the built-in types, of which char* and void*
        // are mapped to types of their own.
        const known = new Map();
        // What each typedef stands for, as { name, steps }. A typedef is another name for
        // a type and not a type of its own, so it is resolved before anything is looked
        // up in `known`: with `typedef char *Text`, `Text *` is the same as `char **`.
        const typedefs = new Map();
        // What the header itself introduced, which is what the caller gets back: the
        // name it was declared under -> { name, steps }.
        const declared = new Map();
        const unnamed = new Set();

        for (const [ t, aliases ] of typeMap) {
            for (const alias of aliases) {
                known.set(formatTypeName(alias), t);
            }
        }

        const builtins = new Set(known.keys());

        // The name under which `known` or `typedefs` has the type that a declaration
        // starts with. `owner` is what it declares, to name a struct that has no name.
        function typeName({ name, struct }, owner) {
            return struct ? registerStruct(struct, owner) : formatTypeName(name);
        }

        // Applies the steps of a declarator to that type. Returns { name, steps } without
        // typedefs.
        function resolve(name, steps) {
            const alias = typedefs.get(name) ?? { name, steps: [] };

            if (!known.has(alias.name)) {
                throw new Error(`Unknown type ${name}`);
            }

            const stars = steps.slice(0, countStars(steps));
            const spelled = name + stars.join('');

            if (stars.length > 0 && !builtins.has(spelled) && !unnamed.has(name)) {
                declared.set(spelled, { name: alias.name, steps: [ ...alias.steps, ...stars ] });
            }

            return { name: alias.name, steps: [ ...alias.steps, ...steps ] };
        }

        function typeOf({ name, steps }, owner) {
            const step = steps.at(-1);

            if (step === undefined) {
                return known.get(name);
            }

            if (step === '*') {
                const level = countStars(steps.toReversed());
                const pointee = steps.slice(0, -level);

                if (pointee.at(-1)?.params) {
                    return level === 1 ? functionPointer : new PointerType(functionPointer, level - 1);
                }

                if (pointee.length > 0) {
                    return new PointerType(typeOf({ name, steps: pointee }, owner), level);
                }

                const key = name + '*'.repeat(level);

                if (!known.has(key)) {
                    known.set(key, new PointerType(known.get(name), level));
                }

                return known.get(key);
            }

            if (step.array) {
                const element = valueType({ name, steps: steps.slice(0, -1) }, owner);
                const length = arrayLength(step.array, owner);

                // The first dimension is the outermost array: `int[2][3]` has two `int[3]`.
                return new ArrayType(element, length, element.name.replace(/(\[\d+\])*$/, `[${length}]$&`));
            }

            throw new Error(`'${owner}' is a function, which is not a value`);
        }

        // The type of something that holds a value: a member, an argument or a result.
        function valueType(type, owner) {
            const t = typeOf(type, owner);

            if (t instanceof IncompleteStruct) {
                throw new Error(`Incomplete type struct ${t.name}`);
            }

            return t;
        }

        // An array and a function are passed as a pointer.
        function paramType({ name, steps }, owner) {
            if (isCallback(steps)) {
                return types.jscallback();
            }

            return valueType({ name, steps: steps.at(-1)?.array ? steps.with(-1, '*') : steps }, owner);
        }

        function paramTypes(params, owner) {
            const resolved = params.map(({ type, name, steps }) => resolve(typeName(type, name), steps));
            const isVoid = ({ name, steps }) => name === 'void' && steps.length === 0;

            // `f(void)` has no parameters.
            if (params.length === 1 && params[0].name === undefined && isVoid(resolved[0])) {
                return [];
            }

            if (resolved.some(isVoid)) {
                throw new Error(`'${owner}' has a parameter of type void`);
            }

            return resolved.map(type => paramType(type, owner));
        }

        function resultType(type, owner) {
            if (type.steps.at(-1)?.array) {
                throw new Error(`'${owner}' returns an array`);
            }

            const t = valueType(type, owner);

            // The same, but one that dlopen() has a fast path for.
            return t === functionPointer ? types.pointer : t;
        }

        // Returns the name that the struct has in `known`.
        function registerStruct(st, owner) {
            const tag = st.name ?? `__unnamed_struct_${owner}_${unnamed.size}`;
            const name = `struct ${tag}`;

            if (!st.members) {
                if (!known.has(name)) {
                    known.set(name, new IncompleteStruct(tag));
                }

                return name;
            }

            if (st.name) {
                declared.set(name, { name, steps: [] });
            } else {
                unnamed.add(name);
            }

            const fields = [];

            for (const { type, declarators } of st.members) {
                if (declarators.length === 0) {
                    throw new Error(`struct ${tag} has a member without a name`);
                }

                const base = typeName(type, declarators[0].name);

                for (const { name: field, steps } of declarators) {
                    fields.push([ field, valueType(resolve(base, steps), field) ]);
                }
            }

            const type = new StructType(fields, tag);
            const incomplete = known.get(name);

            known.set(name, type);

            // A pointer to the struct can be older than its definition, and always is if
            // it is one of its members.
            if (incomplete) {
                for (const t of known.values()) {
                    if (t instanceof PointerType && t.type === incomplete) {
                        setPointee(t, type);
                    }
                }
            }

            return name;
        }

        const functions = new Map();

        for (const { type, isTypedef, declarators } of ast) {
            const base = typeName(type, declarators[0]?.name);

            if (declarators.length === 0 && type.struct.name) { // struct foo;
                declared.set(base, { name: base, steps: [] });
            }

            for (const { name, steps } of declarators) {
                const resolved = resolve(base, steps);

                if (isTypedef) {
                    typedefs.set(name, resolved);
                    declared.set(name, resolved);
                } else {
                    functions.set(name, resolved);
                }
            }
        }

        const symbols = {};

        // After all types, since a prototype can come before the definition of a struct
        // that it takes or returns by value.
        for (const [ symbol, { name, steps } ] of functions) {
            const { params, variadic } = steps.at(-1) ?? {};

            if (!params) {
                throw new Error(`'${symbol}' is not a function, use dlopen() to bind a variable`);
            }

            if (variadic) {
                throw new Error(`'${symbol}' is variadic, use dlopen() to bind it for the arguments of a call`);
            }

            symbols[symbol] = {
                returns: resultType({ name, steps: steps.slice(0, -1) }, symbol),
                args: paramTypes(params, symbol),
            };
        }

        const declaredTypes = [ ...declared ].map(([ name, type ]) =>
            [ name, isCallback(type.steps) ? types.jscallback() : typeOf(type, name) ]);

        return { symbols, types: new Map(declaredTypes) };
    };
}
