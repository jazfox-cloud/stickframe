import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {check,setProp,slots,settings} from './director.mjs';
import {fromScript} from './scenes.mjs';
import {normalizeStoryboard} from '../src/storyboard.mjs';
import {heldPropsAt,prepareScene} from '../src/renderer.mjs';
const mug=()=>JSON.parse(readFileSync(new URL('../samples/round2/storyboard-mug-table.json',import.meta.url)));
const hand=b=>b.scenes[1].characters[0].holds[0];
test('omitted release duration still fits inside the pickup interval',()=>{
  const b=mug(),h=hand(b);
  delete h.releaseDur;h.at=h.until-.08;
  assert.throws(()=>check(b),/releaseDur/);
});
test('release size is constrained over the entire blend',()=>{
  const b=mug();hand(b).release.scale=1.4;
  assert.throws(()=>check(b),/handoff-continuity/);
});
test('a released item cannot also be picked up again while still rendered',()=>{
  const b=mug(),c=b.scenes[1].characters[0];
  c.holds.push({id:'coffee',at:.77,grip:'handR'});
  assert.throws(()=>check(b),/handoff-continuity/);
  c.holds[1].instance='second-mug';
  check(b);
});
test('old two-layer placement upgrades on edit, with no duplicate layers or stale sounds',()=>{
  const b=mug(),s=b.scenes[1],h=hand(b);
  s.props.push({id:h.id,appearAt:h.until,...h.release});
  delete h.release;delete h.releaseDur;
  assert.equal(settings(s).placement,'handoff');
  setProp(s,0,{...settings(s),release:70});
  assert.equal(hand(b).release.x,665);
  assert.deepEqual(s.sfx.map(f=>f.at),[.7]);
  assert.ok(!s.props.some(p=>p.id==='coffee'));
  check(b);
});
test('same-type independent instances keep IDs, grip and scale on edit',()=>{
  const b=mug(),s=b.scenes[1],h=hand(b);
  h.instance='right';
  s.characters[0].holds.push({id:'coffee',instance:'left',grip:'handL',scale:.55});
  setProp(s,0,{...settings(s),release:65});
  const item=slots(s).find(p=>p.instance==='right');
  assert.equal(item.grip,'handR');assert.equal(item.scale,.62);
  assert.equal(item.release.x,665);check(b);
});
test('scripted handoffs have a single visible carrier across release at 24 and 30 fps',()=>{
  for(const [first,line,surface] of [
    ['You pick up your phone.','Leave the phone outside the room.','outside-door'],
    ['You carry a coffee mug.','Place it on the table.','side-table'],
    ['Your neighbor picks up a box.','She sets it down on the table.','side-table']]){
    const b=fromScript([first,line,...Array(3).fill('You wait a little longer.')].join('\n'));
    const s=b.scenes[1],h=hand(b);
    assert.equal(h.release.surface,surface);
    if(surface==='side-table')assert.equal(h.release.x,s.props.find(p=>p.id==='side-table').x);
    else assert.ok(h.release.x>s.props.find(p=>p.id==='door').x);
    assert.ok(!s.props.some(p=>p.id===h.id));
    const norm=normalizeStoryboard(b),prep=prepareScene(norm.scenes[1],2.15,{});
    for(const fps of [24,30]){
      check(b,norm,{fps});
      const k=Math.ceil(2.15*fps*h.until);
      const samples=[k-1,k,k+1].map(n=>heldPropsAt(prep,prep.chars[0],n/(fps*2.15)));
      assert.ok(samples.every(items=>items.length===1));
      assert.deepEqual(samples.map(items=>items[0].phase),['releasing','released','released']);
      assert.equal(samples[2][0].x,h.release.x);
    }
  }
});
test('a right-side placement is not mirrored again in the following shot',()=>{
  const b=fromScript(['Two neighbors meet in the park.','Your neighbor picks up a box.',
    'She carries it across the path.','She puts it down on the table.','It remains on the table.'].join('\n'));
  const [release,next]=b.scenes.slice(-2);
  const point=release.characters[0].holds[0].release;
  for(const id of ['box','side-table'])assert.equal(next.props.find(p=>p.id===id).x,point.x);
});
