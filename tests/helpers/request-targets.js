// Paths and queries that come out of a URL as they went in, and that a server changes the meaning of
// if it takes the escapes out of them.

export const targets = [
    '/a%2Fb%23c?x=1',
    '/a%3Fb',
    '/x?q=a%2Bb%26c%3Dd',
    '/?a%3Db=c',
    '/a?b;c=1+2',
    '/a%2F..%2Fb',
    '/a//b',
    '/a?q=1%0D%0A2%00',
    '/%FF%c3%a9',
    '/a%zz%2',
];
