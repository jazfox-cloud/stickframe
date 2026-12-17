import test from 'node:test';
import assert from 'node:assert/strict';
import {fromScript} from './scenes.mjs';
import {normalizeStoryboard,validateStoryboard} from '../src/storyboard.mjs';
import {PROPS,BACKGROUNDS,DIAGRAMS} from '../src/library.mjs';
import {qaStoryboard} from '../src/qa.mjs';
import {check} from './director.mjs';

const plan=(...lines)=>fromScript(Array.from({length:5},(_,i)=>lines[i]||'We pause to consider the result.').join('\n'));
const items=s=>[...s.props,...s.characters.flatMap(c=>c.holds||[])];
const has=(s,id)=>items(s).some(p=>p.id===id);
const acting=(s,id)=>s.characters.some(c=>c.actions.some(a=>a.action===id));

test('open, close, keep shut and reopen refer to the same book',()=>{
  const raw=plan('Please open the book on your lap.','Shut it and recall the ending.',
    'Keep the book closed for now.','Open it again to check.',
    'Turn the page and continue reading.');
  const [open,shut,still,reopen,next]=raw.scenes;
  assert.ok(has(open,'open-book'));
  const h=shut.characters[0].holds[0],rest=still.props.find(p=>p.item===h.item);
  assert.equal(h.stateTo,'closed');
  assert.equal(h.release.state,'closed');
  assert.equal(rest.state,'closed');
  assert.deepEqual([rest.x,rest.y],[h.release.x,h.release.y]);
  assert.equal(reopen.characters[0].holds[0].item,h.item);
  assert.equal(reopen.characters[0].holds[0].stateTo,'reading');
  assert.ok(has(reopen,'open-book')&&has(next,'open-book'));
  assert.ok(raw.scenes.every(s=>s.background===open.background));
});
test('an ignored alert stays out of the hand and the book is not mistaken for the message',()=>{
  const [a,b,c]=plan('A phone lights up beside your book.','Ignore the message and keep reading.',
    'Do not check the phone yet.').scenes;
  assert.ok(has(a,'phone')&&has(a,'open-book')&&acting(a,'sit-alert'));
  assert.ok(has(b,'open-book')&&!acting(b,'sit-phone'));
  assert.ok(!acting(c,'sit-phone')&&!acting(c,'phone'));
});
test('phone put-down preserves state and has one timed landing',()=>{
  const [start,put,end]=plan('You pick up your phone now.','Switch it off and put it down.',
    'The phone stays on the table.').scenes;
  assert.ok(acting(start,'sit-phone'));
  const h=put.characters[0].holds.find(p=>p.id==='phone');
  assert.equal(h.stateTo,'off');
  assert.ok(h.stateAt<h.until);
  assert.equal(h.release.state,'off');
  assert.equal(h.release.surface,'side-table');
  assert.ok(!put.props.some(p=>p.id==='phone'));
  assert.equal(end.props.find(p=>p.id==='phone').state,'off');
});
test('a pair stays distinct and takes turns, passing geometry QA',()=>{
  const raw=plan('Two colleagues meet in an office.','One explains a difficult choice.',
    'The other listens without interrupting.','They shake hands and smile.','Both wave to each other.');
  for(const s of raw.scenes)assert.deepEqual(s.characters.map(c=>c.id),['host','guest']);
  assert.ok(raw.scenes[3].characters.every(c=>c.actions[0].action==='handshake'));
  assert.ok(qaStoryboard(normalizeStoryboard(raw)).pass);
});
test('unavailable concepts do not trigger arbitrary substitutes',()=>{
  for(const s of plan('Water escapes from a loaf of bread.','The moon looks different every night.',
    'Two minutes later we start again.','A monkey walks near the fountain.',
    'The forest changes after the storm.').scenes.slice(0,4)){
    assert.ok(!has(s,'plant')&&!has(s,'key')&&!has(s,'open-book'));
    assert.equal(s.characters.length,1);
  }
  const [s]=plan('A comet crosses the evening sky.').scenes;
  assert.ok(s._review);
  assert.equal(items(s).length,0);
});
test('retains every line, validates catalogs, rejects wrong length and numbers',()=>{
  const lines=['A friend arrives with a package.','She offers you a small box.',
    'You carry the package across the room.','Set the box on the table.','Both smile at each other.'];
  const board=plan(...lines);
  assert.deepEqual(board.scenes.map(s=>s.narration),lines);
  assert.deepEqual(board,plan(...lines));
  validateStoryboard(board,{props:PROPS,backgrounds:BACKGROUNDS,diagrams:DIAGRAMS});
  check(board,normalizeStoryboard(board));
  assert.throws(()=>plan('Claim a gain of 98 percent.'));
  assert.throws(()=>plan('Much too short.'));
});

