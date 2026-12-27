# @neko.js/types

To use the typings in your TS project, install it via `npm i @neko.js/types --save-dev`

Then either add `node_modules/@neko.js/types` to the `typeRoots` in your `tsconfig.json`:
```json
"typeRoots": [
	"node_modules/@neko.js/types",
	"node_modules/@types"
]
```

Or alternatively add `import type from '@neko.js/types';` somewhere in your code.
