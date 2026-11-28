import {readFileSync} from 'node:fs';
import {clips, previewFiles} from './server/downloads.mjs';

export const local = name => new URL(name, import.meta.url);
export const read = name => readFileSync(local(name), 'utf8');
// The game references flat files in quoted HTML attributes, JS strings, and CSS url().
export const mediaTypes = {'.jpg':'image/jpeg', '.ttf':'font/ttf', '.webp':'image/webp', '.mp3':'audio/mpeg'};
export const reference = /(?<=["'(])(?:\.\/)?([\w.-]+\.(?:css|mjs|ttf|webp|mp3))(?=["')])/g;

const files = new Set(['index.html', 'FONT-LICENSE.txt', ...clips, ...previewFiles]);
for (const name of files) {
  if (!/\.(html|css|mjs)$/.test(name)) continue;
  for (const [, dependency] of read(name).matchAll(reference)) files.add(dependency);
}
export const publicFiles = [...files];
