import assert from 'neko:assert';


// The results are those of node:assert in Node.js 24, except that a regular expression can also match
// the message alone.
const raise = value => () => {
    throw value;
};

class CodeError extends Error {
    constructor(message, code) {
        super(message);
        this.code = code;
    }
}

const boom = new CodeError('boom', 'E1');

const passes = {
    'any exception': [ raise(boom) ],
    'undefined': [ raise(undefined) ],
    'undefined and a regular expression': [ raise(undefined), /undefined/ ],
    'a symbol': [ raise(Symbol('a')), /Symbol\(a\)/ ],
    'the string of the error': [ raise(boom), /^Error: boom$/ ],
    'the message': [ raise(boom), /^boom$/ ],
    'the class': [ raise(boom), CodeError ],
    'a parent class': [ raise(boom), Error ],
    'a validation function': [ raise(boom), e => e.code === 'E1' ],
    'properties': [ raise(boom), { message: /oo/, code: 'E1' } ],
    'an error': [ raise(new RangeError('a')), new RangeError('a') ],
    'a description': [ raise(boom), 'description' ],
    'a description first': [ raise(boom), 'description', /boom/ ]
};

const fails = {
    'nothing thrown': [ () => {} ],
    'nothing thrown, /undefined/': [ () => {}, /undefined/ ],
    'nothing thrown, /.*/': [ () => {}, /.*/ ],
    'nothing thrown, class': [ () => {}, Error ],
    'nothing thrown, validation function': [ () => {}, () => true ],
    'nothing thrown, properties': [ () => {}, { message: 'a' } ],
    'an object without a message': [ raise({}), /undefined/ ],
    'undefined and a class': [ raise(undefined), Error ],
    'another message': [ raise(boom), /other/ ],
    'another class': [ raise(boom), TypeError ],
    'a DOMException': [ raise(boom), DOMException ],
    'a validation function that returns a truthy value': [ raise(boom), () => 1 ],
    'another property': [ raise(boom), { message: 'boom', code: 'E2' } ],
    'a missing property': [ raise(boom), { path: undefined } ],
    'a string and properties': [ raise('boom'), { message: 'boom' } ],
    'an error with another message': [ raise(boom), new Error('other') ],
    'an error with another name': [ raise(new TypeError('a')), new Error('a') ]
};

const invalid = {
    'no function': [ undefined ],
    'a promise': [ Promise.resolve() ],
    'no function and a regular expression': [ undefined, /function/ ],
    'a number as the expected exception': [ raise(boom), 1 ],
    'an empty object as the expected exception': [ raise(boom), {} ]
};

for (const [ result, cases ] of Object.entries({ passed: passes, AssertionError: fails, TypeError: invalid })) {
    for (const [ name, args ] of Object.entries(cases)) {
        let actual = 'passed';

        try {
            assert.throws(...args);
        } catch (e) {
            actual = e.name;
        }

        assert.is(actual, result, name);
    }
}
