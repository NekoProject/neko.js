// Goes through the local hours of 2022. Prints the ones that Date does not give back, and the ones that
// exist twice, because the clock is set back, and are not taken as the first of the two.
const HOUR = 3600 * 1000;
const skipped = [];
const notFirst = [];

function local(date) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60 * 1000).toISOString().slice(0, 16);
}

for (let hour = 0; hour < 365 * 24; hour++) {
    const wanted = new Date(Date.UTC(2022, 0, 1, hour)).toISOString().slice(0, 16);
    const date = new Date(2022, 0, 1, hour);

    if (local(date) !== wanted || date.getHours() !== hour % 24) {
        skipped.push(wanted);
    } else if (local(new Date(date.getTime() - HOUR)) === wanted) {
        notFirst.push(wanted);
    }
}

console.log(JSON.stringify({ skipped, notFirst }));
