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

const holder=(shot,item)=>shot.characters.find(c=>c.holds?.some(h=>h.item===item));
test('a speaker keeps the received key until storage, even across a listening shot',()=>{
  const [,b,c,d,e]=plan('Two classmates meet in the hall.','You hand your classmate a key.',
    'She explains what the key opens.','You listen and nod slowly.','She puts it in her bag.');
  for(const shot of [c,d,e]){
    const person=holder(shot,'key');
    assert.equal(person?.id,'guest');
    assert.equal(person.holds[0].grip,b.characters[1].holds[0].grip);
    assert.ok(!shot.props.some(p=>p.id==='key'));
  }
  assert.equal(holder(e,'key').holds[0].release.into,e.props.find(p=>p.id==='tote-bag').item);
});
test('hand as a noun and a refused transfer never switch the owner',()=>{
  const shots=plan('You pick up a key.','You greet a friend outside.',
    'Do not give her the key.','Keep it in your hand.','Put it in the box.');
  for(const shot of shots){
    assert.equal(holder(shot,'key')?.id,'host');
    assert.ok(!holder(shot,'key').holds[0].transfer);
  }
  assert.ok(holder(shots[4],'key').holds[0].release.into);
});
test('dialogue does not reset a phone before the partner gives it back',()=>{
  const [,b,c,d,e]=plan('Two neighbors meet near school.','One hands the other a phone.',
    'The other says thank you.','She gives it back to you.','You slip it into a bag.');
  assert.equal(holder(c,'phone')?.id,'guest');
  assert.equal(d.characters[1].holds[0].transfer.to,'host');
  assert.equal(holder(e,'phone').id,'host');
  assert.equal(holder(e,'phone').holds[0].state,b.characters[0].holds[0].state);
});
test('a pause after storage preserves the full container and its location through closure',()=>{
  const [a,b,c,d,e]=plan('Place the coins inside a box.','Pause for a short moment.',
    'Now close it with care.','The box stays on the floor.','Open the box once again.');
  const box=a.props[0];
  assert.deepEqual([a,b,c,d,e].map(s=>{
    const p=s.props.find(p=>p.item===box.item);
    assert.deepEqual([p.x,p.y],[box.x,box.y]);
    return p.stateTo??p.state;
  }),['full','full','closed','closed','full']);
});
test('a seated reader can pause during recall without losing the chair or book',()=>{
  const shots=plan('Read the first chapter slowly.','Close the book for now.',
    'Recall the most important idea.','Pause and think for a moment.','Open it again to check.');
  const seats=shots.map(s=>s.props.find(p=>p.id==='chair'));
  for(const seat of seats)assert.deepEqual(seat,seats[0]);
  assert.equal(shots[3].props.find(p=>p.item==='volume').state,'recall');
  assert.equal(holder(shots[4],'volume').holds[0].stateTo,'reading');
});
test('a phone turned off after receipt is still dark on return',()=>{
  const [,b,c,d,e]=plan('Two classmates meet at school.','Your classmate hands you the phone.',
    'You turn the phone off.','You hand it back to her.','She puts it inside her bag.');
  assert.equal(holder(c,'phone').holds[0].stateTo,'off');
  assert.equal(b.characters[1].holds[0].transfer.to,'host');
  assert.equal(d.characters[0].holds[0].transfer.to,'guest');
  assert.equal(holder(e,'phone').holds[0].state,'off');
});
test('a return to a wide shot does not push the held coins offscreen',()=>{
  const a='Two friends meet at the entrance.',b='She listens to your explanation.';
  const shots=plan(a,b,'I hand you the coins.',b,a);
  assert.equal(holder(shots[4],'coins').id,'guest');
  assert.equal(shots[4].characters[1].facing,-1);
});
test('a floating object follows the surface without replaying the same rise',()=>{
  const shots=plan('A toy floats in a tank.','The liquid level rises slowly.',
    'It moves up with the liquid.','The liquid level drops suddenly.','It follows the liquid down.');
  assert.deepEqual(shots.map(s=>s.diagram?.change),['float-up','float-up','float-up','float-down','float-down']);
  assert.deepEqual(shots.map(s=>s.diagram?.levelPose),['low',undefined,'high',undefined,'low']);
  const [x,y]=plan('The water level does not drop.','A bird floats in the sky.');
  assert.ok(!x.diagram&&!y.diagram);
});
test('an accepted cup keeps one owner across dialogue, carrying and release',()=>{
  const [a,b,c,d]=plan('Your friend offers you a mug.','You thank her for the drink.',
    'You carry the mug carefully.','You put it on the table.');
  assert.equal(a.characters[1].holds[0].transfer.to,'host');
  for(const shot of [b,c,d])assert.equal(holder(shot,'coffee').id,'host');
  const h=holder(d,'coffee').holds[0];
  assert.equal(h.release.x,d.props.find(p=>p.id==='side-table').x);
  const [decline]=plan('A friend offers you tea.','You politely decline the offer.');
  assert.ok(!decline.characters.some(c=>c.holds?.some(h=>h.transfer)));
});
