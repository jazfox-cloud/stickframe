import {createHash} from 'node:crypto';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCanvas,Path2D} from '@napi-rs/canvas';
import {fromScript} from '../preview/scenes.mjs';
import {templates} from './templates.mjs';
import {planLesson,positionBall,rotation,radius,floorY} from './lessons.mjs';
import {drawLesson} from './lesson-stage.mjs';
import {audible,levelReplacement} from './voice-level.mjs';
globalThis.Path2D=Path2D;

const lines=id=>templates.find(t=>t.id===id).lines.slice();
const board=script=>fromScript(script.join('\n')).scenes;
const plan=script=>planLesson(board(script));
function changed(id,i,line){
 const draft=lines(id);draft[i]=line;
 return plan(draft);
}

test('only continuous, supported lessons opt into the whiteboard',()=>{
 const matches=templates.filter(t=>plan(t.lines)).map(t=>t.id).sort();
 assert.deepEqual(matches,['bounce','growth','wheel']);
 for(const [id,i,line] of [
  ['growth',2,'The shoot does not emerge this spring.'],
  ['growth',2,'Two people carry a large book.'],
  ['growth',1,'A green shoot rises above the soil.'],
  ['growth',4,'The stem lifts two bright leaves higher.'],
  ['bounce',2,'The ball cannot bounce off the surface.'],
  ['bounce',2,'A pebble bounces off the ground.'],
  ['bounce',3,'A second ball rolls to the left.'],
  ['wheel',2,'The fan spins at the same speed.'],
  ['wheel',2,'The wheel spins counterclockwise for a moment.'],
  ['wheel',2,'It might spin faster this time.']
 ])assert.equal(changed(id,i,line),null,line);
 const edited=board(lines('growth'));edited[1]._customShot=true;
 assert.equal(planLesson(edited),null);
});
test('different language, direction and repeated stages drive new shot chains',()=>{
 const w=plan(['A bicycle wheel begins turning counterclockwise.','The wheel gradually picks up speed.',
   'It holds a constant speed.','The wheel starts losing speed slowly.','It comes to rest and stays still.']);
 assert.deepEqual(w.shots.map(s=>s.phase),['start','faster','steady','slower','stop']);
 assert.ok(w.shots.every(s=>s.direction===-1));
 const a=plan(['A seed waits under the soil.','A thin root appears first.',
   'The root grows deeper into soil.','A green shoot breaks through the surface.','Little leaves spread above the ground.']);
 assert.deepEqual(a.shots.map(s=>s.phase),['seed','root','root','shoot','leaves']);
 assert.equal(a.water,false);assert.equal(a.sun,false);
 assert.equal(a.shots[2].part,1);
 assert.equal(changed('bounce',3,'It bounces again across the room.').shots[3].phase,'bounce');
});
test('voice durations retime action cues and preserve the exact words',()=>{
 const words=lines('growth');words[2]='In the morning a small shoot pushes through the soil.';
 const raw=board(words);
 const withDuration=seconds=>planLesson(raw,raw.map(()=>({narrDur:seconds,sceneDur:seconds+.32})));
 const a=withDuration(2),b=withDuration(4);
 assert.ok(a.shots[2].onset<b.shots[2].onset);
 assert.equal(a.shots[2].keyword,'shoot');
 assert.deepEqual(b.shots.map(s=>s.line),words);
 assert.equal(b.water,true);assert.equal(b.sun,true);
});
test('ball keeps a common contact point and cannot fall through the floor at 24 or 30 fps',()=>{
 for(const {shots} of [plan(lines('bounce')),changed('bounce',3,'It bounces again a little lower.')]){
   for(const fps of [24,30]){
     let prev;
     for(const [i,shot] of shots.entries()){
       const start=positionBall(shots,i,0);
       if(prev)assert.ok(Math.hypot(start.x-prev.x,start.y-prev.y)<1e-7);
       for(let f=0;f<fps*shot.length;f++){
         const {x,y,h,squash}=positionBall(shots,i,f/fps);
         assert.ok(x>=518&&x<=1018&&h>=0&&y+radius*(1-squash)<=floorY+1e-6);
         if(shot.phase==='rest')assert.equal(x,start.x);
       }
       prev=positionBall(shots,i,shot.length);
     }
   }
 }
});
test('wheel angle and speed are continuous at cuts and stop changing at rest',()=>{
 const {shots}=plan(lines('wheel'));
 for(const [i,shot] of shots.entries()){
   const {turn,speed}=rotation(shot,shot.length);
   if(i<4)assert.deepEqual(rotation(shots[i+1],0),{turn,speed});
   assert.ok(Math.abs(speed-shot.target)<1e-7);
 }
 assert.ok(shots[1].target>shots[0].target);
 assert.equal(shots[1].target,shots[2].target);
 assert.ok(shots[3].target<shots[2].target);
 assert.equal(shots[4].target,0);
 assert.equal(rotation(shots[4],shots[4].dur).turn,rotation(shots[4],shots[4].length).turn);
});
test('seeking to a frame always reproduces it and switching captions changes only the caption area',()=>{

 const ctx=createCanvas(640,360).getContext('2d');ctx.scale(1/3,1/3);
 const pixels=y=>createHash('sha256').update(ctx.getImageData(0,0,640,y).data).digest('hex');
 for(const id of ['growth','wheel','bounce']){
  const lesson=plan(lines(id)),frames=new Set();
  for(let i=0;i<5;i++){
    const time=lesson.shots[i].dur*.7;
    drawLesson(ctx,lesson,i,time);
    const all=pixels(360),body=pixels(296);frames.add(body);
    drawLesson(ctx,lesson,4,1.2,'modern');
    drawLesson(ctx,lesson,i,time,'color',false);
    assert.equal(pixels(296),body);assert.notEqual(pixels(360),all);
    drawLesson(ctx,lesson,i,time);assert.equal(pixels(360),all);
    assert.equal(ctx.getTransform().e,0);
  }
  assert.equal(frames.size,5);
 }
});

