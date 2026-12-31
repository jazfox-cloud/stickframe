import {createHash} from 'node:crypto';
import {test} from 'node:test';
import './lessons.test.mjs';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {createCanvas,Path2D} from '@napi-rs/canvas';
import {templates,editorTemplate} from './templates.mjs';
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
    assert.doesNotMatch(read('_headers').split('/qr/*')[0],/X-Robots-Tag: noindex/);
    assert.ok(read('_headers').includes('/qr/*\n  X-Robots-Tag: noindex'));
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
function consent(origin='https://stickmankit.com',pathname='/',sessionStorage=new Map(),search='?script=do-not-export',prior,clock=Date,refer=()=>''){
  const elements={},listeners={},tags=[],values={},window={},expired=[];
  window.self=window.top=window;
  window.addEventListener=(k,f)=>listeners[k]=f;
  const el=k=>elements[k]??={hidden:true,focus(){}};
  // 'allow' in the fixture means a current grant. Use 'legacy' for the pre-source format.
  if(prior)values['sk-analytics-v1']=prior==='allow'?'allow-v2':prior==='legacy'?'allow':prior;
  const document={get referrer(){return refer()},body:{dataset:{clips:read('index.html').match(/data-clips="([^"]+)"/)?.[1],templates:templates.map(t=>t.id).join(' ') }},set cookie(value){expired.push(value)},title:'Maker',querySelector:()=>({href:'https://stickmankit.com'+pathname}),
    getElementById:el,createElement:()=>({}),head:{appendChild:n=>tags.push(n.src)},addEventListener:window.addEventListener};
  const localStorage={getItem:k=>values[k],setItem:(k,v)=>values[k]=v};
  runInNewContext(read('analytics.mjs'),{window,document,localStorage,URL,URLSearchParams,Date:clock,sessionStorage:{getItem:k=>sessionStorage.get(k),setItem:(k,v)=>sessionStorage.set(k,v),removeItem:k=>sessionStorage.delete(k)},location:{origin,pathname,search,hash:'#private'}});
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

test('every template has five audible, distinct Heart clips matched to its script',()=>{
  const html=read('index.html');
  const index=JSON.parse(html.match(/<script id="voiceTracks" type="application\/json">([^<]+)<\/script>/)?.[1]||'{}');
  assert.deepEqual(Object.keys(index).sort(),templates.map(t=>t.id).sort());
  for(const {id,lines} of templates){
    const {url,lengths}=index[id];
    assert.match(url,/^\/voices\/[a-z-]+\.wav\?v=[a-f0-9]{12}$/);
    const bytes=readFileSync(new URL(url.slice(1).split('?')[0],root));
    assert.equal(url,'/voices/'+id+'.wav?v='+createHash('sha256').update(bytes).digest('hex').slice(0,12));
    assert.equal(bytes.readUInt16LE(20),1);
    assert.equal(bytes.readUInt16LE(22),1);
    assert.equal(bytes.readUInt32LE(24),24000);
    assert.equal(bytes.readUInt16LE(34),16);
    assert.equal(lengths.length,lines.length);
    const pcm=new Int16Array(bytes.buffer,bytes.byteOffset+44,(bytes.length-44)/2);
    let pos=0;
    const clips=new Set();
    for(const n of lengths){
      const part=pcm.subarray(pos,pos+n);
      pos+=n;
      assert.ok(n>24000&&part.slice(0,12000).some(x=>Math.abs(x)>500),id);
      assert.ok(part.filter(x=>Math.abs(x)>320).length>6000,id);
      assert.ok(Math.sqrt(part.reduce((sum,x)=>sum+x*x,0)/n)>1200,id);
      clips.add(createHash('sha256').update(part).digest('hex'));
    }
    assert.equal(pos,pcm.length);
    assert.equal(clips.size,lines.length);
  }
});
test('the initial editor, shared image and raw HTML all open on the narrated seed lesson',()=>{
  const home=read('index.html'),seed=templates.find(t=>t.id==='growth');
  for(const id of [null,undefined,'','missing'])assert.equal(editorTemplate(id),seed);
  for(const t of templates)assert.equal(editorTemplate(t.id),t);
  assert.deepEqual([...home.matchAll(/<input aria-label="Scene \d narration"[^>]+value="([^"]+)"/g)].map(m=>m[1]),seed.lines);
  assert.match(home,/property="og:image" content="https:\/\/stickmankit.com\/art\/growth\.webp/);
  assert.match(home,/Play with sound/);
  const mp4=read('stick-figure-explainer-video/index.html').match(/src="(\/growth\.mp4\?v=[a-f0-9]+)"/)[1];
  assert.ok(home.includes('href="'+mp4+'"'));
  assert.doesNotMatch(home,/<video|\bautoplay\b/);
});

test('the original running template keeps five distinct, audible mono Heart clips',()=>{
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
  assert.ok(html.includes('width="'+width+'" height="'+height+'" src="/'+id+'.mp4?v='));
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

test('every rendered editor route counts one choice after consent and none after withdrawal',()=>{
 let count=0;
 for(const path of ['/','/templates/','/how-to-make-stick-figure-animation/','/stick-figure-animation-for-youtube-shorts/','/stick-figure-explainer-video/']){
   const c=consent(undefined,path);
   const html=read(path.slice(1)+'index.html');
   const choices=()=>c.events().filter(row=>row[1]==='select_content');
   for(const [,href,id] of html.matchAll(/<a [^>]*href="(\/\?template=([\w-]+)[^"]*)"/g)){
     const click=()=>c.listeners.click({target:{closest:s=>s==='a[href]'?{getAttribute:()=>href}:null}});
     const n=choices().length;
     click();assert.equal(choices().length,n);
     c.el('accept').onclick();click();assert.equal(choices().length,n+1,href);
     assert.equal(choices().at(-1)[2].item_id,id);
     c.el('decline').onclick();click();assert.equal(choices().length,n+1);
     count++;
   }
 }
 // Two new whiteboard choices on the lesson page and two in the gallery.
 assert.equal(count,53);
});
test('sample and editor events are separate, carry only known context and never accept arbitrary slugs',()=>{
 const tab=new Map();
 const c=consent(undefined,'/how-to-make-stick-figure-animation/',tab);
 const click=href=>c.listeners.click({target:{closest:()=>({getAttribute:()=>href,hasAttribute:()=>true})}});
 const rows=x=>x.events().filter(r=>r[0]==='event');
 c.el('accept').onclick();click('/?template=do-not-export');click('/other.mp4');
 click('/key.mp4');click('/?template=key#portrait');
 assert.deepEqual(Array.from(rows(c),r=>r[1]),['page_view','sample_download_click','select_content']);
 assert.equal(tab.size,1);
 const editor=consent(undefined,'/',tab,'?template=key','allow');
 assert.equal(tab.size,0);
 editor.listeners.editor_first_play();editor.listeners.video_export_ready();
 assert.equal(rows(editor).at(-1)[2].entry_page,'guide');
 assert.equal(rows(editor).at(-1)[2].item_id,'key');
 editor.el('decline').onclick();editor.listeners.editor_first_play();
 assert.equal(rows(editor).length,3);
 click('/?template=key');c.el('decline').onclick();assert.equal(tab.size,0);
 assert.doesNotMatch(JSON.stringify(c.events()),/private|do-not-export|\.mp4/);
 for(const record of [['/', 'key',0],['/','phone',Date.now()],['/invalid','key',Date.now()]]){
   tab.set('sk-next-template',JSON.stringify(record));
   assert.equal(rows(consent(undefined,'/',tab,'?template=key','allow'))[0][2].entry_page,undefined);
 }
});
test('sample download matches its video and tutorial preset is scoped to the guide',()=>{
 for(const [page,id] of [['how-to-make-stick-figure-animation','key'],['stick-figure-animation-for-youtube-shorts','phone'],['stick-figure-explainer-video','growth']]){
   const html=read(page+'/index.html');
   const video=readFileSync(new URL(id+'.mp4',root));
   const url='/'+id+'.mp4?v='+createHash('sha256').update(video).digest('hex').slice(0,12);
   assert.ok(html.includes('download="stickmankit-'+id+'.mp4" href="'+url+'"'));
   assert.ok(html.includes('src="'+url+'"'));
   assert.match(html,/Heart narration/);
   assert.doesNotMatch(html,/no narration|narration off/i);
   const c=consent(undefined,'/'+page+'/');
   c.el('accept').onclick();
   follow(c,url);
   follow(c,url+'&script=private');
   const clicks=c.events().filter(r=>r[1]==='sample_download_click');
   assert.equal(clicks.length,1);
   assert.equal(clicks[0][2].item_id,id);
   assert.doesNotMatch(JSON.stringify(clicks),/private|\.mp4/);
   assert.ok(html.includes('class="sample-error" role="status"'));
   assert.doesNotMatch(html,/Video unavailable|Try again/i);
   assert.equal(html.includes('/?template=key#portrait'),id==='key');
 }
 assert.ok(!read('templates/index.html').includes('#portrait'));
});

test('the template landing page answers script and download questions without adding indexable variants',()=>{
  const page=read('templates/index.html');
  assert.ok(page.includes(templates.length+' five-scene scripts'));
  assert.ok(page.includes('Which template works for a lesson or a short story?'));
  assert.ok(page.includes('What can I edit and download?'));
  assert.ok(!read('sitemap.xml').includes('?template='));
  const stats=read('analytics.mjs');
  assert.ok(stats.includes('editor_first_play'));
  assert.ok(stats.includes('sample_first_play'));
  for(const file of ['index.html','templates/index.html','app.mjs','pages.mjs','sitemap.xml']){
    assert.doesNotMatch(read(file),/labopen|\/lab\/|Test checkout|fixture\.sqlite|Simulate payment/);
  }
});

const shortsPath='/stick-figure-animation-for-youtube-shorts/';
const shortsQuery='?utm_source=youtube&utm_medium=organic_social&utm_campaign=stickmankit_shorts&utm_content=channel_profile';
const promoRows=c=>c.events().filter(e=>e[0]==='event'&&e[1].startsWith('yt_shorts_'));
const follow=(c,href,options={})=>c.listeners.click({...options,target:{closest:()=>({getAttribute:()=>href,hasAttribute:()=>true})}});

test('the channel link counts a consented visitor, then only finished editor exports across internal links',()=>{
  const tab=new Map(),landing=consent(undefined,shortsPath,tab,shortsQuery+'&script=do-not-export');
  follow(landing,'/?template=phone');
  assert.equal(tab.size,0);assert.equal(landing.tags.length,0);
  landing.el('accept').onclick();landing.el('accept').onclick();
  follow(landing,'/phone.mp4');follow(landing,'/templates/');
  assert.deepEqual(Array.from(promoRows(landing),r=>r[1]),['yt_shorts_visit']);
  assert.equal(promoRows(landing)[0][2].page_location,'https://stickmankit.com'+shortsPath);
  const gallery=consent(undefined,'/templates/',tab,'','allow');
  follow(gallery,'/?template=key');
  const maker=consent(undefined,'/',tab,'?template=key','allow');
  maker.listeners.editor_first_play();maker.listeners.animation_preview();
  assert.equal(promoRows(gallery).length+promoRows(maker).length,0);
  for(let n=0;n<2;n++)maker.listeners.video_export_ready({detail:'do-not-export.mp4'});
  assert.equal(maker.events().filter(r=>r[1]==='video_export_ready').length,2);
  assert.deepEqual(Array.from(promoRows(maker),r=>[r[1],r[2].entry_page,r[2].item_id]),[
    ['yt_shorts_export_ready','gallery','key'],['yt_shorts_export_ready','gallery','key']]);
  assert.doesNotMatch(JSON.stringify([landing.events(),gallery.events(),maker.events(),[...tab]]),/utm_|channel_profile|do-not-export|private|\.mp4/);
});

test('ordinary Shorts page views, lookalikes and conflicting campaign parameters never count as YouTube',()=>{
  for(const query of ['', '?utm_source=youtube',shortsQuery.replace('youtube','youtube.fake'),
    shortsQuery.replace('organic_social','paid'),shortsQuery.replace('stickmankit_shorts','other'),
    shortsQuery.replace('channel_profile','private'),shortsQuery+'&utm_content=channel_profile',
    shortsQuery+'&utm_source=unrelated']){
    const tab=new Map(),landing=consent(undefined,shortsPath,tab,query,'allow');
    follow(landing,'/?template=phone');
    const maker=consent(undefined,'/',tab,'?template=phone','allow');
    maker.listeners.video_export_ready();
    assert.equal(maker.events().at(-1)[2].entry_page,'short');
    assert.equal(promoRows(landing).length+promoRows(maker).length,0,query);
  }
});

test('Shorts attribution expires 30 minutes from the visit and never follows a different destination or campaign',()=>{
  for(const reason of ['valid','expired','future','different','other campaign','new tab','expired click','modified']){
    let now=Date.now();
    class Clock extends Date{static now(){return now}}
    const tab=new Map(),landing=consent(undefined,shortsPath,tab,shortsQuery,'allow',Clock);
    assert.equal(promoRows(landing).length,1);
    follow(landing,'/?template=phone',{metaKey:reason==='modified'});
    if(reason==='expired click')now+=60000;
    const search=reason==='different'?'?template=key':reason==='other campaign'?'?template=phone&utm_source=other':'?template=phone';
    const maker=consent(undefined,'/',reason==='new tab'?new Map():tab,search,'allow',Clock);
    now+=reason==='expired'?1800000:reason==='future'?-1:1799999;
    maker.listeners.video_export_ready();
    assert.equal(promoRows(maker).length,reason==='valid'?1:0,reason);
  }
});

test('consent refusal, withdrawal and unavailable storage prevent cross-page source reuse',()=>{
  const tab=new Map(),landing=consent(undefined,shortsPath,tab,shortsQuery);
  landing.el('decline').onclick();follow(landing,'/?template=phone');
  assert.equal(tab.size,0);assert.equal(landing.tags.length,0);
  landing.el('accept').onclick();follow(landing,'/?template=phone');
  assert.equal(promoRows(landing).length,1);
  landing.listeners.storage({key:'sk-analytics-v1',newValue:'deny'});
  assert.equal(tab.size,0);
  const maker=consent(undefined,'/',tab,'?template=phone','allow');
  maker.listeners.video_export_ready();assert.equal(promoRows(maker).length,0);
  const blocked=()=>{throw Error('storage blocked')},none={get:blocked,set:blocked,delete:blocked};
  const page=consent(undefined,shortsPath,none,shortsQuery,'allow');
  follow(page,'/?template=phone');assert.equal(promoRows(page).length,1);
  const editor=consent(undefined,'/',none,'?template=phone','allow');
  editor.listeners.video_export_ready();assert.equal(promoRows(editor).length,0);
  assert.equal(editor.events().at(-1)[1],'video_export_ready');
});

test('a tagged editor works without storage, and withdrawing stops attribution even after consent resumes',()=>{
  const blocked=()=>{throw Error('storage blocked')};
  const c=consent(undefined,'/',{get:blocked,set:blocked,delete:blocked},shortsQuery.replace('channel_profile','01_key')+'&template=key','allow');
  c.listeners.video_export_ready();
  assert.deepEqual(Array.from(promoRows(c),r=>r[1]),['yt_shorts_visit','yt_shorts_export_ready']);
  c.el('decline').onclick();c.listeners.video_export_ready();c.el('accept').onclick();c.listeners.video_export_ready();
  assert.equal(promoRows(c).length,2);
  assert.match(read('privacy/index.html'),/YouTube Shorts/);
  assert.match(read('privacy/index.html'),/30 minutes/);
});

test('the actual phone link consumes the source once, including a first opt-in on the landing page',()=>{
  const tab=new Map(),landing=consent(undefined,shortsPath,tab,shortsQuery);
  landing.el('accept').onclick();
  follow(landing,'/?template=phone');
  assert.doesNotMatch(JSON.stringify([...tab]),/utm_|channel_profile|do-not-export|private/);
  const editor=()=>consent(undefined,'/',tab,'?template=phone','allow');
  const first=editor();first.listeners.video_export_ready();
  assert.equal(tab.size,0);
  assert.equal(promoRows(first)[0][2].entry_page,'short');
  assert.equal(promoRows(first)[0][2].item_id,'phone');
  const direct=editor();direct.listeners.video_export_ready();
  assert.equal(promoRows(direct).length,0);
});

const challenge='?template=phone&challenge=x5';
const xEvents=c=>Array.from(c.events().filter(e=>e[0]==='event'&&e[1].startsWith('x_')),e=>e[1]);
const tiktokQuery='?utm_source=tiktok&utm_medium=organic_social&utm_campaign=stickmankit_tiktok&utm_content=channel_profile';
const socialEvents=c=>Array.from(c.events().filter(e=>e[0]==='event'&&/^(?:yt_shorts_|tiktok_|x_)/.test(e[1])),e=>e[1]);
test('TikTok opt-in counts a tagged visit once and only completed exports across internal links',()=>{
  const tab=new Map(),landing=consent(undefined,'/templates/',tab,tiktokQuery+'&script=secret');
  follow(landing,'/?template=phone');
  assert.equal(tab.size+landing.tags.length,0);
  landing.el('accept').onclick();landing.el('accept').onclick();
  const settings=sourceSettings(landing);
  assert.deepEqual([settings.campaign_source,settings.campaign_medium,settings.campaign_name],
    ['tiktok','organic_social','stickmankit_tiktok']);
  follow(landing,shortsPath);
  const lesson=consent(undefined,shortsPath,tab,'','allow');
  follow(lesson,'/phone.mp4');follow(lesson,'/?template=phone');
  const saved=JSON.stringify([...tab]);
  const editor=consent(undefined,'/',tab,'?template=phone','allow');
  editor.listeners.animation_preview();editor.listeners.editor_first_play();
  assert.deepEqual(socialEvents(landing),['tiktok_visit']);
  assert.deepEqual([...socialEvents(lesson),...socialEvents(editor)],[]);
  for(let n=0;n<2;n++)editor.listeners.video_export_ready({detail:'secret.mp4'});
  assert.deepEqual(socialEvents(editor),['tiktok_export_ready','tiktok_export_ready']);
  assert.equal(editor.events().filter(e=>e[1]==='video_export_ready').length,2);
  assert.equal(tab.size,0);
  assert.doesNotMatch(JSON.stringify([saved,landing.events(),lesson.events(),editor.events()]),/utm_|channel_profile|secret|\.mp4|#private/);
  assert.match(read('privacy/index.html'),/TikTok/);
});
test('campaign and source must match, and a fresh campaign supersedes the pending platform',()=>{
  for(const query of [tiktokQuery.replace('tiktok','youtube'),shortsQuery.replace('youtube','tiktok'),
    tiktokQuery+'&utm_source=youtube',tiktokQuery+'&UTM_CAMPAIGN=other',tiktokQuery+'&ttclid=ad',
    tiktokQuery.replace('channel_profile','99_unknown'),tiktokQuery.replace('organic_social','paid'),
    tiktokQuery+'&challenge=x5',tiktokQuery.replace('tiktok','tiktok.com')]){
    const c=consent(undefined,'/',new Map(),query,'allow');
    c.listeners.video_export_ready({detail:true});
    assert.deepEqual(socialEvents(c),[],query);
  }
  for(const [before,after,expected] of [[shortsQuery,tiktokQuery,'tiktok'],[tiktokQuery,shortsQuery,'yt_shorts']]){
    const tab=new Map(),initial=consent(undefined,'/',tab,before,'allow');
    follow(initial,'/?template=phone');
    const next=consent(undefined,'/',tab,after+'&template=phone','allow');
    next.listeners.video_export_ready({detail:true});
    assert.deepEqual(socialEvents(next),[expected+'_visit',expected+'_export_ready']);
    assert.equal(tab.size,0);
  }
  const tab=new Map();
  follow(consent(undefined,'/templates/',tab,tiktokQuery,'allow'),'/?template=phone');
  const x=consent(undefined,'/',tab,challenge,'allow');
  x.listeners.video_export_ready({detail:true});
  assert.deepEqual(socialEvents(x),['x_challenge_visit','x_ending_changed','x_export_ready']);
});
test('TikTok never inherits an expired, modified, tampered or withdrawn handoff',()=>{
  for(const reason of ['valid','expired','late click','modified','withdrawn','tampered','wrong target','external']){
    let now=Date.now();
    class Clock extends Date{static now(){return now}}
    const tab=new Map(),landing=consent(undefined,'/templates/',tab,tiktokQuery,'allow',Clock);
    follow(landing,'/?template=key#portrait',{ctrlKey:reason==='modified'});
    if(reason==='withdrawn')landing.el('decline').onclick();
    if(reason==='tampered')for(const [key,value] of tab)tab.set(key,value.replace('tiktok','secret'));
    if(reason==='late click')now+=60000;
    const c=consent(undefined,'/',tab,reason==='wrong target'?'?template=phone':'?template=key','allow',Clock,
      ()=>reason==='external'?'https://www.tiktok.com/@secret':'');
    now+=reason==='expired'?1800000:1799999;
    c.listeners.video_export_ready();
    assert.deepEqual(socialEvents(c),reason==='valid'?['tiktok_export_ready']:[],reason);
    assert.doesNotMatch(JSON.stringify(c.events()),/secret/);
  }
});
test('TikTok direct editor links work without storage but never after withdrawal or on plain visits',()=>{
  const blocked=()=>{throw Error('storage blocked')};
  const c=consent(undefined,'/',{get:blocked,set:blocked,delete:blocked},tiktokQuery.replace('channel_profile','01_key')+'&template=key','deny');
  c.listeners.video_export_ready();assert.equal(c.tags.length,0);
  c.el('accept').onclick();c.listeners.video_export_ready();
  c.el('decline').onclick();c.el('accept').onclick();c.listeners.video_export_ready();
  assert.deepEqual(socialEvents(c),['tiktok_visit','tiktok_export_ready']);
  const direct=consent(undefined,'/',new Map(),'','allow',Date,()=> 'https://www.tiktok.com/@secret');
  direct.listeners.video_export_ready();
  assert.deepEqual(socialEvents(direct),[]);
  assert.equal(sourceSettings(direct).campaign_source,'tiktok.com');
  assert.equal(sourceSettings(direct).campaign_name,'recognized_referrer');
  assert.doesNotMatch(JSON.stringify(direct.events()),/secret/);
});
test('a pre-update YouTube handoff is consumed once, never counted as TikTok',()=>{
  const old=[Date.now(),'/?template=phone',Date.now()];
  const tab=new Map([['sk-next-shorts',JSON.stringify(old)]]);
  for(const expected of [['yt_shorts_export_ready'],[]]){
    const editor=consent(undefined,'/',tab,'?template=phone','allow');
    editor.listeners.video_export_ready();
    assert.deepEqual(socialEvents(editor),expected);
  }
});
test('X only accepts a completed phone script with exactly the last line rewritten',async()=>{
  const {changedEnding}=await import('./templates.mjs');
  const original=templates.find(t=>t.id==='phone').lines;
  const phone=fromScript(original.join('\n'));
  assert.equal(changedEnding(phone),false);
  const last=phone.scenes[4];
  for(const text of [original[4].toUpperCase()+'!', 'Short ending', 'One more 5 word test','a '.repeat(20),'length '.repeat(19)]){
    last.narration=text;assert.equal(changedEnding(phone),false);
  }
  last.narration='Your friend hands the phone back and says, "You’re the GPS now."';
  assert.equal(changedEnding(phone),true);
  phone.scenes[0].narration='Two friends meet in the park.';
  assert.equal(changedEnding(phone),false);
});
test('X consented visit, first applied ending and each matching export, no submitted text',()=>{
  const c=consent(undefined,'/',new Map(),challenge);
  const valid={detail:true};
  c.listeners.animation_preview(valid);c.listeners.video_export_ready(valid);
  assert.deepEqual(xEvents(c),[]);
  c.el('accept').onclick();
  c.listeners.animation_preview({detail:'do-not-export'});c.listeners.video_export_ready();
  assert.deepEqual(xEvents(c),['x_challenge_visit']);
  c.listeners.animation_preview(valid);c.listeners.animation_preview(valid);
  c.listeners.video_export_ready({detail:false});
  c.listeners.video_export_ready(valid);c.listeners.video_export_ready(valid);
  assert.deepEqual(xEvents(c),['x_challenge_visit','x_ending_changed','x_export_ready','x_export_ready']);
  assert.equal(promoRows(c).length,0);
  assert.doesNotMatch(JSON.stringify(c.events()),/do-not-export|challenge=x5|template=phone|private/);
  c.el('decline').onclick();c.el('accept').onclick();c.listeners.video_export_ready(valid);
  assert.equal(xEvents(c).length,4);
});
test('X rejects mixed and duplicated tags, wrong templates and unrelated visits',()=>{
  for(const search of ['?template=phone','?challenge=x5',challenge+'5',challenge+'&template=key',challenge+'&challenge=x5',challenge.replace('phone','key'),challenge+shortsQuery.replace('?','&')]){
    const c=consent(undefined,'/',new Map(),search,'allow');
    c.listeners.video_export_ready({detail:true});
    assert.equal(xEvents(c).length+promoRows(c).length,0);
  }
  assert.deepEqual(xEvents(consent(undefined,shortsPath,new Map(),challenge,'allow')),[]);
});
test('X expires in the original document, works without storage and does not inherit a Shorts visit',()=>{
  let now=Date.now();
  const tab=new Map(),landing=consent(undefined,shortsPath,tab,shortsQuery,'allow');
  follow(landing,'/?template=phone');
  const c=consent(undefined,'/',tab,challenge,'allow',class extends Date{static now(){return now}});
  c.listeners.video_export_ready({detail:true});
  assert.deepEqual(xEvents(c),['x_challenge_visit','x_ending_changed','x_export_ready']);
  assert.equal(promoRows(c).length,0);assert.equal(tab.size,0);
  now+=1800000;
  c.listeners.video_export_ready({detail:true});assert.equal(xEvents(c).length,3);
  const blocked=()=>{throw Error('no storage')};
  const d=consent(undefined,'/',{get:blocked,delete:blocked,set:blocked},challenge,'allow');
  d.listeners.storage({key:'sk-analytics-v1',newValue:'deny'});d.listeners.video_export_ready({detail:true});
  assert.deepEqual(xEvents(d),['x_challenge_visit']);
});

test('a failed scene offers one retry at the same cue and clears its message on recovery',async()=>{
  const listeners={},shot={dataset:{start:'6.2'}},failure={hidden:true,
    replaceChildren(...children){this.children=children}};
  const player={volume:1,muted:false,addEventListener:(name,fn)=>listeners[name]=fn,
    load(){this.error=null;this.currentTime=0},
    async play(){if(this.error)throw new Error('missing video');listeners.playing()}};
  const document={createElement:()=>({}),querySelectorAll:q=>q.startsWith('.script-sheet')?[shot]:[],
    querySelector:q=>({'.lesson video,.demo video':player,'.sample-error':failure,'.demo video':player,'#playExample':{},'#sampleUnmute':{}})[q]};
  runInNewContext(read('pages.mjs'),{document,matchMedia:()=>({matches:false})});
  assert.equal(failure.hidden,true);
  player.play=async()=>{player.error={};listeners.error();throw new Error('broken')};
  await shot.onclick();
  assert.equal(failure.hidden,false);
  assert.match(failure.children.join(' '),/Video unavailable/);
  const buttons=failure.children.filter(c=>c.type==='button');
  assert.equal(buttons.length,1);
  player.play=async()=>listeners.playing();
  await buttons[0].onclick();
  assert.equal(player.currentTime,6.2);
  assert.equal(failure.hidden,true);
  assert.equal(failure.children.length,0);
});

const sourceSettings=c=>c.events().find(row=>row[0]==='set')?.[1];
test('only a new opt-in permits reading a referral and attribution precedes the first view',()=>{
  let reads=0;
  const c=consent(undefined,'/',new Map(),'?script=hidden','legacy',Date,()=>{reads++;return 'https://chatgpt.com/c/secret?q=hidden'});
  assert.equal(c.tags.length,0);
  assert.equal(c.el('measureChoice').hidden,false);
  c.listeners.pageshow({persisted:true});assert.equal(c.el('measureChoice').hidden,false);
  c.el('decline').onclick();assert.equal(reads,0);
  c.el('accept').onclick();assert.equal(reads,1);
  const commands=c.events(),settings=sourceSettings(c);
  assert.equal(settings.campaign_source,'chatgpt.com');
  assert.equal(settings.campaign_medium,'referral');
  assert.equal(settings.campaign_name,'recognized_referrer');
  assert.equal(settings.page_referrer,'');
  assert.ok(commands.findIndex(r=>r[0]==='set')<commands.findIndex(r=>r[1]==='page_view'));
  assert.doesNotMatch(JSON.stringify(commands),/secret|hidden|script=|https:\/\/chatgpt/);
  c.el('decline').onclick();c.el('accept').onclick();
  assert.equal(c.events().filter(r=>r[0]==='set').at(-1)[1].campaign_source,null);
  assert.equal(reads,1);
  assert.equal(c.events().filter(r=>r[1]==='page_view').length,1);
});
test('referral labels are fixed, never arbitrary hosts, search terms, organic guesses or ad clicks',()=>{
  for(const [ref,source] of [
    ['https://www.google.com/search?q=secret','google.com'],['https://bing.com/','bing.com'],
    ['https://develif.com/s/secret','develif.com'],['https://launchfree.io/','launchfree.io'],
    ['https://t.co/secret','x.com'],['https://www.youtube.com/watch?v=secret','youtube.com'],
    ['https://chat.openai.com/','chatgpt.com'],['https://chatgpt.com.evil.test/'],['https://chatgpt.com@evil.test/'],
    ['https://evil.test@chatgpt.com/'],['http://chatgpt.com/'],['https://chatgpt.com:8080/'],
    ['https://stickmankit.com/?template=phone'],['https://unlisted.example/'],['not a URL'],['']
  ]){
    const c=consent(undefined,'/',new Map(),'?script=secret','allow',Date,()=>ref);
    assert.equal(sourceSettings(c).campaign_source,source,ref);
    assert.equal(sourceSettings(c).campaign_medium,source?'referral':undefined);
    assert.doesNotMatch(JSON.stringify(c.events()),/secret|unlisted|evil|template=phone/);
    assert.equal(promoRows(c).length+xEvents(c).length,0);
  }
  for(const search of ['?utm_source=unknown','?utm_source=chatgpt.com&utm_medium=cpc','?utm_source=chatgpt.com&utm_source=chatgpt.com','?utm_source=chatgpt.com&UTM_SOURCE=bad','?challenge=wrong','?gclid=private','?msclkid=private','?utm_source=chatgpt.com&gbraid=ad']){
    const c=consent(undefined,'/',new Map(),search,'allow',Date,()=> 'https://www.google.com/');
    assert.equal(sourceSettings(c).campaign_source,undefined,search);
  }
});
test('tagged links take precedence without moving X or Shorts conversions between channels',()=>{
  for(const [search,source,name] of [[challenge,'x','stickmankit_line5'],[shortsQuery,'youtube','stickmankit_shorts'],['?utm_source=chatgpt.com&template=phone','chatgpt.com','chatgpt_link']]){
    const c=consent(undefined,'/',new Map(),search,'allow',Date,()=> 'https://www.google.com/');
    assert.equal(sourceSettings(c).campaign_source,source);
    assert.equal(sourceSettings(c).campaign_name,name);
    assert.equal(sourceSettings(c).campaign_medium,source==='chatgpt.com'?'referral':'organic_social');
    assert.equal(xEvents(c).length,source==='x'?1:0);
    assert.equal(promoRows(c).length,source==='youtube'?1:0);
  }
  const tab=new Map(),landing=consent(undefined,shortsPath,tab,shortsQuery,'allow');
  follow(landing,'/?template=phone');
  const fresh=consent(undefined,'/',tab,'?template=phone','allow',Date,()=> 'https://chatgpt.com/');
  fresh.listeners.video_export_ready();
  assert.equal(promoRows(fresh).length,0);
  assert.equal(fresh.events().find(r=>r[1]==='page_view')[2].entry_page,undefined);
  assert.equal(tab.size,0);
});

test('prior refusals, malformed referrals and ambiguous tags fail closed while the editor stays usable',()=>{
  const tab=new Map();
  const denied=consent(undefined,'/',tab,'','deny',Date,()=>assert.fail('read before consent'));
  assert.equal(denied.el('measureChoice').hidden,true);
  denied.listeners.video_export_ready();
  assert.equal(denied.tags.length,0);
  const broken=consent(undefined,'/',tab,'','allow',Date,()=>{throw Error('blocked')});
  assert.equal(sourceSettings(broken).campaign_source,undefined);
  assert.equal(broken.tags.length,1);
  for(const search of [challenge+'&CHALLENGE=bad',challenge+'&TEMPLATE=key',shortsQuery+'&utm_medium=cpc',shortsQuery+'&UTM_SOURCE=chatgpt.com']){
    const c=consent(undefined,'/',tab,search,'allow');
    assert.equal(sourceSettings(c).campaign_source,undefined);
    assert.equal(promoRows(c).length+xEvents(c).length,0);
  }
  const privacy=read('privacy/index.html');
  assert.match(privacy,/fixed source label/);
  assert.match(privacy,/exclude query strings, referring URLs, scripts/);
  if(process.env.KIT_PUBLIC==='1')assert.match(read('index.html'),/traffic sources/);
});

test('the maker and gallery explain free MP4 export before the first action',()=>{
  const plain=s=>s.replace(/<[^>]+>/g,'').replace(/\s+/g,' ');
  const home=read('index.html'),gallery=read('templates/index.html');
  const hero=plain(home.match(/<section class="heading">(.+?)<\/section>/s)[1]);
  assert.match(hero,/Free Stickman Animation Maker/);
  assert.match(hero,/five English lines/i);
  assert.match(hero,/MP4.*no sign-up.*watermark/i);
  const top=plain(gallery.match(/<section class="heading">(.+?)<\/section>/s)[1]);
  assert.match(top,/Stick Figure Templates/);
  assert.ok(top.includes(templates.length+' five-scene scripts'));
  assert.match(top,/free MP4/i);
  const items=[...gallery.matchAll(/class="card" href="\/\?template=([a-z-]+)"/g)].map(m=>m[1]);
  assert.deepEqual(items.slice(0,2),['growth','phone']);
  assert.deepEqual(items.slice().sort(),templates.map(t=>t.id).sort());
  assert.equal(templates[0].id,'first-run');
});

test('both examples describe the edit and accurate audio options beside the actual script',()=>{
  for(const [id,path] of [['growth','stick-figure-explainer-video'],['phone','stick-figure-animation-for-youtube-shorts']]){
    const html=read(path+'/index.html');
    const lead=html.match(/<div class="demo-title">(.+?)<\/div>/s)[1];
    assert.match(lead,/five English lines/i);
    assert.match(lead,/free MP4/i);
    assert.match(lead,/captions/i);
    assert.match(lead,id==='growth'?/line three/i:/scene four/i);
    assert.match(lead,id==='growth'?/16:9/:/9:16/);
    assert.match(lead,/English narration/i);
    assert.match(html,/90 MB/);
    assert.match(html,/H\.264 and AAC/);
    assert.doesNotMatch(html,/Video unavailable/i);
  }
});

test('visitors receive matching style, player and consent assets when page markup changes',()=>{
  for(const path of ['index.html','templates/index.html','how-to-make-stick-figure-animation/index.html','stick-figure-explainer-video/index.html','stick-figure-animation-for-youtube-shorts/index.html']){
    const html=read(path);
    for(const file of ['kit.css',...(path==='index.html'?['app.mjs','kit.mjs']:['pages.mjs']),...(process.env.KIT_PUBLIC==='1'?['analytics.mjs']:[])]){
      const hash=createHash('sha256').update(read(file)).digest('hex').slice(0,12);
      assert.ok(html.includes('/'+file+'?v='+hash),path+' '+file);
    }
  }
});

test('the HTML starts on Heart and advertises the lesson controls without a silent first state',()=>{
 const html=read('index.html');
 assert.match(html,/id="voiceSel"[^>]*><option value="af_heart"/);
 assert.match(html,/id="lessonChoice" hidden/);
 assert.match(html,/id="playStage"[^>]+disabled/);
 for(const file of ['lesson-stage.mjs','lessons.mjs','voice-level.mjs','plan.mjs','process.mjs']){
  assert.ok(html.includes('/'+file+'?v='+createHash('sha256').update(read(file)).digest('hex').slice(0,12)));
 }
 const gallery=read('templates/index.html');
 assert.equal((gallery.match(/<span>Whiteboard ·/g)||[]).length,3);
 for(const page of ['how-to-make-stick-figure-animation','stick-figure-explainer-video','stick-figure-animation-for-youtube-shorts']){
   const body=read(page+'/index.html');
   assert.doesNotMatch(body,/<video[^>]+(?:autoplay|muted)/);
   assert.ok(body.includes('id="sampleUnmute"'));
   assert.ok(body.includes('id="playExample"'));
 }
});
test('native mute and zero volume offer an explicit recovery, never forced sound',async()=>{
 const listeners={},unmute={},watch={};
 const player={volume:0,muted:true,paused:true,addEventListener:(k,f)=>listeners[k]=f,
   async play(){this.paused=false;listeners.play()}};
 const document={querySelectorAll:()=>[],querySelector:q=>({'.lesson video,.demo video':player,'#playExample':watch,'#sampleUnmute':unmute})[q]};
 runInNewContext(read('pages.mjs'),{document});
 assert.equal(player.muted,true);assert.equal(unmute.hidden,false);
 await watch.onclick();
 assert.equal(player.muted,true);
 unmute.onclick();
 assert.equal(player.muted,false);assert.equal(player.volume,1);assert.ok(unmute.hidden);
 player.volume=0;listeners.volumechange();
 assert.equal(unmute.hidden,false);
});
const clipRows=c=>Array.from(c.events().filter(r=>r[0]==='event'&&/^(yt_shorts|tiktok)_/.test(r[1])),r=>[r[1],r[2].content_id]);

test('a clip visit keeps its own identity at export, separate from the template that gets chosen',()=>{
  const tab=new Map(),arrival=consent(undefined,'/',tab,shortsQuery.replace('channel_profile','wb_seed')+'&template=growth');
  assert.equal(arrival.tags.length,0);
  arrival.el('accept').onclick();arrival.el('accept').onclick();
  assert.deepEqual(clipRows(arrival),[['yt_shorts_visit','wb_seed']]);
  follow(arrival,'/templates/');
  const gallery=consent(undefined,'/templates/',tab,'','allow');
  follow(gallery,'/?template=bounce');
  const make=consent(undefined,'/',tab,'?template=bounce','allow');
  make.listeners.animation_preview();make.listeners.editor_first_play();
  assert.deepEqual([...clipRows(gallery),...clipRows(make)],[]);
  for(let i=0;i<2;i++)make.listeners.video_export_ready({detail:'sensitive-filename.mp4'});
  assert.deepEqual(clipRows(make),Array(2).fill(['yt_shorts_export_ready','wb_seed']));
  assert.equal(make.events().at(-1)[2].item_id,'bounce');
  assert.equal(make.events().filter(r=>r[1]==='video_export_ready').length,2);
  assert.equal(tab.size,0);
  assert.doesNotMatch(JSON.stringify([...arrival.events(),...gallery.events(),...make.events()]),/utm_|sensitive|template=|private|\.mp4/);
});

test('profile traffic is a separate bucket and other sources never get a fabricated clip',()=>{
  for(const [query,expected] of [[shortsQuery,'profile'],[tiktokQuery,'profile'],[tiktokQuery.replace('channel_profile','03_growth'),'03_growth']]){
    const c=consent(undefined,'/',new Map(),query+'&template=growth','allow');
    c.listeners.video_export_ready();
    assert.deepEqual(clipRows(c).map(r=>r[1]),[expected,expected]);
    assert.equal(c.events().find(r=>r[1]==='page_view')[2].content_id,undefined);
  }
  for(const q of ['?template=growth','?utm_content=wb_seed',challenge,'?utm_source=chatgpt.com']){
    const c=consent(undefined,'/',new Map(),q,'allow',Date,()=> 'https://www.youtube.com/shorts/foo');
    c.listeners.video_export_ready();assert.deepEqual(clipRows(c),[]);
  }
});

test('clip labels reject unknown, wrong and ambiguous tags, never echoing arbitrary input',()=>{
  const q=tiktokQuery.replace('channel_profile','wb_ball');
  for(const query of [q+'&template=wheel',q+'&template=bounce&template=bounce',q+'&UTM_CONTENT=wb_seed',q+'&challenge=x5',q+'&ttclid=test',
      q.replace('wb_ball','99_bounce'),q.replace('wb_ball','profile'),q.replace('wb_ball','secret'),q.replace('wb_ball','wb_ball%0a'),q.replace('wb_ball','WB_ball')]){
    const c=consent(undefined,'/',new Map(),query,'allow');c.listeners.video_export_ready();
    assert.deepEqual(clipRows(c),[],query);assert.doesNotMatch(JSON.stringify(c.events()),/secret|utm_/);
  }
});

test('clip handoff resists expired, edited, disallowed and superseded records',()=>{
  const initial=tiktokQuery.replace('channel_profile','wb_wheel');
  for(const kind of ['boundary','denied','withdrawn','tampered','new clip','new channel','unknown campaign','new tab','stale click','valid']){
    let time=Date.now();class Clock extends Date{static now(){return time}}
    const tab=new Map(),c=consent(undefined,'/',tab,initial,kind==='denied'?'deny':'allow',Clock);
    follow(c,'/templates/');
    if(kind==='withdrawn')c.el('decline').onclick();
    if(kind==='denied'||kind==='withdrawn')assert.equal(tab.size,0);
    if(kind==='tampered')tab.set('sk-next-shorts',tab.get('sk-next-shorts').replace('wb_wheel','secret'));
    if(kind==='stale click')time+=60000;
    const query=kind==='new clip'?initial.replace('wb_wheel','wb_ball'):kind==='new channel'?shortsQuery:kind==='unknown campaign'?'?utm_source=unknown':'';
    const page=consent(undefined,'/templates/',kind==='new tab'?new Map():tab,query,'allow',Clock);
    time+=kind==='boundary'?1800000:1799999;
    page.listeners.video_export_ready();
    const expected={'valid':[['tiktok_export_ready','wb_wheel']],'new clip':[['tiktok_visit','wb_ball'],['tiktok_export_ready','wb_ball']],'new channel':[['yt_shorts_visit','profile'],['yt_shorts_export_ready','profile']]};
    assert.deepEqual(clipRows(page),expected[kind]||[],kind);
    assert.doesNotMatch(JSON.stringify(page.events()),/secret/);
  }
});

test('catalogued short links, legacy links and QR files agree with both platforms',()=>{
  const redirects=read('_redirects').trim().split('\n').map(s=>s.split(' '));
  const codes=new Set(),ids=new Set();
  for(const [from,target,status] of redirects){
    assert.equal(status,'302');assert.match(from,/^\/[yt][a-z0-9]+\/?$/);
    const link=new URL(target,'https://stickmankit.com');
    assert.equal(link.origin,'https://stickmankit.com');
    const id=link.searchParams.get('utm_content'),prefix=from.startsWith('/y')?'yt_shorts':'tiktok';
    const c=consent(undefined,link.pathname,new Map(),link.search,'allow');
    c.listeners.video_export_ready();assert.deepEqual(clipRows(c),[[prefix+'_visit',id],[prefix+'_export_ready',id]]);
    if(from.endsWith('/'))continue;
    assert.ok(!codes.has(from));codes.add(from);ids.add(prefix+'/'+id);
    assert.ok(redirects.some(([path,to])=>path===from+'/'&&to===target));
    const png=readFileSync(new URL('qr'+from+'.png',root));
    assert.equal(png.subarray(1,4).toString(),'PNG');assert.ok(png.readUInt32BE(16)>=512);
    assert.equal(png.readUInt32BE(16),png.readUInt32BE(20));
  }
  assert.equal(codes.size,34);assert.equal(ids.size,34);
  for(const [suffix,key,id] of [['seed','growth','wb_seed'],['ball','bounce','wb_ball'],['wheel','wheel','wb_wheel']]){
    for(const source of ['y','t']){
      const dest=new URL(redirects.find(([path])=>path==='/'+source+suffix)[1],'https://stickmankit.com');
      assert.equal(dest.searchParams.get('template'),key);assert.equal(dest.searchParams.get('utm_content'),id);
    }
  }
  assert.match(read('privacy/index.html'),/video code/i);
  assert.doesNotMatch(read('sitemap.xml'),/utm_content|\/qr\//);
});
