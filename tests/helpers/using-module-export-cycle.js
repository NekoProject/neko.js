import { read } from './using-module-export.js';

export let early;

try {
    early = read();
} catch (e) {
    early = e.name;
}
