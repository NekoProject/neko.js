---
sidebar_position: 3
title: TypeScript
---

# TypeScript

neko.js provides TypeScript type definitions via the [@neko.js/types](https://www.npmjs.com/package/@neko.js/types) npm package.

## Installation

```bash
npm install @neko.js/types --save-dev
```

This package includes type definitions for all neko.js APIs, enabling autocompletion and type checking in your editor.

## Transpiling

neko.js doesn't run TypeScript directly, `.ts` files need to be transpiled to JavaScript first. The recommended approach is to use [esbuild](https://esbuild.github.io/), which handles both TypeScript type stripping and bundling in a single fast step.

See the [Code Bundling](guides/code-bundling.md) guide for the full setup.
