import test from 'node:test';
import assert from 'node:assert/strict';
import {fromScript} from './scenes.mjs';
import {check} from './director.mjs';
import {normalizeStoryboard} from '../src/storyboard.mjs';

const plan=(...lines)=>{
  while(lines.length<5)lines.push('We wait for another moment.');
  const board=fromScript(lines.join('\n'));
  assert.deepEqual(board.scenes.map(s=>s.narration),lines);
  for(const fps of [24,30])check(board,normalizeStoryboard(board),{fps});
  return board.scenes;
};
const holder=(s,id)=>s.characters.find(c=>c.holds?.some(h=>h.item===id&&!h.transfer))?.id;
test('named actors keep their roles across changes of speaker',()=>{
  const [a,b,c,d,e]=plan('Alma and Joel meet at work.','Joel picks up a key.',
    'Joel hands it to Alma.','Joel pauses while Alma listens.','Alma puts it in her bag.');
  assert.equal(a.characters.length,2);
  assert.equal(holder(b,'key'),'guest');
  for(const shot of [c,d,e])assert.equal(holder(shot,'key'),'host');
  assert.equal(e.characters[0].holds[0].release.into,e.props[0].item);
});
test('negative handoffs with contractions preserve the sender',()=>{
  for(const neg of ["doesn't","won't",'does not','never']){
    const [,s]=plan('My neighbor picks up a key.',"She "+neg+" give me the key.");
    assert.ok(s.characters.every(c=>!c.holds?.some(h=>h.transfer)));
    assert.equal(holder(s,'key'),'guest');
  }
});
test('a receiver is the subject of receiving, not the sender',()=>{
  const [,s,t]=plan('A teammate picks up a mug.','You receive the mug from your teammate.',
    'You thank your teammate warmly.');
  assert.equal(holder(s,'coffee'),'host');
  assert.equal(holder(t,'coffee'),'host');
  assert.equal(s.characters[1].holds[0].transfer.to,'host');
});
test('coin pickup, desk and storage keep the same object',()=>{
  const [a,b,c]=plan('Pick up some coins carefully.','Put them on the table.',
    'Pick the coins up again.');
  const [u,v,w]=[a,b,c].map(s=>s.characters[0].holds[0]);
  assert.ok(u.pickup&&v.release&&w.pickup);
  assert.equal(w.item,u.item);
  assert.deepEqual([w.pickup.x,w.pickup.y],[v.release.x,v.release.y]);
});
test('a physical spinner can speed up, slow down and stay stopped',()=>{
  const s=plan('The wheel starts to rotate.','It spins a little faster.',
    'Friction slows the wheel down.','The wheel comes to a stop.','It remains completely still now.');
  assert.deepEqual(s.map(s=>s.diagram?.spin),['start','faster','slower','stop','still']);
  for(const shot of s)assert.equal(shot.diagram.change,'rotate');
  const [x,y]=plan('The discussion takes another turn.','The wheel does not spin today.');
  assert.ok(!x.diagram&&!y.diagram);
});
test('a named path survives an interruption without a false destination',()=>{
  const [a,b,c,d,e]=plan('Water flows from the reservoir into the town.',
    'The flow slows down considerably.','The flow stops at the barrier.',
    'The flow starts moving again.','A student closes the textbook.');
  for(const s of [a,b,c,d])assert.deepEqual(s.diagram.items.map(o=>o.label),['Reservoir','Town']);
  assert.deepEqual([b,c,d].map(s=>s.diagram.flow),['slow','blocked','moving']);
  assert.ok(!e.diagram?.flow);
});
test('rotor phase and velocity agree at cuts with unequal speech durations',async()=>{
  const {prepareScene,rotationAt}=await import('../src/renderer.mjs');
  const {scenes}=normalizeStoryboard({scenes:plan('The rotor starts turning clockwise.',
    'It starts spinning much faster.','The rotor comes to a stop.','It stays still for now.')});
  let prior,angle=0;
  for(const [i,duration] of [2.3,3.2,2.7,1.6].entries()){
    const p=prepareScene(scenes[i],duration,prior?.endPoses);
    assert.equal(rotationAt(p.spin,0),angle);
    if(prior)assert.equal(p.spin.v0,prior.spin.v1);
    angle=rotationAt(p.spin,duration);
    if(i>=2)assert.equal(rotationAt(p.spin,1.4),angle);
    prior=p;
  }
});
test('a look at a held object keeps its size and current owner',()=>{
  const [a,b,c]=plan('I give the key to my neighbor.','My neighbor examines it closely.',
    'My neighbor checks the key.');
  for(const s of [b,c]){
    assert.equal(holder(s,'key'),'guest');
    assert.equal(s.props.filter(p=>p.id==='key').length,0);
    assert.equal(s.characters.find(c=>c.id==='guest').holds[0].scale,
      a.characters.find(c=>c.id==='guest').holds[0].scale);
  }
});
test('swapping roles exchanges the speaker and listener on the same beat',()=>{
  const [,s,t,u]=plan('Two students meet at school.','They swap their roles now.',
    'They switch roles once again.','They never switch roles here.');
  const turns=s=>s.characters.map(c=>c.actions.map(a=>a.action));
  assert.deepEqual(turns(s),[['explain','listen'],['listen','explain']]);
  assert.deepEqual(turns(t),turns(s).reverse());
  assert.equal(s.characters[0].actions[1].at,s.characters[1].actions[1].at);
  assert.deepEqual(turns(u),[['idle'],['idle']]);
});
test('trailing adverbs are not part of a flow destination',()=>{
  for(const tail of ['again','once more','slowly']){
    const [s]=plan('Water flows from the lake into the main canal '+tail+'.');
    assert.deepEqual(s.diagram.items.map(o=>o.label.toLowerCase()),['lake','main canal']);
  }
});
test('a named rotor can come to rest after an insert shot',()=>{
  const [,b,c,d,e]=plan('The flywheel begins to spin.','An engineer watches the machine.',
    'The flywheel slowly comes to rest.','The fan of jazz stops singing.','The wheel stops a cart.');
  assert.ok(!b.diagram);
  assert.equal(c.diagram?.spin,'stop');
  assert.ok(!d.diagram?.spin&&!e.diagram?.spin);
});
