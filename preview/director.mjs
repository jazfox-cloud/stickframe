import { validateStoryboard, normalizeStoryboard } from '../src/storyboard.mjs';
import { qaStoryboard } from '../src/qa.mjs';

export const seated=['sit-read','sit-phone','sit-alert','scan'];
export const states={phone:['off','lit','message'],'open-book':['reading','lost','page-turn','done']};
const furniture=['door','chair','side-table'];
const host=s=>s.characters?.[0];
const landing=(s,h)=>s.props?.find(p=>p.id===h.id && h.until!=null && p.appearAt===h.until);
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
  const {prop:id,placement,state,stateTo}=v;
  const at=v.stateAt/100,release=v.release/100;
  const handoff=placement==='handoff',held=placement!=='stage';
  if(held&&!ch)throw Error('Choose an on-screen prop for a scene without an actor.');
  if(old){
    s.props=(s.props||[]).filter(p=>p!==old&&p!==target);
    if(ch?.holds)ch.holds=ch.holds.filter(p=>p!==old);
    if(old.id==='phone')s.sfx=(s.sfx||[]).filter(f=>!((f.type==='ding'&&f.at===old.stateAt)||(f.type==='click'&&f.at===old.until)));
  }
  if(!id)return;
  if(slots(s).some(p=>p.id===id))throw Error('This prop is already in the scene. Select its slot to edit it.');
  const info={id};
  if(states[id]){
    if(!states[id].includes(state)||stateTo&&!states[id].includes(stateTo))throw Error('Choose a supported state.');
    info.state=state;
    if(stateTo){
      if(!(at>0&&at<(handoff?release:1)))throw Error('Change the state before putting the prop down.');
      Object.assign(info,{stateTo,stateAt:at});
      if(id==='phone'&&stateTo!=='off')(s.sfx??=[]).push({type:'ding',at});
    }
  }
  if(held){
    const grip=handoff?'handR':placement;
    if(ch.holds?.some(h=>grip==='both'||h.grip==='both'||h.grip===grip))throw Error('This hand already holds a prop.');
    (ch.holds??=[]).push({...info,at:0,grip,scale:id==='open-book'?1.05:.7,...(handoff?{until:release}:{})});
    if(!handoff)return;
    if(!(release>=.1&&release<=.9))throw Error('Put down the prop between ten and ninety percent.');
    (s.sfx??=[]).push({type:'click',at:release});
  }
  const table=s.props?.find(p=>p.id==='side-table');
  const x=ch?.facing===-1?320:710;
  const pos=target||(!held&&old?.x!=null?old:null);
  const stage=handoff?{id,state:info.stateTo||info.state,appearAt:release}:{...info,appearAt:0};
  (s.props??=[]).push({...stage,x:pos?.x??(table?.x??x),y:pos?.y??(table?1224:1110),scale:pos?.scale??(table ? .78:1.15)});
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
