import {copyFileSync, mkdtempSync, renameSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {local, publicFiles} from './site-files.mjs';

const staged = mkdtempSync(local('.site-build-'));
try {
  for (const name of publicFiles) copyFileSync(local(name), join(staged, name));
  // Finish all copies before replacing the previous build.
  rmSync(local('dist'), {recursive: true, force: true});
  renameSync(staged, local('dist'));
} finally {
  rmSync(staged, {recursive: true, force: true});
}
