import {mkdir,copyFile,writeFile,readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const target=process.argv.includes('--kit')?'kit-static':process.argv.includes('--static')?'studio-static':'dist';
for(const dir of [target,target+'/src'])await mkdir(dir,{recursive:true});
const put=(file,name)=>copyFile(file,target+'/'+name);
for(const name of ['index.html','studio.css','mark.svg'])await put('preview/'+name,name);
for(const name of ['assets-svg','drawutil','layout','library','qa','renderer','sequence','rig','storyboard','subtitles','theme'])
  await put('src/'+name+'.mjs','src/'+name+'.mjs');
await put('web/app.mjs','app.mjs');
await put('samples/storyboard-v2.json','example.json');
await put('samples/focus/storyboard-focus.json','focus.json');
const deps='preview/node_modules/';
await put(deps+'kokoro-js/dist/kokoro.web.js','kokoro.web.js');
await put(deps+'kokoro-js/LICENSE','kokoro-LICENSE.txt');
for (const name of ['plan.mjs','process.mjs','director.mjs','editor.mjs','speech.mjs','speech-worker.mjs','scenes.mjs'])await put('preview/'+name,name);
await put(deps+'mediabunny/dist/bundles/mediabunny.min.mjs','mediabunny.mjs');
await put(deps+'mediabunny/LICENSE','mediabunny-LICENSE.txt');
for(const name of ['patrick-hand','caveat','noto-sans']){
  const dir=deps+'@fontsource/'+name+'/';
  await put(dir+'files/'+name+'-latin-'+(name==='patrick-hand'?400:700)+'-normal.woff2',name+'.woff2');
  await put(dir+'LICENSE',name+'-LICENSE.txt');
}
await writeFile(target+'/robots.txt','User-agent: *\nDisallow: /\n');
await writeFile(target+'/_headers','/*\n  X-Robots-Tag: noindex, nofollow\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n  X-Frame-Options: DENY\n');
await writeFile(target+'/404.html','<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Page missing · StickFrame</title><link rel="icon" href="/mark.svg"><link rel="stylesheet" href="/studio.css"><main><section><h1>Page not found</h1><a href="/">Return to StickFrame</a></section></main></html>');

// Enable WASM threading only for the studio. Keep the static sample independent.
await writeFile(target+'/_headers',(await readFile(target+'/_headers','utf8'))+
  '  Cross-Origin-Opener-Policy: same-origin\n  Cross-Origin-Embedder-Policy: require-corp\n');

if(target==='studio-static'){
  const html=await readFile('preview/index.html','utf8');
  await writeFile(target+'/index.html',html.replace(/<div id="online" hidden>.*?<\/div>/s,''));
}