test('do not turn a postponed or negated interaction into a positive one',()=>{
  for(const line of ['Never read that new message.','Check the phone only after class.',
    'Finish your work before checking notifications.','Do not pick up the phone.']){
    const s=plan(line).scenes[0];
    assert.ok(!acting(s,'sit-phone')&&!acting(s,'phone'),line);
  }
  assert.ok(plan('You never shake hands with strangers.').scenes[0].characters.every(c=>c.actions[0].action!=='handshake'));
});
test('object disambiguation keeps keys, coins and incidental words separate',()=>{
  const [money,record,object,work]=plan('Buying small items can add up.',
    'Write the price in your notebook.','Carry a box to the office.',
    'Pay attention to the laptop screen.').scenes;
  assert.ok(has(money,'coins')&&has(record,'open-book')&&has(record,'coins'));
  assert.ok(has(object,'box'));
  assert.ok(has(work,'laptop')&&!has(work,'coins'));
});
test('the cast does not vanish when a person handles an object',()=>{
  const r=plan('Two neighbors meet outside the building.','One neighbor lifts a box.',
    'The other points at the box.','Both friends wave to each other.');
  for(const s of r.scenes.slice(0,4))assert.equal(s.characters.length,2);
  assert.ok(has(r.scenes[1],'box'));
});
test('negation after the main verb does not reverse a positive reading instruction',()=>{
  const [a,b,c,d,e]=plan('Read the final page without stopping.','Read the latest email from work.',
    'Read the message on your phone.','Continue reading the book in peace.',
    'Close the book without losing your place.').scenes;
  assert.ok(has(a,'open-book')&&has(d,'open-book'));
  assert.ok(has(b,'laptop')&&!has(b,'open-book'));
  assert.ok(has(c,'phone'));
  assert.equal(e.characters[0].holds[0].release.state,'closed');
});
test('a pair can approach a shared entrance without collapsing into one position',()=>{
  const s=plan('Two people approach the door together.','They both walk through the doorway.',
    'They stop and shake hands.').scenes;
  assert.ok(s[1].characters[0].xTo+200<s[1].characters[1].xTo);
});

test('a device retains its owner until an explicit put-down',()=>{
  const scenes=plan('Check your phone during the break.','Turn off the phone for now.',
    'Keep it off a little longer.','Put it down by the cup.','The phone rests on the desk.').scenes;
  for(const s of scenes.slice(0,3)){
    assert.ok(s.characters[0].holds?.some(h=>h.id==='phone'));
    assert.ok(!s.props.some(p=>p.id==='phone'));
  }
  assert.equal(scenes[1].characters[0].holds[0].stateTo,'off');
  assert.equal(scenes[2].characters[0].holds[0].state,'off');
  assert.ok(!scenes[4].characters[0].holds);
});
test('speaker selection follows the subject instead of the object of an instruction',()=>{
  const [a,b,c]=plan('A coworker waves from the doorway.','She explains a difficult task.',
    'You thank your colleague for helping.').scenes;
  assert.equal(a.characters[1].actions[0].action,'wave');
  assert.equal(b.characters[1].actions[0].action,'explain');
  assert.equal(c.characters[0].actions[0].action,'bow');
  assert.ok(b.props.some(p=>p.id==='door'));
});
test('a tall tree cannot be represented by a houseplant',()=>{
  const [s]=plan('A tree casts a long shadow.').scenes;
  assert.ok(!has(s,'plant')&&s._review);
});
