import {build} from 'vite';
import {readdir,readFile,writeFile} from 'node:fs/promises';
import {brotliCompressSync,gzipSync,constants} from 'node:zlib';
import {createHash} from 'node:crypto';
import path from 'node:path';
const output=path.resolve(process.env.COLOSSUS_DIST_DIR||'dist');
await build({build:{outDir:output}});
const assets=(await readdir(path.join(output,'assets'),{withFileTypes:true,recursive:true}))
  .filter(entry=>entry.isFile())
  .map(entry=>path.relative(output,path.join(entry.parentPath,entry.name)).split(path.sep).join('/')).sort();
for(const entry of await readdir(output,{withFileTypes:true}))if(entry.isFile()&&/\.(?:webp|png|jpe?g|ogg|mp3|wav)$/i.test(entry.name))assets.push(entry.name);
assets.sort();
const worker=await readFile(new URL('./offline-worker.js',import.meta.url),'utf8');
const buildId=createHash('sha256').update(worker).update(await readFile(path.join(output,'index.html'))).update(JSON.stringify(assets)).digest('hex').slice(0,16);
await writeFile(path.join(output,'offline-worker.js'),`const buildId=${JSON.stringify(buildId)};\nconst files=${JSON.stringify(assets)};\n${worker}`);
let original=0,compressed=0;
async function compress(dir){for(const entry of await readdir(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);if(entry.isDirectory()){await compress(file);continue;}if(!/\.(?:js|css|html|json|wasm)$/.test(file))continue;const bytes=await readFile(file);const br=brotliCompressSync(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:5}});const gz=gzipSync(bytes,{level:6});await writeFile(file+'.br',br);await writeFile(file+'.gz',gz);original+=bytes.length;compressed+=br.length;}}
await compress(output);console.log(`Precompressed assets: ${original.toLocaleString()} → ${compressed.toLocaleString()} bytes (Brotli).`);
