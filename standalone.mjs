import {readFileSync, writeFileSync} from 'node:fs';
import {extname} from 'node:path';
import {local, mediaTypes, publicFiles, read, reference} from './site-files.mjs';

function embed(name) {
  const type = mediaTypes[extname(name)];
  return 'data:' + type + ';base64,' + readFileSync(local(name)).toString('base64');
}
function inline(name) {
  return read(name).replace(reference, (_, file) =>
    /\.(?:mjs|mp3)$/.test(file) ? 'df/' + file : embed(file));
}

const imports = {};
for (const name of publicFiles) {
  // Resolve the chosen recording separately so the audio module stays small.
  if (name.endsWith('.mp3')) {
    imports['df/' + name] = embed(name);
    continue;
  }
  if (!name.endsWith('.mjs')) continue;
  const encoded = Buffer.from(inline(name)).toString('base64');
  imports['df/' + name] = 'data:text/javascript;base64,' + encoded;
}

const map = '<script type="importmap">' + JSON.stringify({imports}) + '</script>';
const license = '<script type="text/plain" id="font-license">' + read('FONT-LICENSE.txt').trimEnd().replace(/[ \t]+$/gm, '') + '</script>';
const html = read('index.html')
  .replace(/<link rel="stylesheet" href="([\w-]+\.css)">/g,
    (_, name) => '<style>' + inline(name) + '</style>')
  .replace(/href="([\w-]+\.webp)" target="_blank" rel="noopener"/g,
    (_, name) => 'download="' + name + '" href="' + embed(name) + '"')
  .replace(/<script type="module" src="([\w-]+\.mjs)"><\/script>/, (_, entry) =>
    map + '<script type="module">import "df/' + entry + '"</script>')
  .replace('</head>', () => license + '</head>');
writeFileSync(local('Play Data Fighter.html'), html);
