export {};

// The example of the Modules guide.
neko.setImportMap({
    imports: {
        'lodash': './vendor/lodash/index.js',
    },
}, import.meta.dirname);

const main: boolean = import.meta.main;
const paths: string[] = [ import.meta.dirname, import.meta.basename, import.meta.path, import.meta.url ];

// @ts-expect-error
import.meta.main.length;
// @ts-expect-error
import.meta.dirnam;
