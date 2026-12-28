import path, { basename, join, posix, win32, type IPath, type IPathObject } from 'neko:path';
import * as ns from 'neko:path';
import tjsPath, { posix as tjsPosix } from 'tjs:path';

const separators: string[] = [ path.posix.sep, path.win32.sep, posix.sep, win32.sep, path.win32.posix.sep ];
const alias: IPath[] = [ tjsPath.posix, tjsPosix ];

const name: string = path.basename('/a/b.js', '.js');
const names: string[] = [ basename('/a/b.js'), basename('/a/b.js', '.js'), win32.basename('b.js', undefined) ];
const joined: string = join('a', 'b', 'c');
const parsed: IPathObject = ns.parse('/a/b.js');

// Every property of the object is also an export, and the other way round.
const named: IPath = ns;
const { default: _default, ...rest } = ns;
const properties: Record<keyof typeof rest, unknown> = path;

// @ts-expect-error
import { matchesGlob } from 'neko:path';
// @ts-expect-error
ns.matchesGlob;
// @ts-expect-error
path.matchesGlob;
// @ts-expect-error
path.basename('/a/b.js', 1);
// @ts-expect-error
path.posix = path.win32;
