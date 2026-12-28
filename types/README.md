# @neko.js/types

To use the typings in your TS project, install it via `npm i @neko.js/types --save-dev`

Then either add `@neko.js/types` to `types` in your `tsconfig.json`, next to the packages it already lists:
```json
{
	"compilerOptions": {
		"types": ["@neko.js/types"]
	}
}
```

If your `tsconfig.json` also sets `typeRoots`, remove it or add `node_modules` to it. Otherwise TypeScript only looks in the directories listed there and reports TS2688.

Or alternatively add `import type {} from '@neko.js/types';` somewhere in your code. Keep the braces: without them, `type` is the name of a default import, which can stay in the JavaScript output and fail at runtime.
