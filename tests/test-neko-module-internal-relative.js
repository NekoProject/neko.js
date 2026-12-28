import assert from 'neko:assert';
import path from 'neko:path';

import { runProgram } from './helpers/run-program.js';


// Code run with `neko eval` has no directory, so nothing comes before the name
// in these paths. They are still paths of a file, and not the internal module.
for (const specifier of [ './tjs:internal/core', './x/../tjs:internal/core', 'x/../tjs:internal/core' ]) {
    const code = `import("${specifier}").then(() => console.log("loaded"), e => console.log(\`\${e.name}: \${e.message}\`))`;
    const { stdout, stderr } = await runProgram([ neko.exePath, 'eval', code ]);
    const file = [ '.', 'tjs:internal', 'core' ].join(path.sep);

    assert.eq(stdout, `ReferenceError: could not load '${file}'`, `${specifier} ${stderr}`);
}
