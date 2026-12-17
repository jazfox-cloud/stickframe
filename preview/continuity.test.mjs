import test from 'node:test';
import assert from 'node:assert/strict';
import {fromScript} from './scenes.mjs';
import {check} from './director.mjs';

const scenes=(...a)=>fromScript(Array.from({length:5},(_,i)=>a[i]||'We pause to consider the result.').join('\n')).scenes;
const held=(s,id)=>s.characters.find(c=>c.holds?.some(h=>h.id===id))?.id;
test('pause and incidental time words preserve the object until release',()=>{
  const [,b,c,d,e]=scenes('You pick up the parcel.','Pause for a short moment.',
    'Carry it across the kitchen.','Set it down beside the window.','It remains on the table.');
  for(const s of [b,c,d])assert.equal(held(s,'box'),'host');
  assert.ok(c.characters[0].xTo);
  assert.ok(e.props.some(p=>p.id==='box'));
  assert.equal(held(e,'box'),undefined);
});
test('the acting partner keeps the prop and the screen side through a move',()=>{
  const [a,b,c,d]=scenes('Two neighbors meet in the park.','Your neighbor picks up a box.',
    'She carries it across the path.','She puts it down on the table.');
  for(const s of [a,b,c,d]){
    const byId=Object.fromEntries(s.characters.map(c=>[c.id,c]));
    assert.ok(byId.host.x<byId.guest.x);
  }
  for(const s of [b,c,d])assert.equal(held(s,'box'),'guest');
  assert.equal(d.characters.find(c=>c.id==='guest').x,c.characters.find(c=>c.id==='guest').xTo);
});
test('focus stays on the task when a device is ignored',()=>{
  const [,a,b,c]=scenes('Start typing on the computer.','Your phone buzzes beside the laptop.',
    'Ignore the notification and keep typing.','Finish the draft before checking your phone.');
  for(const s of [a,b,c])assert.ok(s.props.some(p=>p.id==='laptop'));
  assert.ok(a.props.some(p=>p.id==='phone'&&p.stateTo==='lit'));
  assert.ok(!b.sfx?.some(f=>f.type==='ding'));
  assert.equal(b.characters[0].actions[0].action,'type');
  assert.ok(!held(c,'phone'));
});
test('placing a lit phone does not claim a power change',()=>{
  const [,a,b]=scenes('You read the latest message.','Put your phone on the desk.','The phone stays on the desk.');
  assert.equal(a.characters[0].holds[0].release.state,'message');
  assert.equal(b.props.find(p=>p.id==='phone').state,'message');
});
test('a pronoun following an interruption can refer back to the reading task',()=>{
  const [,,c,d]=scenes('Open your textbook and start reading.','Your phone flashes beside the book.',
    'Ignore it and continue reading.','Close the book and remember the details.');
  assert.equal(held(c,'open-book'),'host');
  assert.ok(!held(c,'phone'));
  assert.ok(d.characters[0].holds.some(h=>h.id==='open-book'&&h.release.state==='closed'));
});
test('directional changes animate, transfers are ordered, unrelated claims stay unillustrated',()=>{
  const [a,b,c,d,e]=scenes('The ribbon slowly becomes longer.','It gets shorter under pressure.',
    'Air flows from the hall into the kitchen.','The distance does not grow longer.','The pebble has a familiar color.');
  assert.equal(a.diagram?.change,'extend');
  assert.equal(b.diagram?.change,'shrink');
  assert.deepEqual(c.diagram?.items.map(x=>x.label),['Hall','Kitchen']);
  for(const s of [d,e])assert.ok(!s.diagram&&s._review);
  const raw=fromScript(Array(5).fill(a.narration).join('\n'));
  raw.scenes[0].diagram.change='invalid';
  assert.throws(()=>check(raw),/change/);
});
test('source and destination follow the direction of transfer',()=>{
  const [a,b,c,d]=scenes('The motor draws power from the grid.',
    'The grid supplies power to the motor.','It takes longer to get home.',
    'A particle does not move closer.');
  for(const s of [a,b]){
    assert.deepEqual(s.diagram.items.map(v=>v.label),['Grid','Motor']);
    assert.equal(s.text.content,'Power');
    assert.equal(s.background,'plain');
  }
  for(const s of [c,d])assert.ok(!s.diagram);
});
test('a negated switch does not put the device down or switch it off',()=>{
  const [,s]=scenes('Pick up your phone first.','Do not turn it off.');
  assert.equal(held(s,'phone'),'host');
  assert.equal(s.characters[0].holds[0].state,'lit');
  assert.ok(!s.characters[0].holds[0].stateTo);
});
test('a pair can be introduced by plural roles or a meeting before the handshake',()=>{
  for(const first of ['Two classmates stand in the hallway.','Two partners talk before practice.',
    'You meet someone near the exit.','Two teammates arrive for training.']){
    const [a,b,c]=scenes(first,'One explains a difficult choice.','Both clap for the speaker.');
    assert.equal(a.characters.length,2,first);
    assert.equal(b.characters[0].actions[0].action,'explain');
    assert.ok(c.characters.every(x=>x.actions[0].action==='clap'));
  }
});
test('a phone screen refers to the active device, and storage is not a table',()=>{
  const [,b,c]=scenes('Pick up the mobile phone.','Switch off the screen now.','Slip it into your pocket.');
  assert.equal(b.characters[0].holds[0].stateTo,'off');
  assert.equal(c.characters[0].holds[0].state,'off');
  assert.ok(!c.props.some(p=>p.id==='side-table'));
  assert.ok(c._review);
});
test('a phone alert is not a second event during continued typing',()=>{
  const [,,c]=scenes('Start typing at your laptop.','An alert lights up the phone.','Finish typing the final draft.');
  assert.ok(c.props.some(p=>p.id==='phone'&&p.state==='lit'&&!p.stateTo));
});
test('compression and release keep one schematic across adjacent clauses',()=>{
  const [a,b,c,d]=scenes('Gently squeeze a soft sponge.','The two sides move closer together.',
    'Now release your grip slowly.','The ends move apart again.');
  assert.deepEqual([a,b,c,d].map(s=>s.diagram?.change),['compress','compressed','release','rest']);
});
test('liquid levels distinguish a moving surface from an object floating with it',()=>{
  const [a,b,c,d]=scenes('The liquid level slowly falls.','A cork falls with the liquid.',
    'The water level is not rising.','The little leaf rises alone.');
  assert.deepEqual([a,b,c,d].map(s=>s.diagram?.change),['drain','float-down',undefined,'rise']);
  assert.equal(b.diagram.qualitative,true);
});
