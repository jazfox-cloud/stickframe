document.querySelectorAll('.filters button').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('.filters button').forEach(el=>el.setAttribute('aria-pressed',el===b));
  document.querySelectorAll('.story').forEach(card=>card.hidden=b.textContent!=='All'&&card.dataset.category!==b.textContent);
});
const copy=document.querySelector('#copy');
function summary(){
 const area=document.querySelector('#area').value;
 const expected=document.querySelector('#expected').value.trim();
 const result=document.querySelector('#feedback').value.trim();
 const out=document.querySelector('#summary');
 out.hidden=!result;
 out.textContent=['StickmanKit / '+area,expected&&'Goal — '+expected,'Result — '+result].filter(Boolean).join('\n');
 document.querySelector('#copied').textContent='';
 return out;
}
if(copy)document.querySelector('article').addEventListener('input',summary);
if(copy)copy.onclick=async()=>{
 const note=document.querySelector('#feedback'),status=document.querySelector('#copied');
 if(!note.value.trim()){status.textContent='Write a note first.';note.focus();return}
 const out=summary();
 try{await navigator.clipboard.writeText(out.textContent);status.textContent='Copied. Nothing has been sent.'}
 catch{window.getSelection().selectAllChildren(out);status.textContent='Use the copy command on your device.'}
};
const player=document.querySelector('.lesson video,.demo video');
const failure=document.querySelector('.sample-error');
let cue=0;
function showFailure(){
 if(!failure.hidden)return;
 const retry=document.createElement('button');
 retry.type='button';
 retry.textContent='Try again';
 retry.onclick=()=>playSample(cue);
 failure.replaceChildren('Video unavailable. ',retry,' or open the script to edit it.');
 failure.hidden=false;
}
async function playSample(at){
 cue=at;
 try{
   if(player.error)player.load();
   if(at!=null)player.currentTime=at;
   await player.play();
 }catch(e){if(e.name!=='AbortError')showFailure()}
}
if(player&&failure){
 player.addEventListener('error',showFailure);
 player.addEventListener('playing',()=>{
   failure.hidden=true;
   failure.replaceChildren();
   cue=undefined;
 });
 if(player.error)showFailure();
}
const movie=player;
if(movie){
 const watch=document.querySelector('#playExample');
 const unmute=document.querySelector('#sampleUnmute');
 const muted=()=>movie.muted||movie.volume===0;
 function syncSound(){
   unmute.hidden=!muted();
   watch.textContent=movie.paused?(movie.ended?'Replay example':muted()?'Play muted':'Play with sound'):'Pause example';
 }
 unmute.onclick=()=>{
   movie.muted=false;
   if(!movie.volume)movie.volume=1;
   syncSound();
   if(movie.paused)playSample();
 };
 movie.addEventListener('volumechange',syncSound);
 if(muted())syncSound();
 watch.onclick=async()=>{
   if(!movie.paused)return movie.pause();
   await playSample();
 };
 for(const e of ['play','pause','ended'])movie.addEventListener(e,syncSound);
}

const sample=document.querySelector('.demo video');
if(sample){
 const shots=[...document.querySelectorAll('.script-sheet button[data-start]')];
 for(const shot of shots)shot.onclick=async()=>{
   await playSample(Number(shot.dataset.start));
   if(matchMedia('(max-width:880px)').matches)sample.scrollIntoView({block:'center'});
 };
 sample.addEventListener('timeupdate',()=>{
   const current=shots.filter(b=>Number(b.dataset.start)<=sample.currentTime).at(-1);
   for(const shot of shots){
     if(shot===current)shot.setAttribute('aria-current','step');
     else shot.removeAttribute('aria-current');
   }
 });
}
