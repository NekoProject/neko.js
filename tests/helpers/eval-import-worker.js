const url = await eval('import("./own-url.js")').then(m => m.default, String);

self.postMessage(url);
