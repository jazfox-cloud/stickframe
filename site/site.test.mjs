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

test('unique template links and four populated categories',()=>{
  assert.equal(new Set(templates.map(t=>t.id)).size,19);
  const groups=new Set(templates.map(t=>t.category));
  assert.equal(groups.size,4);
  for(const g of groups)assert.ok(templates.filter(t=>t.category===g).length>=4);
  assert.deepEqual(templates.filter(t=>t.ratio==='portrait').map(t=>t.id),['phone']);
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
  }else{
  assert.match(read('robots.txt'),/Disallow: \//);
  assert.match(read('_headers'),/X-Robots-Tag: noindex/);
  }
  const routes=Array.from(read('sitemap.xml').matchAll(/<loc>https:\/\/stickmankit\.com\/([^<]*)<\/loc>/g),m=>m[1]);
  assert.equal(new Set(routes).size,9);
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
  assert.equal(read('index.html').includes('/analytics.mjs'),process.env.KIT_PUBLIC==='1');
  assert.ok(!read('404.html').includes('/analytics.mjs'));
  assert.match(read('privacy/index.html'),/only if you choose Allow analytics/);
});

import {runInNewContext} from 'node:vm';
function consent(origin='https://stickmankit.com',pathname='/'){
  const elements={},listeners={},tags=[],values={},window={},expired=[];
  window.self=window.top=window;
  window.addEventListener=(k,f)=>listeners[k]=f;
  const el=k=>elements[k]??={hidden:true,focus(){}};
  const document={set cookie(value){expired.push(value)},title:'Maker',querySelector:()=>({href:'https://stickmankit.com'+pathname}),
    getElementById:el,createElement:()=>({}),head:{appendChild:n=>tags.push(n.src)},addEventListener:window.addEventListener};
  const localStorage={getItem:k=>values[k],setItem:(k,v)=>values[k]=v};
  runInNewContext(read('analytics.mjs'),{window,document,localStorage,location:{origin,pathname,search:'?script=do-not-export',hash:'#private'}});
  return {el,tags,listeners,values,expired,events:()=>window.dataLayer?.map(a=>Array.from(a))||[]};
}
test('analytics never starts on previews, unknown paths or before opt-in',()=>{
  for(const c of [consent('https://stickmankit.pages.dev'),consent('http://localhost'),consent(undefined,'/private')]){
    assert.equal(c.el('accept').onclick,undefined);assert.equal(c.events().length,0);
  }
  const c=consent();
  assert.equal(c.tags.length,0);
  assert.equal(c.events()[0][2].analytics_storage,'denied');
  c.el('decline').onclick();c.listeners.animation_preview();
  assert.equal(c.tags.length,0);
  assert.equal(c.events().filter(e=>e[0]==='event').length,0);
});
test('only safe paths and action names are counted, never script text or export filenames',()=>{
  const c=consent();
  c.el('accept').onclick();c.el('accept').onclick();
  assert.equal(c.tags.length,1);
  c.listeners.video_export_ready({detail:'do-not-export.mp4'});
  const events=()=>c.events().filter(e=>e[0]==='event');
  assert.deepEqual(Array.from(events(),e=>e[1]),['page_view','video_export_ready']);
  assert.equal(events()[0][2].page_location,'https://stickmankit.com/');
  assert.doesNotMatch(JSON.stringify(c.events()),/do-not-export|private/);
  for(const k of ['ad_user_data','ad_personalization','ad_storage'])assert.equal(c.events()[1][2][k],'denied');
  c.el('decline').onclick();c.listeners.animation_preview();
  assert.equal(events().length,2);
  assert.deepEqual(Object.values(c.values),['deny']);
});

