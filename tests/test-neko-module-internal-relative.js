import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// These are paths of a file in the current directory, and not the internal module.
const file = path.join(await neko.realPath('.'), 'tjs:internal', 'core');

for (const specifier of [ './tjs:internal/core', './x/../tjs:internal/core', 'x/../tjs:internal/core' ]) {
    const code = `import("${specifier}").then(() => console.log("loaded"), e => console.log(\`\${e.name}: \${e.message}\`))`;
    const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', code ]);

    assert.eq(stdout, `ReferenceError: could not load '${file}'`, `${specifier} ${stderr}`);
}
