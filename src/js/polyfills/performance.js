// https://www.w3.org/TR/user-timing/
// Derived from: https://github.com/blackswanny/performance-polyfill

let entries = [];
let marksIndex = Object.create(null);


function checkTimestamp(value) {
    if (value < 0) {
        throw new TypeError(`A timestamp cannot be negative: ${value}`);
    }

    return value;
}

function getMarkTime(name) {
    name = `${name}`;

    if (marksIndex[name] === undefined) {
        throw new SyntaxError(`Failed to execute 'measure' on 'Performance': The mark '${name}' does not exist.`);
    }

    return marksIndex[name].startTime;
}

// Only for options: passed directly, a number is the name of a mark, as the standard has it.
function getOptionTime(value) {
    return typeof value === 'number' ? checkTimestamp(value) : getMarkTime(value);
}

function cloneDetail(detail) {
    return detail === undefined || detail === null ? null : structuredClone(detail);
}

function mark(name, options) {
    name = `${name}`;
    options ??= {};

    if (typeof options !== 'object') {
        throw new TypeError('The options of a mark must be an object');
    }

    const startTime = options.startTime ?? globalThis.performance.now();

    if (typeof startTime !== 'number') {
        throw new TypeError('The startTime of a mark must be a number');
    }

    const mark = {
        name,
        entryType: 'mark',
        startTime: checkTimestamp(startTime),
        duration: 0,
        detail: cloneDetail(options.detail)
    };

    entries.push(mark);
    marksIndex[name] = mark;

    return mark;
}

function measure(name, startOrOptions, endMark) {
    name = `${name}`;
    startOrOptions ??= {};

    const hasOptions = typeof startOrOptions === 'object';
    const { start, end, duration, detail } = hasOptions ? startOrOptions : {};

    if (start !== undefined || end !== undefined) {
        if (endMark !== undefined) {
            throw new TypeError('An end mark cannot be combined with options.start or options.end');
        }

        if (start !== undefined && end !== undefined && duration !== undefined) {
            throw new TypeError('options.start, options.end and options.duration cannot be combined');
        }
    }

    let startTime = 0;
    let endTime;

    if (endMark !== undefined) {
        endTime = getMarkTime(endMark);
    } else if (end !== undefined) {
        endTime = getOptionTime(end);
    } else if (start !== undefined && duration !== undefined) {
        endTime = getOptionTime(start) + getOptionTime(duration);
    } else {
        endTime = globalThis.performance.now();
    }

    if (!hasOptions) {
        startTime = getMarkTime(startOrOptions);
    } else if (start !== undefined) {
        startTime = getOptionTime(start);
    } else if (end !== undefined && duration !== undefined) {
        startTime = endTime - getOptionTime(duration);
    }

    const measure = {
        name,
        entryType: 'measure',
        startTime,
        duration: endTime - startTime,
        detail: cloneDetail(detail)
    };

    entries.push(measure);

    return measure;
}

function selectEntries(predicate) {
    // As in Node.js, marks come before measures with the same startTime.
    return entries.filter(predicate).sort((a, b) =>
        a.startTime - b.startTime || (b.entryType === 'mark') - (a.entryType === 'mark'));
}

function getEntries() {
    return selectEntries(() => true);
}

function getEntriesByType(type) {
    return selectEntries(entry => entry.entryType === type);
}

function getEntriesByName(name, type) {
    name = `${name}`;

    if (type === undefined) {
        return selectEntries(entry => entry.name === name);
    }

    type = `${type}`;

    return selectEntries(entry => entry.name === name && entry.entryType === type);
}

function clearMarks(name) {
    if (typeof name === 'undefined') {
        entries = entries.filter(entry => entry.entryType !== 'mark');
        marksIndex = Object.create(null);
    } else {
        name = `${name}`;
        entries = entries.filter(entry => entry.entryType !== 'mark' || entry.name !== name);
        delete marksIndex[name];
    }
}

function clearMeasures(name) {
    if (typeof name === 'undefined') {
        entries = entries.filter(entry => entry.entryType !== 'measure');
    } else {
        name = `${name}`;
        entries = entries.filter(entry => entry.entryType !== 'measure' || entry.name !== name);
    }
}


Object.defineProperty(globalThis.performance, 'mark', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: mark
});

Object.defineProperty(globalThis.performance, 'measure', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: measure
});

Object.defineProperty(globalThis.performance, 'getEntries', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: getEntries
});

Object.defineProperty(globalThis.performance, 'getEntriesByType', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: getEntriesByType
});

Object.defineProperty(globalThis.performance, 'getEntriesByName', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: getEntriesByName
});

Object.defineProperty(globalThis.performance, 'clearMarks', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: clearMarks
});

Object.defineProperty(globalThis.performance, 'clearMeasures', {
    enumerable: true,
    configurable: false,
    writable: false,
    value: clearMeasures
});