test('suppress implicit views before tag startup and expire both GA cookie scopes',()=>{
  const c=consent();
  c.el('accept').onclick();
  const commands=c.events(),settings=commands.find(e=>e[0]==='set');
  assert.ok(settings && commands.indexOf(settings)<commands.findIndex(e=>e[0]==='js'));
  assert.equal(settings[1].send_page_view,false);
  assert.equal(settings[1].page_location,'https://stickmankit.com/');
  assert.equal(settings[1].page_referrer,'');
  c.el('decline').onclick();
  assert.equal(c.expired.length,4);
  for(const name of ['_ga','_ga_XSN4S4GN5M']){
    const cookies=c.expired.filter(s=>s.startsWith(name+'=; Max-Age=0; Path=/'));
    assert.equal(cookies.filter(s=>s.endsWith('Domain=stickmankit.com')).length,1);
    assert.equal(cookies.filter(s=>!s.includes('Domain=')).length,1);
  }
});

test('the starter script ships with five distinct, audible mono Heart clips',()=>{
  assert.equal(templates[0].id,'first-run');
  assert.deepEqual(templates[0].lines,[
    'I wave hello to a brand new day.',
    'I walk through the quiet park.',
    'I start running a little faster.',
    'I dance when the run is over.',
    'I cheer for my very first run.'
  ],'Regenerate the matching voice clips when the starter script changes');
  const clips=new Set();
  for(let i=1;i<=5;i++){
    const wav=readFileSync(new URL('first-run/'+i+'.wav',root));
    assert.equal(wav.toString('ascii',0,4),'RIFF');
    assert.equal(wav.readUInt16LE(20),1);
    assert.equal(wav.readUInt16LE(22),1);
    assert.equal(wav.readUInt32LE(24),24000);
    assert.equal(wav.readUInt16LE(34),16);
    assert.equal(wav.readUInt32LE(40),wav.length-44);
    const samples=new Int16Array(wav.buffer,wav.byteOffset+44,(wav.length-44)/2);
    assert.ok(samples.length>24000 && samples.slice(0,12000).some(x=>Math.abs(x)>500));
    clips.add(wav.toString('base64'));
  }
  assert.equal(clips.size,5);
});

for(const [path,id,width,height] of [
  ['/stick-figure-explainer-video/','growth',1280,720],
  ['/stick-figure-animation-for-youtube-shorts/','phone',720,1280]
]){
 test(id+' has a crawlable script, accurate chapter times, matching video and editor links',()=>{
  const html=read(path.slice(1)+'index.html');
  assert.ok(read('sitemap.xml').includes('<loc>https://stickmankit.com'+path+'</loc>'));
  for(const owner of ['index.html','templates/index.html','how-to-make-stick-figure-animation/index.html']){
    assert.ok(read(owner).includes('href="'+path+'"'),owner);
  }
  const template=templates.find(t=>t.id===id);
  assert.equal(template.ratio,width>height?'wide':'portrait');
  assert.ok(html.includes('width="'+width+'" height="'+height+'" src="/'+id+'.mp4"'));
  assert.equal(html.split('href="/?template='+id+'"').length-1,2);
  const parts=[...html.matchAll(/data-start="([\d.]+)"><b>\d<\/b>([^<]+)<\/button>/g)];
  assert.deepEqual(parts.map(m=>m[2]),template.lines);
  let seconds=0;
  for(const [,start,line] of parts){
   assert.equal(start,seconds.toFixed(2));
   seconds+=line.split(' ').length/2.5+.32;
  }
  assert.equal(Math.round(seconds+.13),16);
  assert.ok(html.includes('No watermark'));
 });
 test(id+' respects consent on its own canonical URL',()=>{
  const c=consent(undefined,path);
  const choose=()=>c.listeners.click({target:{closest:()=>({getAttribute:()=> '/?template='+id})}});
  choose();assert.equal(c.tags.length,0);
  c.el('accept').onclick();choose();
  const rows=()=>c.events().filter(e=>e[0]==='event');
  assert.deepEqual(Array.from(rows(),r=>r[1]),['page_view','select_content']);
  assert.equal(rows()[0][2].page_location,'https://stickmankit.com'+path);
  assert.equal(rows()[1][2].item_id,id);
  assert.doesNotMatch(JSON.stringify(rows()),/do-not-export|private/);
  c.el('decline').onclick();choose();assert.equal(rows().length,2);
 });
}
