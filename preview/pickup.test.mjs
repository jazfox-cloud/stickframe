import test from 'node:test';
import assert from 'node:assert/strict';
import {fromScript} from './scenes.mjs';
import {check,changePose,linked} from './director.mjs';
import {normalizeStoryboard} from '../src/storyboard.mjs';
import {gripPointAt} from '../src/layout.mjs';
import {heldPropsAt,prepareScene,jointsAt} from '../src/renderer.mjs';

function plan(...lines){
  const raw=fromScript(Array.from({length:5},(_,i)=>lines[i]||'Wait here for another moment.').join('\n'));
  const board=normalizeStoryboard(raw);
  for(const fps of [24,30])check(raw,board,{fps});
  return board.scenes;
}
test('one continuous table pickup with reachable contact and supported landing',()=>{
  for(const obj of ['key','mug']){
    const [s]=plan('Pick up the '+obj+', move it across the table and put it down.');
    const p=prepareScene(s,3), c=p.chars[0], h=c.holds[0],table=s.props.find(o=>o.id==='side-table');
    assert.ok(h.contact&&h.pickup&&h.release&&linked(h));
    const grip=point=>gripPointAt(h.id,point.x,point.y,h.scale*c.scale,h.flip??(c.facing<0));
    assert.throws(()=>changePose(s,'wave'));
    for(const [f,point] of [[h.pickup.at,h.pickup],[h.until,h.release]]){
      const hand=jointsAt(p,c,f).J[h.grip];
      const g=grip(point);
      assert.ok(Math.hypot(hand.x-g.x,hand.y-g.y)<15);
      assert.ok(Math.abs(table.y-table.scale*78-point.y-(obj==='key'?78:82)*h.scale)<4);
    }
    for(let i=0;i<90;i++){
      const hp=heldPropsAt(p,c,i/90);
      assert.equal(hp.length,1);
      assert.ok(hp[0].y<=h.pickup.y+2,'do not dip into the table');
      if(hp[0].phase==='held'){
        const j=jointsAt(p,c,i/90).J[h.grip];
        const g=grip(hp[0]);
        assert.ok(Math.hypot(j.x-g.x,j.y-g.y)<15);
      }
    }
  }
});
test('the same item can be picked up from its previous landing',()=>{
  const [a,b,c]=plan('Pick up the coffee mug.','Put the mug on the table.','Pick it up once again.');
  const [take,down,again]=[a,b,c].map(s=>s.characters[0].holds[0]);
  assert.equal(take.item,again.item);
  assert.deepEqual([again.pickup.x,again.pickup.y],[down.release.x,down.release.y]);
});
test('stored contents reappear on opening, leave through the mouth and transfer once',()=>{
  for(const [obj,kind] of [['coins','box'],['key','bag'],['phone','bag']]){
    const [a,b,c,d,e]=plan('Put the '+obj+' inside the '+kind+'.','Close it for the night.',
      'Open it again before leaving.','Take the '+obj+' out of the '+kind+'.','Hand it to your neighbor.');
    const put=a.characters[0].holds[0],h=d.characters[0].holds[0];
    assert.equal(c.props[0].contents[0].id,obj);
    assert.equal(h.retrieve.from,put.release.into);
    assert.equal(h.item,put.item);
    assert.equal(e.characters[1].holds[0].item,put.item);
    assert.ok(linked(h));
    assert.throws(()=>changePose(d,'wave'));
    const p=prepareScene(d,3),ch=p.chars[0],hand=jointsAt(p,ch,h.at).J[h.grip];
    assert.ok(Math.hypot(hand.x-h.retrieve.x,hand.y-h.retrieve.y)<35);
  }
});
test('no retrieval through a wrong container, on negation or on repeated storage',()=>{
  const shots=plan('Put the key inside the bag.','Do not take the key out.',
    'Remove the key from the box.','Put the key in the bag.','Keep the bag closed today.');
  for(const s of shots.slice(1))assert.ok(!s.characters.some(c=>c.holds.length));
});
test('a stored item cannot pop straight into a hand on a later exchange',()=>{
  const [,b]=plan('Store the key inside the bag.','Give the key to a friend.');
  const h=b.characters[0].holds[0];
  assert.ok(h.retrieve.at+h.retrieve.dur<h.transfer.at);
});
test('a single passer crosses in either direction, with the correct holder',()=>{
  for(const direction of ['right','left']){
    const [setup,lift,s]=plan('A friend waits by the doorway.','She picks up a key.',
      'She walks through the door to the '+direction+'.');
    assert.equal(s.pass.direction,direction);
    const side=shot=>Math.sign(shot.characters.find(c=>c.id==='guest').x-540);
    assert.equal(side(setup),side(lift));
    assert.equal(side(lift),side(s));
    assert.equal(s.pass.who,'guest');
    assert.equal(s.characters.find(c=>c.id==='guest').holds[0].id,'key');
    assert.throws(()=>changePose(s,'wave'));
  }
  const [,s]=plan('Two people meet at the door.','Do not walk through the door.');
  assert.equal(s.pass,null);
});
test('a reverse crossing leaves room for both actors in the next frontal shot',()=>{
  const shots=plan('Your friend waits near the door.','She carries a coffee mug.',
    'She walks through the doorway.','She carries a coffee mug.','Your friend waits near the door.');
  assert.equal(shots[2].pass.direction,'left');
  const [holder,other]=shots[3].characters;
  assert.equal(holder.id,'guest');
  assert.ok(Math.abs(holder.x-other.x)>250);
});