test('only real voiced clips are accepted and replacements keep headroom',()=>{
 const samples=new Float32Array(24000);
 samples[900]=.6;
 assert.equal(audible(samples),false);
 assert.throws(()=>levelReplacement(samples),/Silent/);
 samples.fill(.001);
 assert.equal(audible(samples),false);
 samples.fill(.06);samples[3652]=NaN;
 assert.equal(audible(samples),false);
 samples[3652]=.4;
 levelReplacement(samples);
 assert.ok(samples[0]>.09&&samples[3652]<=.82);
});

test('a stalled audio device cannot advance a voiced preview or record a play',async()=>{
 const {readFileSync}=await import('node:fs');
 const {runInNewContext}=await import('node:vm');
 const app=readFileSync(new URL('../web/app.mjs',import.meta.url),'utf8');
 const code=app.slice(app.indexOf('let firstFramePlayed'),app.indexOf('// ---------------------------------------------------------------------- TTS'));
 let listener,frame,now=0,timer;
 const eventLog=[],status={},audio={state:'suspended',currentTime:0,
   addEventListener(k,fn){listener=fn},removeEventListener(){listener=undefined}};
 const dom={kit:{soundOn:()=>true,transport:()=>{}},$:()=>status,timeline:{total:10},
   ensureAudio:()=>audio,audioCtx:audio,scheduleAudio:()=>{},stopScheduled:()=>{},rafId:null,
   setTimeout:fn=>{timer=fn},clearTimeout:()=>{timer=null},performance:{now:()=>now},
   requestAnimationFrame:fn=>{frame=fn},cancelAnimationFrame:()=>{frame=null},drawAt:()=>{},
   document:{dispatchEvent:e=>eventLog.push(e.type)},Event};
 runInNewContext(code,dom);
 dom.startPlayback(0);
 assert.equal(dom.playing,false);assert.equal(frame,null);
 timer();
 assert.match(status.textContent,/Press Play/);
 assert.equal(listener,undefined);assert.deepEqual(eventLog,[]);
 dom.startPlayback(0);
 audio.state='running';listener();
 audio.currentTime=.7;now=1000;frame();
 assert.equal(dom.playhead,.7);assert.deepEqual(eventLog,['editor_first_play']);
 audio.state='interrupted';frame();
 assert.equal(dom.playing,false);assert.equal(dom.playhead,.7);
 dom.startPlayback(.7);dom.stopPlayback();
 assert.equal(listener,undefined);
});
