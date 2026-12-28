import uuid, { v3, v7, validate, type Version7Options } from 'neko:uuid';
import * as ns from 'neko:uuid';
import tjsUuid, { v7 as tjsV7 } from 'tjs:uuid';

const valid: boolean = validate(v7());
const options: Version7Options = { msecs: 0 };
const id: string = uuid.v7(options);
const bytes: Uint8Array = uuid.v7(options, new Uint8Array(16));
const named: string = uuid.v3('hello', uuid.v3.DNS) + v3('hello', v3.URL);

const allNamed: Omit<typeof ns, 'default'> = uuid;
const nothingElse: { [K in keyof typeof uuid]: (typeof ns)[K] } = ns;

const alias: typeof uuid = tjsUuid;
const aliasNamed: typeof v7 = tjsV7;

// @ts-expect-error
uuid.v8();
// @ts-expect-error
uuid.default;
// @ts-expect-error
uuid.v3('hello');
