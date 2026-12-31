// A lesson is a continuous diagram, not a template id. Consume the same scene
// descriptions and measured sentence times used by the classic renderer.
import {buildCues} from '../src/subtitles.mjs';

const motion={
  seed:/^(?:seeds?|beans?)$/,root:/^(?:root\w*|germinat\w*|splits?|cracks?)$/,
  shoot:/^(?:shoots?|stems?|sprout\w*|seedlings?)$/,leaves:/^(?:leaves|leaf|leaflets?)$/,
  bloom:/^(?:bloom\w*|blossom\w*|flower\w*|petals?)$/,
  high:/^(?:hang\w*|ball|high|above|held)$/,falling:/^(?:drop\w*|fall\w*|descend\w*|down\w*)$/,
  bounce:/^(?:bounc\w*|rebound\w*|springs?)$/,ground:/^(?:land\w*|hits?|touch\w*|strikes?)$/,
  rolling:/^roll\w*$/,rest:/^(?:rest|stops?|settles?|still)$/,
  start:/^(?:start\w*|begin\w*|spin\w*|turn\w*|rotat\w*)$/,faster:/^(?:faster|speeds?|gather\w*|gains?|accelerat\w*)$/,
  steady:/^(?:steady|steadily|constant|same|even|keeps?|spins?|turns?)$/,slower:/^(?:slow\w*|decelerat\w*|loses?|losing)$/,
  stop:/^(?:stop\w*|halt\w*|rest)$/,still:/^(?:still|rest|stationary|stopped)$/
};
const plant=['seed','root','shoot','leaves','bloom'];
const ballFlow={high:['falling','ground'],falling:['bounce','ground'],ground:['bounce','rolling','rest'],
  bounce:['bounce','rolling','rest'],rolling:['rolling','rest'],rest:['rest']};
const wheelFlow={start:['faster','steady','slower','stop'],faster:['faster','steady','slower','stop'],
  steady:['steady','slower','faster','stop'],slower:['slower','steady','stop','faster'],stop:['still'],still:['start','still']};
