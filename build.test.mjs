import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';

test('hosted and offline releases use the reachable browser files and drop obsolete artwork',async t=>{
  const root=await mkdtemp(join(tmpdir(),'data-fighter-build-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const file=name=>join(root,name);
  const run=name=>execFileSync(process.execPath,[file(name)],{cwd:root,stdio:'pipe'});
  await mkdir(file('server'));
  for(const script of ['site-files.mjs','standalone.mjs','build-site.mjs','server/downloads.mjs']){
    await copyFile(new URL(script,import.meta.url),file(script));
  }
  const fixture={
    'index.html':'<html><head><link rel="stylesheet" href="theme.css"></head><body><a href="card.webp" target="_blank" rel="noopener">Download sketch</a><script type="module" src="app.mjs"></script></body></html>',
    'FONT-LICENSE.txt':'Example font notice',
    'theme.css':"@font-face {src: url(display.ttf)}",
    'display.ttf':'font',
    'app.mjs':"import './artwork.mjs'; export {picker} from './fighter-picker.mjs'; export const room=()=>import('./room.mjs'); export const track=import.meta.resolve('./stage.mp3');",
    'fighter-picker.mjs':"import {name} from './roster.mjs'; export const picker=name;",
    'roster.mjs':"export const name='Shreya';",
    'artwork.mjs':"export default './card.webp';",
    'stage.mp3':'music',
    'source-break.mp4':'new clip',
    'taunts.mp4':'taunt showcase',
    'social-card.jpg':'link preview',
    'robots.txt':'crawler policy',
    'full-demo.mp4':'full game demo',
    'show-me-the-prompt.mp4':'original clip',
    'room.mjs':"export const room=true;",
    'card.webp':'first design',
  };
  for(const [name,contents] of Object.entries(fixture))await writeFile(file(name),contents);
  await writeFile(file('private.mjs'),'export default "private"');
  run('build-site.mjs');
  assert.deepEqual((await readdir(file('dist'))).sort(),Object.keys(fixture).sort());
  run('standalone.mjs');
  const html=await readFile(file('Play Data Fighter.html'),'utf8');
  const {imports}=JSON.parse(html.match(/<script type="importmap">(.*?)<\/script>/s)[1]);
  const embedded=name=>Buffer.from(imports['df/'+name].split(',')[1],'base64').toString();
  assert.deepEqual(Object.keys(imports).sort(),Object.keys(fixture).filter(name=>/\.(mjs|mp3)$/.test(name)).map(name=>'df/'+name).sort());
  assert.match(embedded('app.mjs'),/import 'df\/artwork.mjs'; export \{picker\} from 'df\/fighter-picker.mjs'; export const room=\(\)=>import\('df\/room.mjs'\)/);
  assert.match(embedded('app.mjs'),/import\.meta\.resolve\('df\/stage\.mp3'\)/);
  assert.equal(imports['df/stage.mp3'],'data:audio/mpeg;base64,'+Buffer.from('music').toString('base64'));
  assert.match(embedded('fighter-picker.mjs'),/from 'df\/roster.mjs'/);
  assert.match(embedded('artwork.mjs'),/data:image\/webp;base64,/);
  assert.match(html,/<a download="card.webp" href="data:image\/webp;base64,/);
  assert.match(html,/data:font\/ttf;base64,/);
  assert.match(html,/Example font notice/);

  await mkdir(file('dist/obsolete'));
  await writeFile(file('dist/obsolete/old.webp'),'old');
  await writeFile(file('dist/old.webp'),'old');
  await writeFile(file('card.webp'),'updated design');
  run('build-site.mjs');
  assert.deepEqual((await readdir(file('dist'))).sort(),Object.keys(fixture).sort());
  assert.equal(await readFile(file('dist/card.webp'),'utf8'),'updated design');

  await rm(file('card.webp'));
  assert.throws(()=>run('build-site.mjs'));
  assert.equal(await readFile(file('dist/card.webp'),'utf8'),'updated design');
  assert.equal((await readdir(root)).some(name=>name.startsWith('.site-build-')),false);
});
