// All forms of a date that RFC 6265 §5.1.1 knows work in the Expires of a cookie. What is no
// date makes it a session cookie.

import assert from 'neko:assert';

import { keptCookies } from './helpers/kept-cookies.js';

const MONTHS = [ 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec' ];
const tomorrow = new Date(Date.now() + 86400_000);
const yesterday = new Date(Date.now() - 86400_000);

const forms = {
    imf: d => d.toUTCString(),
    rfc850: d => {
        const [ , day, month, year, time ] = d.toUTCString().split(' ');

        return `Monday, ${day}-${month}-${year.slice(2)} ${time} GMT`;
    },
    asctime: d => `Mon ${MONTHS[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2)} ` +
        `${d.toUTCString().split(' ')[4]} ${d.getUTCFullYear()}`,
};
const kept = [];
const cookies = [];

for (const [ name, format ] of Object.entries(forms)) {
    cookies.push(`${name}=1; Expires=${format(tomorrow)}`);
    kept.push(name);
    cookies.push(`${name}-past=1`, `${name}-past=1; Expires=${format(yesterday)}`);
}

// A name that is not known would leave a session cookie.
for (const month of MONTHS) {
    cookies.push(`${month}=1`, `${month}=1; Expires=1 ${month} 2001 0:00:00`);
}

cookies.push('ever=1; Expires=Fri, 31 Dec 9999 23:59:59 GMT');
cookies.push('old=1', 'old=1; Expires=Mon, 01 Jan 1601 00:00:00 GMT');
cookies.push('nodate=1; Expires=0', 'notime=1; Expires=Mon, 01 Jan 2001');
kept.push('ever', 'nodate', 'notime');

assert.eq(await keptCookies(cookies), kept.sort().join(' '));
