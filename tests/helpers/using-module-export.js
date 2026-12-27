export { early } from './using-module-export-cycle.js';

using resource = { port: 5, [Symbol.dispose]() {} };

export { resource, resource as renamed };

export function read() {
    return resource.port;
}

export default function() {
    return resource.port;
}
