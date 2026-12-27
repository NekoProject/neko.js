neko.setImportMap({ imports: { 'tjs:internal/path': 'tjs:internal/core' } }, import.meta.dirname);

const { default: path } = await import('neko:path');

self.postMessage({ join: typeof path.join, evalScript: typeof path.evalScript });
