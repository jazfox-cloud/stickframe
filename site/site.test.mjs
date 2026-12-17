import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createCanvas,Path2D} from '@napi-rs/canvas';
import {templates} from './templates.mjs';
import {wideStage} from './stage.mjs';
import {fromScript} from '../preview/scenes.mjs';
import {check} from '../preview/director.mjs';
import {setPath2D} from '../src/library.mjs';
import {normalizeStoryboard} from '../src/storyboard.mjs';
import {buildCues} from '../src/subtitles.mjs';
import {prepareScene,renderFrame} from '../src/renderer.mjs';
import {getTheme} from '../src/theme.mjs';
globalThis.Path2D=Path2D;
setPath2D(Path2D);
const root=new URL('../kit-static/',import.meta.url);
const read=file=>readFileSync(new URL(file,root),'utf8');

test('template links and four balanced categories',()=>{
  assert.equal(new Set(templates.map(t=>t.id)).size,16);
  const groups=new Set(templates.map(t=>t.category));
  assert.equal(groups.size,4);
  for(const g of groups)assert.equal(templates.filter(t=>t.category===g).length,4);
  const page=read('templates/index.html');
  for(const {id,lines} of templates){
    assert.ok(page.includes('href="/?template='+id+'"'));
    for(const line of lines)assert.ok(page.includes('<li>'+line+'</li>'));
  }
});
test('index directives match the build, pages have local assets and valid links',()=>{
  const live=process.env.KIT_PUBLIC==='1';
  if(live){
    assert.match(read('robots.txt'),/User-agent: \*\nAllow: \/\nSitemap: https:\/\/stickmankit\.com\/sitemap.xml/);
    assert.doesNotMatch(read('_headers'),/X-Robots-Tag: noindex/);
    assert.match(read('_redirects'),/stickmankit\.pages\.dev\/\* https:\/\/stickmankit\.com\/:splat 301/);
  }else{
  assert.match(read('robots.txt'),/Disallow: \//);
  assert.match(read('_headers'),/X-Robots-Tag: noindex/);
  }
  const routes=Array.from(read('sitemap.xml').matchAll(/<loc>https:\/\/stickmankit\.com\/([^<]*)<\/loc>/g),m=>m[1]);
  assert.equal(new Set(routes).size,7);
  for(const url of [...routes,'404.html']){
    const html=read(url==='404.html'?url:url+'index.html');
    assert.equal(html.match(/<h1>/g)?.length,1);
    assert.equal(html.includes('name="robots" content="noindex,nofollow"'),!live||url==='404.html');
    assert.equal(html.includes('href="mailto:contact@stickmankit.com"'),live);
    assert.match(html,/apple-touch-icon/);
    if(url!=='404.html')assert.ok(html.includes('rel="canonical" href="https://stickmankit.com/'+url+'"'));
    for(const [,path] of html.matchAll(/(?:src|href|poster)="([^"]+)"/g)){
      if(path.startsWith('https://stickmankit.com/')||path==='mailto:contact@stickmankit.com')continue;
      assert.match(path,/^\/(?!\/)|^#/);
      const local=path.split(/[?#]/)[0].slice(1);
      assert.ok(existsSync(new URL(!local||local.endsWith('/')?local+'index.html':local,root)),path);
    }
    assert.doesNotMatch(html,/id="online"|id="ask"|googletagmanager|cloudflareinsights/);
  }
});
test('five lines and unverified numbers are checked before rendering',()=>{
  assert.throws(()=>fromScript('Hello'),/five/i);
  assert.throws(()=>fromScript(['More than 90% of people run.',...templates[0].lines.slice(1)].join('\n')),/numbers/i);
});
for(const {id,lines} of templates)test(id+' validates at 24 and 30 fps and draws all scenes in both ratios',()=>{
  const raw=fromScript(lines.join('\n'));
  const b=normalizeStoryboard(raw);
  assert.deepEqual(b.scenes.map(s=>s.narration),lines);
  const narration=lines.map(line=>line.split(' ').length/2.5);
  const sceneDurs=narration.map((s,i)=>s+(i===4?.45:.32));
  const sceneCues=lines.map((line,i)=>buildCues(line,narration[i]));
  for(const fps of [24,30])check(raw,b,{fps,sceneDurs,sceneCues});
  let previous={};
  b.scenes.forEach((scene,i)=>{
    const prep=prepareScene(scene,sceneDurs[i],previous);
    previous=prep.endPoses;
    for(const wide of [true,false]){
      const c=createCanvas(wide?384:216,wide?216:384);
      const ctx=c.getContext('2d');ctx.scale(.2,.2);
      const styles=id==='first-run'?['color','bw','whiteboard','modern']:['color'];
      for(const style of styles){
        ctx.clearRect(0,0,1920,1920);
        renderFrame(ctx,prep,b.characters,sceneDurs[i]/2,getTheme(style),45,
          {stage:wide?wideStage:undefined,cues:sceneCues[i]});
        for(const x of [1,c.width-2])assert.equal(ctx.getImageData(x,2,1,1).data[3],255);
        assert.equal(ctx.getTransform().e,0);
      }
    }
  });
});
test('Pages build includes the real mobile icons and rejects regressions in isolation and host rules',()=>{
  const bytes=name=>readFileSync(new URL(name,root));
  for(const n of [16,32,180]){
    const data=bytes(n===180?'apple-touch-icon.png':'favicon-'+n+'.png');
    assert.equal(data.readUInt32BE(16),n);
    assert.equal(data.readUInt32BE(20),n);
  }
  const ico=bytes('favicon.ico');
  assert.equal(ico.readUInt16LE(2),1);
  assert.equal(ico.readUInt16LE(4),3);
  [16,32,48].forEach((size,i)=>{
    assert.equal(ico[6+16*i],size);
    assert.equal(ico.readUInt32BE(ico.readUInt32LE(18+16*i)+16),size);
  });
  assert.ok(read('_headers').includes('Cross-Origin-Embedder-Policy: require-corp'));
  assert.ok(read('_headers').includes('Cross-Origin-Opener-Policy: same-origin'));
  assert.equal(read('_redirects').trim(),process.env.KIT_PUBLIC==='1'?
    ['stickmankit.pages.dev','www.stickmankit.com'].map(h=>'https://'+h+'/* https://stickmankit.com/:splat 301').join('\n'):'');
});
