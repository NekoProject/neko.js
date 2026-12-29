import { createHash } from 'neko:hashing';
import { createInterface } from 'neko:readline';

import { assertUncloneable } from './helpers/uncloneable.js';

const server = neko.serve({ port: 0, fetch: () => new Response('') });
const child = neko.spawn([ neko.exePath, '--version' ], { stdout: 'ignore' });
const readline = createInterface({ input: new ReadableStream(), output: new WritableStream() });

assertUncloneable(server, 'Server');
assertUncloneable(child, 'Subprocess');
assertUncloneable(createHash('sha256'), 'Hash');
assertUncloneable(readline, 'ReadlineInterface');

readline.close();
await child.wait();
await server.close();
