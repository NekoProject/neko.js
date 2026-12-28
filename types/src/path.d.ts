/**
 * Utilities for working with paths.
 *
 * This module is an adaptation of the [NodeJS path module](https://nodejs.org/docs/latest-v18.x/api/path.html).
 *
 * ```js
 * import path from 'neko:path';
 *
 * const full = path.join('/home', 'user', 'docs', 'file.txt');
 * console.log(path.dirname(full));  // '/home/user/docs'
 * console.log(path.basename(full)); // 'file.txt'
 * console.log(path.extname(full));  // '.txt'
 * ```
 *
 * Each property of the default export can also be imported by name. `posix` and `win32` work with the
 * paths of one platform, whichever platform the program runs on:
 *
 * ```js
 * import { basename, win32 } from 'neko:path';
 *
 * console.log(basename('/home/user/file.txt', '.txt')); // 'file'
 * console.log(win32.join('C:\\docs', 'file.txt'));      // 'C:\\docs\\file.txt'
 * ```
 *
 * @module neko:path
 */

declare module 'neko:path'{
    export interface IPathObject {
        dir: string;
        root: string;
        base: string;
        name: string;
        ext: string;
    }

    export interface IPath {
        readonly delimiter: string;
        readonly sep: string;
        readonly posix: IPath;
        readonly win32: IPath;

        basename(path: string, suffix?: string): string;
        dirname(path: string): string;
        extname(path: string): string;
        format(pathObj: IPathObject): string;
        isAbsolute(path: string): boolean;
        join(...paths: string[]): string;
        normalize(path: string): string;
        parse(path: string): IPathObject;
        relative(from: string, to: string): string;
        resolve(...paths: string[]): string;
        toNamespacedPath(path: string): string;
    }

    export const delimiter: string;
    export const sep: string;
    export const posix: IPath;
    export const win32: IPath;

    export function basename(path: string, suffix?: string): string;
    export function dirname(path: string): string;
    export function extname(path: string): string;
    export function format(pathObj: IPathObject): string;
    export function isAbsolute(path: string): boolean;
    export function join(...paths: string[]): string;
    export function normalize(path: string): string;
    export function parse(path: string): IPathObject;
    export function relative(from: string, to: string): string;
    export function resolve(...paths: string[]): string;
    export function toNamespacedPath(path: string): string;

    const path: IPath;
    export default path;
}
