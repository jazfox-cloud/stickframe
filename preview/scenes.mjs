import {planScript} from './plan.mjs';
import { validateStoryboard } from '../src/storyboard.mjs';
import { qaStoryboard } from '../src/qa.mjs';
import { normalizeStoryboard } from '../src/storyboard.mjs';

import {setProp,changePose,seated} from './director.mjs';
export const props = 'open-book phone laptop book box tote-bag coins clock lightbulb coffee magnifier battery brain heart dumbbell calendar key umbrella plant question-mark checkmark'.split(' ');
export const actions = 'sit-read sit-phone sit-alert scan yield listen give receive idle walk wave point explain think scratch facepalm celebrate clap shrug surprised type phone read lift'.split(' ');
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


// The web editor and offline checks share the same script-to-board entry point.
export function fromScript(script){
  const lines=script.split(/\r?\n/).map(s=>s.trim()).filter(Boolean);
  if(lines.length!==5)throw Error('Paste five short English lines, one per scene.');
  return planScript(lines.map((line,i)=>{
    const text=phrase(line,130);
    const count=text.split(' ').length;
    if(count<5||count>19)throw Error('Use 5–19 words in scene '+(i+1)+'.');
    return text;
  }));
}
export function editLine(raw,i,value){
  const text=phrase(value,150);
  if(text.split(' ').length>19)throw Error('Keep this line under twenty words.');
  const result=structuredClone(raw);
  result.scenes[i].narration=text;
  validateStoryboard(result);
  return result;
}
