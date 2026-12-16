import { validateStoryboard } from '../src/storyboard.mjs';
import { qaStoryboard } from '../src/qa.mjs';
import { normalizeStoryboard } from '../src/storyboard.mjs';

import {setProp,changePose,seated,check} from './director.mjs';
export const props = 'open-book phone laptop book box coins clock lightbulb coffee magnifier battery brain heart dumbbell calendar key umbrella plant question-mark checkmark'.split(' ');
export const actions = 'sit-read sit-phone sit-alert scan idle walk wave point explain think scratch facepalm celebrate clap shrug surprised type phone read lift'.split(' ');
export const moods = 'happy surprised thinking worried excited tired sad neutral'.split(' ');
export const rooms = 'room office street park classroom kitchen gym stage plain'.split(' ');
function phrase(value, max) {
  if (typeof value !== 'string' || !/[a-z]/i.test(value) || /[0-9%<>]|\bpercent\b/i.test(value) || value.length > max)
    throw new Error('Short English text without numbers required');
  return value.trim().replace(/\s+/g,' ');
}

export function compile(data) {
  if (!Array.isArray(data?.scenes) || data.scenes.length !== 5) throw new Error('Exactly five scenes required');
  const board = {version:1, title:phrase(data.title,80), characters:{host:{look:{hair:'spiky',shirt:'blue'}}},
    scenes:data.scenes.map((s,i)=>{
      const narration=phrase(s.line,130);
      if(narration.split(' ').length < 5 || narration.split(' ').length > 19) throw new Error('Use 5-19 words per scene');
      const left = i%2 === 0;
      if(!actions.includes(s.action)||!moods.includes(s.mood)||!rooms.includes(s.place))throw Error('Choose a listed action, mood and place.');
      const action=s.action;
      const mood=s.mood;
      const prop=props.includes(s.prop)?s.prop:null;
      if(!prop) throw new Error('Choose a valid prop');
      const scene={
        narration,background:rooms.includes(s.place)?s.place:'room',transition:i%2?'fade':'cut',
        camera:{from:{x:540,y:970,zoom:1},to:{x:540,y:1020,zoom:i%2?1.04:1.08}},
        text:{content:phrase(s.label,26),position:'top',appearAt:0.09},
        props:[{id:prop,x:left?755:325,y:875,scale:1.3,appearAt:0.25}],
        characters:[{id:'host',x:left?320:760,facing:left?1:-1,
          actions:[{action,at:0},{action:i===4?'celebrate':action==='point'?'explain':'point',at:0.54}],
          expressions:[{expression:mood,at:0},{expression:i>=3?'happy':'thinking',at:0.66}]}]
      };
      if(seated.includes(action)){
        changePose(scene,action);
        if(prop==='open-book')setProp(scene,0,{prop,placement:'both',state:action==='scan'?'lost':'page-turn',stateTo:i===4?'done':'',stateAt:73});
        if(prop==='phone')setProp(scene,0,{prop,placement:'handR',state:'lit',stateTo:'message',stateAt:35});
      }
      return scene;
    })};
  validateStoryboard(board);
  const qa=qaStoryboard(normalizeStoryboard(board));
  if(!qa.pass) throw new Error('Use shorter scene labels');
  return board;
}


// Local fallback. Use the same validated five-shot format as the online director.
const headings={phone:'Phone', 'open-book':'Reading',book:'Reading',clock:'Time',coffee:'Rest',calendar:'Planning',
  lightbulb:'An idea',coins:'Money',brain:'Attention',laptop:'Work',plant:'Growth',heart:'Care',umbrella:'Rain',dumbbell:'Training',battery:'Power',box:'Packing',key:'Access',magnifier:'Look closer'};
const templates=[
  [/notif|scroll|message|texting/i,'phone','sit-phone','room'],
  [/phone|screen/i,'phone','phone','room'],
  [/reread|scan |lost.*page/i,'open-book','scan','room'],
  [/\brain|umbrella|storm/i,'umbrella','surprised','street'],
  [/plant|seed|grow|leaf|water|garden/i,'plant','point','park'],
  [/battery|charge|power/i,'battery','think','room'],
  [/\bpack|parcel|\bbox|deliver/i,'box','lift','room'],
  [/exercise|training|weight|workout/i,'dumbbell','lift','gym'],
  [/\bkeys?\b|unlock/i,'key','point','room'],
  [/friend|love|kindness|thank|care /i,'heart','wave','park'],
  [/search|inspect|check |look for/i,'magnifier','think','room'],
  [/\bbook|\bread|\bpage|study/i,'open-book','sit-read','classroom'],
  [/\btime|minute|hour|wait|later/i,'clock','think','office'],
  [/sleep|\brest\b|coffee|break\b/i,'coffee','shrug','kitchen'],
  [/goal|tomorrow|plan|habit/i,'calendar','point','office'],
  [/idea|solution|solve/i,'lightbulb','explain','park'],
  [/money|budget|price|spend|coins?|cost|pay /i,'coins','point','street'],
  [/focus|attention|remember|brain/i,'brain','think','classroom'],
  [/task|work|email|writ|computer|laptop/i,'laptop','type','office'],
  [/walk|outside|nature/i,'plant','explain','park']
];
export function fromScript(script){
  const lines=script.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(lines.length!==5)throw Error('Paste five short English lines, one per scene.');
  const scenes=lines.map((line,i)=>{
    const [,prop,action,place]=templates.find(([re])=>re.test(line))||
      [null,['question-mark','magnifier','brain','lightbulb','checkmark'][i],['scratch','think','point','explain','celebrate'][i],'plain'];
    const label=headings[prop]||['The question','A closer look','The reason','Try this','Takeaway'][i];
    return {line,label,prop,action,place,mood:['surprised','worried','thinking','happy','excited'][i]};
  });
  const board=compile({title:lines[0].slice(0,66),scenes});
  board.scenes.forEach((s,i)=>{
    const {line,prop,action}=scenes[i];
    if(prop==='phone'&&action==='phone'){
      const park=/away|outside|down|leave|silent|off\b/i.test(line);
      if(park)setProp(s,0,{prop,placement:'handoff',state:'lit',stateTo:'off',stateAt:45,release:65});
      else Object.assign(s.props[0],{state:'off',stateTo:'lit',stateAt:.45});
    }
    // Keep whole labels. Cropping a sentence often leaves a dangling verb.
    if(prop==='phone'){
      s.text.content=s.characters[0].holds?.[0]?.until ? 'Put it away':action==='sit-phone'?'A message':'Screen time';
    }else if(action==='scan')s.text.content='Find your place';
    else if(i===4)s.text.content='Takeaway';
  });
  return check(board);
}
export function editLine(raw,i,value){
  const text=phrase(value,150);
  if(text.split(' ').length>19)throw Error('Keep this line under twenty words.');
  const result=structuredClone(raw);
  result.scenes[i].narration=text;
  validateStoryboard(result);
  return result;
}
