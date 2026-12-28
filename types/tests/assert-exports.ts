import assert from 'neko:assert';
import * as ns from 'neko:assert';
import * as alias from 'tjs:assert';
// @ts-expect-error
import { Assert } from 'neko:assert';
// @ts-expect-error
import { Assert as TjsAssert } from 'tjs:assert';

const sameObject: typeof assert = ns.default;
const sameObjectOfAlias: typeof assert = alias.default;

declare const names: keyof typeof ns | keyof typeof alias;
const defaultOnly: 'default' = names;
