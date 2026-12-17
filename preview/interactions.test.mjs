import test from 'node:test';
import assert from 'node:assert/strict';
import {fromScript} from './scenes.mjs';
import {check,settings,setProp,changePose} from './director.mjs';
import {normalizeStoryboard} from '../src/storyboard.mjs';
import {heldPropsAt,prepareScene} from '../src/renderer.mjs';

function plan(...lines){
  const script=Array.from({length:5},(_,i)=>lines[i]||'We wait for another moment.').join('\n');
  const b=fromScript(script);
  for(const fps of [24,30])check(b,normalizeStoryboard(b),{fps});
  return b.scenes;
}
test('book closes onto the table, recall and reopen use that volume',()=>{
  const [a,b,c,d]=plan('Start reading a new novel.','Close it and look away.',
    'Remember the story from memory.','Reopen it to check the details.');
  const item=a.characters[0].holds[0].item;
  const placed=b.characters[0].holds[0],rest=c.props.find(p=>p.item===item),back=d.characters[0].holds[0];
  assert.equal(placed.item,item);
  assert.deepEqual([rest.state,rest.stateTo,back.state,back.stateTo],['closed','recall','recall','reading']);
  assert.deepEqual([rest.x,rest.y],[placed.release.x,placed.release.y]);
  assert.equal(back.item,item);
});
test('laptop keeps its location and typing pauses while closed',()=>{
  const shots=plan('Type the draft on your computer.','Shut the laptop before dinner.',
    'Keep it shut for now.','Open it and resume typing.');
  const screens=shots.slice(0,4).map(s=>s.props.find(p=>p.id==='laptop'));
  assert.equal(new Set(screens.map(p=>[p.item,p.x,p.y].join())).size,1);
  assert.deepEqual(screens.map(p=>p.stateTo??p.state),['working','closed','closed','working']);
  assert.ok(!shots[2].characters[0].actions.some(a=>a.action==='type'));
});
test('both transfer directions keep one item through the last frame',()=>{
  for(const giver of ['You hand the key to a friend.','A friend hands you the key.']){
    const [s]=plan(giver);
    const first=giver.startsWith('You')?'host':'guest';
    assert.equal(s.characters.find(c=>c.holds[0].transfer).id,first);
    const prep=prepareScene(normalizeStoryboard({scenes:[s]}).scenes[0],2,{});
    for(const fps of [24,30])for(let i=1;i<2*fps;i++){
      const props=prep.chars.flatMap(ch=>heldPropsAt(prep,ch,i/(2*fps)));
      assert.equal(props.length,1);
    }
    assert.throws(()=>setProp(s,0,settings(s)),/linked/);
    assert.throws(()=>changePose(s,'walk'),/handoff/);
  }
});
test('receiving partner keeps the key and releases it into the bag',()=>{
  const [,b,c,d,e]=plan('Two classmates meet at school.','You pick up a key.',
    'Give the key to your classmate.','She holds it for a moment.','She drops it into her tote.');
  const item=b.characters[0].holds[0].item;
  assert.equal(c.characters[0].holds[0].transfer.to,'guest');
  for(const s of [d,e]){
    assert.equal(s.characters[0].id,'guest');
    assert.equal(s.characters[0].holds[0].item,item);
  }
  const target=e.characters[0].holds[0].release.into;
  assert.equal(e.props.find(p=>p.item===target).id,'tote-bag');
});
test('storage resolves contents separately from the box and respects negation',()=>{
  const [a,b,c]=plan('Drop your coins into the crate.','Close the crate for the night.',
    'Do not put a key into the bag.');
  const h=a.characters[0].holds[0];
  assert.equal(h.id,'coins');
  assert.equal(h.release.into,b.props[0].item);
  assert.equal(b.props[0].stateTo,'closed');
  assert.ok(!c.characters[0].holds?.some(h=>h.release));
});
test('a listener yields without passing an item on a negated instruction',()=>{
  const [a,b,c]=plan('Your partner listens to your explanation.','You step aside for your partner.',
    'Do not give her the phone.');
  assert.equal(a.characters[1].actions[0].action,'listen');
  assert.equal(b.characters[0].actions[0].action,'yield');
  assert.ok(c.characters.every(ch=>!ch.holds?.some(h=>h.transfer)));
});
