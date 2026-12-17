import { validateStoryboard, normalizeStoryboard, PROP_STATES, TWO_HAND_PROPS } from '../src/storyboard.mjs';
import { qaStoryboard } from '../src/qa.mjs';

export const seated=['sit-read','sit-phone','sit-alert','scan'];
export const states=PROP_STATES;
export const linked=p=>!!((p?.item&&(p.release||p.x!=null))||p?.pickup||p?.retrieve||p?.transfer||p?.fromTransfer||p?.release?.into);
export const linkedMotion=s=>!!s.pass||s.characters.some(c=>c.holds?.some(h=>
  h.pickup||h.retrieve||h.transfer||h.fromTransfer||h.release?.into));
const furniture=['door','chair','side-table'];
const host=s=>s.characters?.[0];
// Read the original two-layer handoff, but write only the continuous format.
const landing=(s,h)=>h.release??s.props?.find(p=>(p.instance??p.id)===(h.instance??h.id)&&p.id===h.id&&h.until!=null&&p.appearAt===h.until);
export function tableTarget(table,id,scale){
  const bottom=({phone:92,coffee:82,box:82,key:78})[id]??86;
  return {x:table.x,y:Math.round(table.y-78*(table.scale??1)-bottom*scale),scale,surface:'side-table'};
}
export function slots(s){
  const holds=host(s)?.holds||[];
  const placed=(s.props||[]).filter(p=>!furniture.includes(p.id)&&!holds.some(h=>landing(s,h)===p));
  return [...holds,...placed];
}
export function settings(s,index=0){
  const p=slots(s)[index],held=host(s)?.holds?.includes(p);
  return {prop:p?.id||'',placement:held?(landing(s,p)?'handoff':p.grip||'handR'):'stage',
    state:p?.state||states[p?.id]?.[0]||'',stateTo:p?.stateTo||'',
    stateAt:Math.round((p?.stateAt??.45)*100),release:Math.round((p?.until??.68)*100)};
}
export function changePose(s,action){
  const ch=host(s);
  if(!ch)throw Error('This scene has no actor.');
  if(linkedMotion(s))
    throw Error('Change the script to restage the handoff.');
  const wasSeated=seated.includes(ch.actions?.[0].action);
  ch.actions=[{at:0,action}];
  for(const k of ['reach','gaze','xTo','xMoveAt','xMoveDur'])delete ch[k];
  s.props??=[];
  if(seated.includes(action)){
    if(!wasSeated||!s.props.some(p=>p.id==='chair')){
      ch.x=320;ch.facing=1;
      s.camera={from:{x:490,y:1130,zoom:1.24},to:{x:490,y:1168,zoom:1.31}};
      s.props.push({id:'chair',x:285,y:1363,scale:1.5});
      for(const p of s.props)if(!furniture.includes(p.id))Object.assign(p,{x:710,y:1100});
    }
    ch.gaze=[{at:0,x:action==='sit-alert' ? 1 : .35,y:action==='sit-alert' ? .2 : .82}];
  }else if(wasSeated){
    s.props=s.props.filter(p=>p.id!=='chair');
    s.camera={from:{x:540,y:980,zoom:1}};
  }
}
export function setProp(s,index,v){
  const ch=host(s),old=slots(s)[index],target=old&&landing(s,old);
  if(linked(old))throw Error('This object is linked across shots or actors. Update the script to restage it.');
  const oldIndex=ch?.holds?.indexOf(old)??-1;
  const wasHeld=oldIndex>=0;
  const {prop:id,placement,state,stateTo}=v;
  const at=v.stateAt/100,release=v.release/100;
  const handoff=placement==='handoff',held=placement!=='stage';
  if(held&&!ch)throw Error('Choose an on-screen prop for a scene without an actor.');
  if(old){
    s.props=(s.props||[]).filter(p=>p!==old&&p!==target);
    if(ch?.holds)ch.holds=ch.holds.filter(p=>p!==old);
    if(s.sfx)s.sfx=s.sfx.filter(f=>!(
      (old.id==='phone'&&old.stateAt!=null&&['ding','click'].includes(f.type)&&f.at===old.stateAt)||
      (old.until!=null&&f.type==='click'&&f.at===old.until)));
  }
  if(!id)return;
  if(s.characters?.slice(1).some(c=>c.holds?.some(h=>h.id===id)))throw Error('The other actor already holds this prop.');
  const same=old?.id===id;
  if(slots(s).some(p=>p.id===id&&(!same||(p.instance??id)===(old.instance??id))))throw Error('This prop is already in the scene. Select its slot to edit it.');
  const info={id,...(same&&old.item?{item:old.item}:{}),...(same&&old.instance?{instance:old.instance}:{})};
  if(same&&old.item&&placement!==old.grip)throw Error('Change the script to move a linked object.');
  if(states[id]){
    if(!states[id].includes(state)||stateTo&&!states[id].includes(stateTo))throw Error('Choose a supported state.');
    info.state=state;
    if(stateTo){
      if(!(at>0&&at<(handoff?release:1)))throw Error('Change the state before putting the prop down.');
      Object.assign(info,{stateTo,stateAt:at});
      if(id==='phone')(s.sfx??=[]).push({type:stateTo==='off'?'click':'ding',at});
    }
  }
  let table=s.props?.find(p=>p.id==='side-table');
  const x=ch?.facing===-1?370:710;
  if(held){
    const grip=handoff?(wasHeld&&old.grip|| (TWO_HAND_PROPS.includes(id)?'both':'handR')):placement;
    const h={...info,at:wasHeld?old.at??0:0,grip,scale:same&&wasHeld?old.scale??.52:id==='open-book'?1.05:.7};
    if(same&&wasHeld&&old.gripOffset)h.gripOffset=old.gripOffset;
    if(handoff){
      if(!(release>=.1&&release<=.9&&release>h.at))throw Error('Put down the prop after pickup, between ten and ninety percent.');
      if(!target&&!table){
        table={id:'side-table',x,y:1399,scale:1.3};
        (s.props??=[]).push(table);
      }
      const point=target?{x:target.x,y:target.y,scale:target.scale??h.scale,surface:target.surface??'stage'}:
        tableTarget(table,id,h.scale);
      if(states[id])point.state=same&&old.release?.state&&old.release.state!==(old.stateTo??old.state)
        ?old.release.state:info.stateTo??info.state;
      h.release=point;
      h.until=release;
      h.releaseDur=Math.min(old?.releaseDur??.18,release-h.at);
      (s.sfx??=[]).push({type:'click',at:release});
    }
    if(wasHeld)ch.holds.splice(oldIndex,0,h);
    else (ch.holds??=[]).push(h);
    return;
  }
  const pos=target??(old?.x!=null?old:null);
  (s.props??=[]).push({...info,appearAt:0,x:pos?.x??table?.x??x,y:pos?.y??(table?1224:1110),scale:pos?.scale??(table ? .78:1.15)});
}
export function autoLight(device){
  return device.hardwareConcurrency<=4 || device.deviceMemory<=4;
}
export function check(raw,view,opts){
  validateStoryboard(raw);
  const normalized=normalizeStoryboard(raw);
  if(view&&JSON.stringify(view)!==JSON.stringify(normalized))throw Error('Preview changed. Reopen the scene before exporting.');
  const qa=qaStoryboard(normalized,opts);
  if(!qa.pass)throw Error('Check scene layout: '+qa.checks.filter(c=>!c.pass).map(c=>c.id).join(', '));
  return raw;
}
