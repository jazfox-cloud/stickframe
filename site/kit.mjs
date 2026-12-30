import {templates} from './templates.mjs';
import {icon} from './icons.mjs';
import {renderFrame} from '../src/renderer.mjs';
import {getTheme} from '../src/theme.mjs';
import {wideStage} from './stage.mjs';
export {wideStage};
export {changedEnding} from './templates.mjs';
const $=id=>document.getElementById(id);
const fields=[...document.querySelectorAll('.row input')];
export const wide=()=>$('ratio').value==='wide';
export const captions=()=>$('captions').getAttribute('aria-pressed')==='true';
export const soundOn=()=>$('sound').getAttribute('aria-pressed')==='true';
export const voiceTemplate=script=>templates.find(t=>t.lines.join('\n')===script);
export async function starterVoice({id,lines},cache){
  const {url,lengths}=JSON.parse($('voiceTracks').textContent)[id];
  const response=await fetch(url,{signal:AbortSignal.timeout(12000)});
  if(!response.ok)throw Error('Missing template audio');
  const decoder=new OfflineAudioContext(1,1,24000);
  const audio=await decoder.decodeAudioData(await response.arrayBuffer());
  if(audio.sampleRate!==24000||audio.length!==lengths.reduce((a,b)=>a+b,0))throw Error('Incomplete template audio');
  let start=0;
  const clips=lines.map((line,i)=>{
    const samples=audio.getChannelData(0).slice(start,start+lengths[i]);
    start+=lengths[i];
    if(!samples.some(x=>Math.abs(x)>.02))throw Error('Silent template audio');
    return ['af_heart\n'+line,{samples,sampleRate:audio.sampleRate}];
  });
  // Commit only after all five lines decode, so retry can't mix old and new takes.
  for(const [key,clip] of clips)cache.set(key,clip);
}
const time=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
export function position(t,total,i){
  $('scrub').value=t;
  $('scrub').style.setProperty('--played',(100*t/total)+'%');
  $('timeLabel').textContent=time(t)+' / '+time(total);
  fields.forEach((el,n)=>el.parentNode.classList.toggle('current',n===i));
}
export function transport(on){
  const b=$('playBtn');
  b.setAttribute('aria-label',on?'Pause':'Play');
  b.innerHTML=on?'<svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor"><rect x="4" y="2" width="4" height="14" rx="1"/><rect x="11" y="2" width="4" height="14" rx="1"/></svg>':icon('play',19)
}
export function sync(busy,dirty,timeline){
  fields.forEach(el=>el.disabled=busy);
  for(const id of ['paste','clear','expand','sound','captions','playBtn','scrub'])$(id).disabled=busy;
  $('download').disabled=busy||dirty||!timeline;
  $('exportBtn').disabled=busy||dirty||!timeline;
  const missing=$('voiceSel').value&&timeline?.scenes.some(s=>!s.audio);
  const bundled=$('voiceSel').value==='af_heart'&&voiceTemplate($('script').value.trim());
  $('voiceNote').hidden=!!bundled||!$('voiceSel').value||(!dirty&&!missing);
  $('generate').innerHTML=busy&& !$('exportDialog').open?'Preparing video…':icon('spark',22)+'Animate video';
  $('mobileExport').disabled=$('download').disabled;
  if(!timeline)return;
  $('exportInfo').textContent=(wide()?'Landscape':'Portrait')+' · '+timeline.total.toFixed(1)+' seconds · '+(missing?'Press Play to prepare your voice.':$('voiceSel').value?'Narrated':'No narration');
  if(missing)$('mobileExport').disabled=$('download').disabled=true;
}
export function strip(timeline,raw,style){
  const reviews=[];
  timeline.scenes.forEach(({prep,sceneDur},i)=>{
    const el=$('sceneList').children[i],btn=el.firstElementChild,edit=el.lastElementChild;
    const thumb=document.createElement('canvas');
    thumb.width=wide()?288:162;thumb.height=wide()?162:288;
    const c=thumb.getContext('2d');c.scale(.15,.15);
    renderFrame(c,prep,raw.characters,sceneDur*.51,getTheme(style),0,wide()?{stage:wideStage}:{});
    const n=document.createElement('b');n.textContent=i+1;
    btn.replaceChildren(thumb,n);
    btn.title='Play scene '+(i+1);
    edit.innerHTML=icon('pen',14);edit.title='Edit scene '+(i+1);
    el.children[1].hidden=true;
    if(raw.scenes[i]._review)reviews.push(i+1);
  });
  $('review').hidden=!reviews.length;
  $('review').textContent='Check the artwork in '+(reviews.length>1?'scenes ':'scene ')+reviews.join(', ')+'. Use the pencil to edit a scene.';
}
export function setLines(script){
  script.split('\n').forEach((s,i)=>fields[i].value=s);
  $('script').value=script;
}
export function showPlayer(){
  if(matchMedia('(max-width:880px)').matches)$('preview').scrollIntoView({block:'center'});
}
export function bind({stopPlayback,clearDownload,redraw,seek,fromScript,setSound}){
  const template=templates.find(t=>t.id===new URLSearchParams(location.search).get('template'))||templates[0];
  const initial=template.lines.join('\n');
  setLines(initial);
  function update(){
    $('script').value=fields.map(el=>el.value.trim()).join('\n');
    $('script').dispatchEvent(new Event('input'));
  }
  fields.forEach((el,i)=>{
    el.oninput=update;
    el.onfocus=()=>seek(i);
    el.onpaste=e=>{
      const s=e.clipboardData.getData('text/plain').trim();
      if(s.includes('\n')){e.preventDefault();paste(s)}
    };
  });
  function paste(s){
    $('batch').value=s;$('pasteError').textContent='';$('pasteDialog').showModal();$('batch').focus();
  }
  $('paste').onclick=()=>paste('');
  $('useLines').onclick=()=>{
    try{
      const script=$('batch').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).join('\n');
      fromScript(script);setLines(script);update();$('pasteDialog').close();
    }catch(e){$('pasteError').textContent=e.message}
  };
  $('clear').onclick=()=>{
    if(fields.map(e=>e.value).join('\n')!==initial&&!confirm('Clear the current script?'))return;
    fields.forEach(e=>e.value='');update();fields[0].focus();
  };
  $('mobileExport').onclick=$('download').onclick=()=>{stopPlayback();$('exportDialog').showModal()};
  $('exportDialog').oncancel=e=>{if(!$('exportCancelBtn').hidden)e.preventDefault()};
  document.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>{
    if(b.closest('dialog').id!=='exportDialog'||$('exportCancelBtn').hidden)b.closest('dialog').close()
  });
  const viewer=document.querySelector('.viewer');
  $('expand').onclick=()=>{
    const on=viewer.classList.toggle('expanded');
    document.body.classList.toggle('zoom',on);
    $('expand').innerHTML=icon(on?'close':'expand',19);
    $('expand').title=on?'Close preview':'Expand preview';$('expand').setAttribute('aria-label',$('expand').title);
    for(const el of document.querySelectorAll('header,.heading,.editor,.below,.suggest,.faq,footer'))el.inert=on;
    $('expand').focus();
  };
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&viewer.classList.contains('expanded')&&!document.querySelector('dialog[open]'))$('expand').click();
  });
  function sizePreview(){
    viewer.classList.toggle('portrait',!wide());
    $('preview').width=wide()?1920:1080;
    $('preview').height=wide()?1080:1920;
  }
  $('ratio').value=template.id==='key' && location.hash==='#portrait' ? 'portrait' : template.ratio;
  sizePreview();
  $('ratio').onchange=()=>{
    stopPlayback();clearDownload();sizePreview();redraw();
  };
  $('captions').onclick=()=>{
    $('captions').setAttribute('aria-pressed',String(!captions()));clearDownload();redraw()
  };
  $('sound').onclick=()=>{
    const on=!soundOn();
    $('sound').setAttribute('aria-pressed',String(on));
    $('sound').title=on?'Mute preview':'Unmute preview';
    $('sound').innerHTML=icon(on?'audio':'mute',20);
    setSound(on);
  };
  return initial;
}
