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
const movie=document.querySelector('.lesson video');
if(movie){
 const watch=document.querySelector('#playExample');
 watch.onclick=async()=>{
   if(!movie.paused)return movie.pause();
   try{await movie.play()}
   catch{watch.textContent='Try the video controls'}
 };
 movie.addEventListener('play',()=>watch.textContent='Pause example');
 movie.addEventListener('pause',()=>watch.textContent=movie.ended?'Replay example':'Play example');
}