const clamp=x=>Math.max(0,Math.min(1,x));
const bad=/\b(?:never|not|if|without|no|might|would|could|avoid|pretend|unless|instead|imagines?|before)\b|n['’]t\b|\?/i;
const event=diagram=>diagram?.type==='sequence'?diagram.to:diagram?.spin;

function family(sc){
  const d=sc.diagram;
  if(sc._customShot||!d||bad.test(sc.narration)||sc.props?.length||sc.characters?.length!==1)return null;
  if(d.type==='sequence'&&d.subject==='seed')return 'seed';
  if(d.type==='sequence'&&d.subject==='ball'&&!d.surface)return 'ball';
  if(d.type==='change'&&d.change==='rotate')return 'wheel';
  return null;
}
export function lessonKind(scenes){
  if(scenes.length!==5)return null;
  const first=scenes[0],kind=family(first);
  if(!kind||!scenes.every(sc=>family(sc)===kind))return null;
  const text=scenes.map(s=>s.narration).join(' ');
  if(kind==='seed'&&(!/\b(seeds?|beans?)\b/i.test(first.narration)||/\b(upside down|wilts?|dies|cut|pulls? out)\b/i.test(text)))return null;
  if(kind==='wheel'&&(!/\b(?:wheel|flywheel)\b/i.test(first.narration)||/\b(fan|propeller|disk|turbine|rotor|second wheel)\b/i.test(text)))return null;
  if(kind==='ball'&&(!/\b(?:ball|basketball)\b/i.test(first.narration)||/\b(another ball|two balls|left|slides?)\b/i.test(text)))return null;
  for(const [i,sc] of scenes.entries()){
    const d=sc.diagram,phase=event(d);
    const prev=i?event(scenes[i-1].diagram):null;
    if(!motion[phase]||!sc.narration.toLowerCase().split(/[^a-z]+/).some(w=>motion[phase].test(w)))return null;
    if(kind==='seed'){
      const jump=plant.indexOf(phase)-plant.indexOf(prev);
      if(!plant.includes(phase)||jump<0||jump>1||(!i&&phase!=='seed'))return null;
      if(jump===0&&!/\b(continues?|further|still|longer|wider|spread\w*|deeper|taller|more|another|keeps?)\b/i.test(sc.narration))return null;
    }else if(i===0){
      if(kind==='ball'?phase!=='high':!['start','still','steady'].includes(phase))return null;
    }else if(!(kind==='ball'?ballFlow:wheelFlow)[prev]?.includes(phase))return null;
    if(kind==='wheel'&&!!d.reverse!==!!first.diagram.reverse)return null;
    if(i&&kind!=='wheel'&&d.from!==prev)return null;
  }
  if(kind==='seed'&&!scenes.some(sc=>event(sc.diagram)==='shoot'))return null;
  return kind;
}

// The cue is a proportional estimate. Consecutive wheel speeds integrate to
// an angle so seeking, a single-frame thumbnail and an export always agree.
export function planLesson(scenes,entries){
  const kind=lessonKind(scenes);
  if(!kind)return null;
  let angle=0,speed=0;
  const shots=scenes.map((sc,i)=>{
    const phase=event(sc.diagram),line=sc.narration;
    const dur=entries?.[i].narrDur??line.split(/\s+/).length*.4;
    const length=entries?.[i].sceneDur??(dur+(i===scenes.length-1?.45:.32));
    const cues=entries?.[i].cues??buildCues(line,dur);
    const words=cues.flatMap(c=>c.words);
    const index=words.findIndex(({w})=>motion[phase].test(w.replace(/[^a-z]/gi,'').toLowerCase()));
    const onset=Math.min(dur*.55,Math.max(.04,(words[index]?.start??dur*.22)-.12));
    const span=Math.max(.1,dur-onset);
    const shot={phase,line,dur,length,onset,span,cues,keyword:words[index]?.w};
    if(kind==='seed'){
      const group=scenes.filter(sc=>event(sc.diagram)===phase);
      shot.part=group.indexOf(sc);
      shot.parts=group.length;
    }
    if(kind==='wheel'){
      if(!i&&phase==='steady')speed=2.35;
      const target={start:2.35,faster:Math.min(7.5,speed*1.7),steady:speed,slower:speed*.4,stop:0,still:0}[phase];
      Object.assign(shot,{angle,speed,target,direction:sc.diagram.reverse?-1:1});
      const end=rotation(shot,length);
      angle=end.turn;speed=end.speed;
    }
    return shot;
  });
  const all=scenes.map(sc=>sc.narration).join(' ');
  return {kind,shots,water:/\b(water|wet|damp|moisture)\b/i.test(all),sun:/\b(sun\w*|light)\b/i.test(all)};
}
export function rotation(shot,t){
  const {speed,target,onset,span,angle,direction}=shot;
  const t1=span*.82,u=clamp((t-onset)/t1);
  const area=(target-speed)*(t1*(u**3-.5*u**4)+Math.max(0,t-onset-t1));
  return {speed:speed+(target-speed)*u*u*(3-2*u),turn:angle+direction*(speed*t+area)};
}
export const floorY=504, radius=43;
export function positionBall(shots,i,t){
  const shot=shots[i],phase=shot.phase,dt=clamp(t/shot.length);
  const prev=shots.slice(0,i);
  const traveled=prev.filter(x=>['bounce','rolling'].includes(x.phase)).length;
  const bounces=prev.filter(x=>x.phase==='bounce').length;
  const parts=shots.filter(x=>['bounce','rolling'].includes(x.phase)).length;
  const step=500/Math.max(1,parts);
  let x=518+traveled*step,h=0,squash=0;
  if(phase==='high')h=290;
  if(phase==='falling'||(phase==='ground'&&prev.at(-1)?.phase==='high')){
    const start=phase==='ground'?0:Math.min(shot.onset,.28*shot.dur);
    const end=phase==='ground'?.75*shot.dur:shot.length;
    const u=clamp((t-start)/(end-start));
    h=290*(1-u*u);
  }
  if(phase==='bounce'){
    const max=185*.55**bounces;
    const u=clamp((t-.09)/(shot.length-.09));
    const split=shots[i+1]?.phase==='bounce'?1:.64;
    const v=u<=split?u/split:(u-split)/(1-split);
    h=4*v*(1-v)*max*(u<=split?1:((1-split)/split)**2);
    squash=.17*Math.max(0,1-Math.abs(t-.05)/.05,split<1?.62-Math.abs(u-split)*18:0);
    x+=step*u;
  }
  if(phase==='rolling')x+=step*(shots[i+1]?.phase==='rest'?1-(1-dt)**2:dt);
  const y=floorY-radius*(1-squash)-h;
  return {x,y,h,squash,spin:(x-518)/radius};
}
