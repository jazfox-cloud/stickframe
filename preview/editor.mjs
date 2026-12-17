import {actions,props,editLine} from './scenes.mjs';
import {slots,linked,settings,states,changePose,setProp,check} from './director.mjs';
const $=id=>document.getElementById(id);
const choose=(id,items,value)=>{const el=$(id);el.replaceChildren(...items.map(([v,label])=>new Option(label||v,v)));el.value=value;};
const show=(id,on)=>$(id).parentElement.hidden=!on;
const options=list=>list.map(x=>[x]);
function times(){
  show('stateAt',!!$('stateTo').value);
  show('release',$('placement').value==='handoff');
}
function configure(v){
  $('placement').value=v.placement;
  const list=states[v.prop]||[];
  for(const id of ['state','stateTo'])show(id,list.length>0);
  choose('state',options(list),v.state||list[0]);
  choose('stateTo',[['','No change'],...options(list)],v.stateTo||'');
  $('stateAt').value=v.stateAt??45;
  $('release').value=v.release??68;
  times();
}
export function openScene(scene,i){
  $('editTitle').textContent='Edit scene '+(i+1);
  $('sceneTitle').value=scene.text?.content||'';
  show('keepDiagram',!!scene.diagram);
  $('keepDiagram').value='keep';
  const actor=scene.characters?.[0], objects=slots(scene);
  choose('sceneAction',[['','Keep '+(actor?.actions||[]).map(a=>a.action).join(' → ')],...options(actions)],'');
  const handoff=scene.characters?.some(c=>c.holds?.some(h=>h.transfer||h.fromTransfer||h.release?.into));
  $('sceneAction').disabled=!actor||handoff;
  choose('slot',[...objects.map((p,j)=>[String(j),p.id+(actor?.holds?.includes(p)?' · held':' · scene')]),[String(objects.length),'Add prop']],'0');
  $('slot').onchange=()=>{
    const v=settings(scene,Number($('slot').value));
    choose('sceneProp',[['','None'],...options([...new Set([...props,...(v.prop?[v.prop]:[])])])],v.prop);
    configure(v);
    const locked=linked(objects[Number($('slot').value)]);
    for(const field of ['sceneProp','placement','state','stateTo','stateAt','release'])$(field).disabled=locked;
    $('linkHint').hidden=!locked&&!handoff;
  };
  $('slot').onchange();
  $('sceneProp').onchange=()=>{
    const prop=$('sceneProp').value;
    configure({prop,placement:prop==='open-book'?'both':prop==='phone'?'handR':'stage'});
  };
  $('placement').onchange=$('stateTo').onchange=times;
}
export function saveScene(raw,i){
  const scene=raw.scenes[i];
  const revised=$('newLine').value===scene.narration?structuredClone(raw):editLine(raw,i,$('newLine').value);
  const s=revised.scenes[i],title=$('sceneTitle').value.trim();
  if(title!==(scene.text?.content||'')){
    if(title&&(!/[a-z]/i.test(title)||/[0-9%<>]|\bpercent\b/i.test(title)))throw Error('Use an English heading without numbers.');
    if(title)s.text={position:'top',appearAt:.09,...s.text,content:title};
    else delete s.text;
  }
  if(scene.diagram&&$('keepDiagram').value==='remove'){
    delete s.diagram;
    s._review='Diagram removed. Check the illustration.';
  }
  const slot=Number($('slot').value);
  const previous=settings(scene,slot);
  const v={prop:$('sceneProp').value,placement:$('placement').value,state:$('state').value,stateTo:$('stateTo').value,
    stateAt:Number($('stateAt').value),release:Number($('release').value)};
  const propChanged=JSON.stringify(previous)!==JSON.stringify(v);
  if(propChanged)setProp(s,slot,v);
  if($('sceneAction').value)changePose(s,$('sceneAction').value);
  if(propChanged||$('sceneAction').value)delete s._review;
  else if(scene.narration!==s.narration)s._review='Spoken line changed. Check the existing illustration.';
  return check(revised);
}
