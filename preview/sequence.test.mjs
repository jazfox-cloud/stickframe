import test from 'node:test';
import assert from 'node:assert/strict';
import {fromScript} from './scenes.mjs';
import {validateStoryboard,normalizeStoryboard} from '../src/storyboard.mjs';
import {check} from './director.mjs';

function run(...lines){
  while(lines.length<5)lines.push('We pause to reflect on this.');
  const board=fromScript(lines.join('\n'));
  assert.deepEqual(board.scenes.map(s=>s.narration),lines);
  for(const fps of [24,30])check(board,normalizeStoryboard(board),{fps});
  return board;
}
function sequence(subject,poses,...lines){
  const shots=run(...lines).scenes.slice(0,poses.length);
  for(const [i,s] of shots.entries()){
    assert.equal(s.diagram?.subject,subject,s.narration);
    assert.equal(s.diagram.to,poses[i],s.narration);
    if(i)assert.equal(s.diagram.from,poses[i-1]);
    assert.equal(s.props.length,0);
  }
}
test('surface changes remember the material instead of using weather props',()=>{
  sequence('water',['wet','warm','thin','dry'],
    'Rain leaves a puddle outside.','Sunlight warms its surface gently.',
    'Some of the water evaporates.','The sidewalk is completely dry.');
  sequence('water',['ice','slush','wet','ice'],
    'An ice cube rests outside.','The edges begin to melt.',
    'Only liquid water remains now.','It freezes into ice again.');
});
test('objects travel in stages and a landing persists',()=>{
  sequence('ball',['high','ground','bounce','rest'],
    'A ball hangs above the court.','It drops to the ground.',
    'The ball bounces back up.','It rolls to a stop.');
  sequence('plane',['ready','high','flying','falling','ground'],
    'A folded paper glider lies nearby.','Lift it above your head.',
    'Launch it toward the wall.','The glider begins to descend.','It lands on the rug.');
});
test('germination advances only on evidence of a new feature',()=>{
  sequence('seed',['seed','root','shoot','leaves','bloom'],
    'A tiny seed lies underground.','A root pushes down first.',
    'A stem grows through the soil.','Small leaves unfold in pairs.','A yellow flower finally opens.');
});
test('visible contact controls output and reconnects',()=>{
  sequence('lamp',['on','off','off','on'],
    'A desk lamp shines brightly.','Someone unplugs the power cord.',
    'The light stays off now.','Plug it back in carefully.');
});
test('soft material changes form in either direction',()=>{
  sequence('dough',['round','flat','round'],
    'A ball of dough rests nearby.','Press the dough into a disk.',
    'Roll it into a ball.');
});
test('metaphors, uncertainty and unrelated subjects do not invent motion',()=>{
  for(const t of ['The seed of an idea grows.','The ice might melt tomorrow.',
    'The ball does not bounce.','A paper plane could fly away.','Never connect the loose cable.']){
    assert.ok(!run(t).scenes[0].diagram?.subject,t);
  }
  const [a,b,c]=run('Ice melts on the countertop.','You open a new book.','It stays open all afternoon.').scenes;
  assert.equal(a.diagram?.subject,'water');assert.ok(!b.diagram?.subject&&!c.diagram?.subject);
});
test('passengers can alternate passing and yielding at a doorway',()=>{
  const [a,b,c]=run('Two passengers wait by the exit.',
    'One steps aside near the door.','Another passenger walks through the doorway.').scenes;
  assert.equal(a.characters.length,2);
  assert.ok(b.characters.some(c=>c.actions[0].action==='yield'));
  assert.equal(c.pass?.who,'guest');
});
test('reject a pose from a different object family',()=>{
  const b=run('An ice cube melts outside.');
  assert.equal(b.scenes[0].diagram?.subject,'water');
  b.scenes[0].diagram.to='bloom';
  assert.throws(()=>validateStoryboard(b),/sequence/);
});
test('an insert does not erase the material, a new subject does',()=>{
  const shots=run('Some clay sits on a turntable.','A wheel begins to rotate.',
    'Her hands shape a large bowl.','You check your phone again.','It rings in the hallway.').scenes;
  assert.equal(shots[1].diagram.change,'rotate');
  assert.equal(shots[2].diagram.to,'bowl');
  assert.ok(!shots[4].diagram);
});
test('a disconnected source cannot emit sound until it is plugged back in',()=>{
  sequence('speaker',['on','muted','off','on'],
    'The radio plays a cheerful song.','The sound cuts out abruptly.',
    'I find a loose cord.','I push the plug back in.');
});
test('flight boundaries match at cuts and a free bounce contacts the floor',async()=>{
  const {motionPoint}=await import('../src/sequence.mjs');
  for(const subject of ['plane','ball']){
    let prev;
    for(const [from,to] of [['ready','high'],['high','flying'],['flying','falling'],['falling','ground']]){
      if(prev)assert.deepEqual(motionPoint({from,to,subject},0),prev);
      prev=motionPoint({from,to,subject},1);
    }
  }
  const path={from:'high',to:'bounce',subject:'ball'};
  assert.equal(motionPoint(path,.6)[1],72);
  assert.ok(motionPoint(path,.8)[1]<72);
});
test('a negation or an ordinary speech cannot trigger an invented process',()=>{
  for(const line of ['A speaker gives a talk about cables.','A paper plane never leaves the desk.',
    'A child does not plant a seed.','A frozen screen shows an ice cream.']){
    assert.ok(!run(line).scenes[0].diagram?.subject);
  }
});
test('a switch is not a plug and a static light starts in the described state',()=>{
  const [a,b,c]=run('The lamp is already off.','I switch the lamp on.',
    'The cord remains in the socket.').scenes;
  assert.equal(a.diagram?.from,'muted');
  assert.equal(b.diagram?.from,'muted');
  assert.equal(b.diagram?.to,'on');
  assert.equal(c.diagram?.to,'on');
});
test('animated inserts stay within the declared diagram bounds in all studio styles',async()=>{
  const {createCanvas}=await import('@napi-rs/canvas');
  const {getTheme}=await import('../src/theme.mjs');
  const {drawDiagram}=await import('../src/library.mjs');
  const canvas=createCanvas(700,400),ctx=canvas.getContext('2d');
  for(const style of ['color','modern','bw','whiteboard']){
    const theme=getTheme(style);
    for(const [subject,poses] of Object.entries({
      water:'ice slush wet warm thin dry drops',seed:'seed root shoot leaves bloom',
      plane:'ready high flying falling ground',ball:'high bounce ground rolling rest',
      lamp:'on muted off on',speaker:'on off on',clay:'round bowl flat',dough:'round flat round'
    })){
      ctx.clearRect(0,0,700,400);
      const line=poses.split(' ');
      for(const [i,to] of line.entries())for(let frame=0;frame<=30;frame++){
        drawDiagram(ctx,{type:'sequence',subject,x:350,y:200,from:line[i-1]??to,to,
          qualitative:true,_fraction:frame/30},theme);
      }
      const hasInk=(...box)=>ctx.getImageData(...box).data.some(v=>v>0);
      assert.ok(hasInk(42,48,616,304),subject);
      ctx.clearRect(42,48,616,304);
      assert.ok(!hasInk(0,0,700,400),subject+' clips in '+style);
    }
  }
});
test('a pair introduced by their jobs can take turns without swapping identity',()=>{
  const raw=run('A tutor and a student meet in class.',
    'The student asks about the homework.','The tutor explains the answer.',
    'The student listens in silence.','They wave to each other.');
  const [a,b,c,d]=raw.scenes;
  assert.equal(a.characters.length,2);
  assert.equal(b.characters[1].actions[0].action,'explain');
  assert.equal(c.characters[0].actions[0].action,'explain');
  assert.equal(d.characters[1].actions[0].action,'listen');
  assert.equal(run('A teacher and a book share the spotlight.').scenes[0].characters.length,1);
});
