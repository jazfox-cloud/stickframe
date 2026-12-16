import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {autoLight,changePose,states,settings,slots,setProp,check,seated} from './director.mjs';
import {normalizeStoryboard} from '../src/storyboard.mjs';
import {fromScript} from './scenes.mjs';
import {generate} from './provider.mjs';
import {REMOTE_LIMIT,reserveAttempt} from './quota.mjs';
const load=path=>JSON.parse(readFileSync(new URL(path,import.meta.url)));
const original=load('../samples/focus/storyboard-focus.json');
const script=original.scenes.map(s=>s.narration).join('\n');
test('authored shots expose both layers, handoff edits preserve the set and other scenes',()=>{
  const raw=structuredClone(original),s=raw.scenes[3];
  assert.deepEqual(slots(s).map(p=>p.id),['phone','open-book']);
  const v=settings(s);
  assert.equal(v.placement,'handoff');
  setProp(s,0,{...v,stateAt:51,release:73});
  const held=s.characters[0].holds[0];
  assert.equal(held.until,.73);
  assert.equal(held.stateAt,.51);
  assert.deepEqual(held.release,original.scenes[3].characters[0].holds[0].release);
  assert.equal(held.scale,.66);
  assert.equal(held.releaseDur,.18);
  assert.ok(!s.props.some(p=>p.id==='phone'));
  assert.ok(!s.sfx.some(f=>f.at===.68));
  assert.deepEqual(s.characters[0].actions,original.scenes[3].characters[0].actions);
  check(raw);
  assert.throws(()=>setProp(structuredClone(s),0,{...v,stateAt:98}));
});
test('each action and state can be staged from a script, without invented states',()=>{
  for(const pose of seated){
    const raw=fromScript(script),s=raw.scenes[2];
    changePose(s,pose);
    for(const [id,list] of Object.entries(states)){
      for(const state of list){
        setProp(s,0,{prop:id,state,placement:id==='phone'?'handR':'both'});
        assert.equal(settings(s).state,state);
        check(raw);
      }
    }
    assert.throws(()=>setProp(s,0,{prop:'phone',state:'invented',placement:'stage'}));
  }
});
test('export rejects stale title, action, state and narration',()=>{
  const view=normalizeStoryboard(original);
  check(original,view);
  for(const edit of [s=>s.text={content:'Hello'},s=>s.characters[0].actions[0].action='scan',
    s=>s.props.at(-1).state='lit',s=>s.narration='Try again with a different line.']){
    const raw=structuredClone(original);edit(raw.scenes[0]);
    assert.throws(()=>check(raw,view),/Preview changed/);
  }
});
test('automatic seated action has a seat; avoid matching rain inside brain',()=>{
  const board=fromScript('Open the book and start reading.\n'+Array(4).fill('Your brain can spot a pattern.').join('\n'));
  assert.ok(board.scenes[0].props.some(p=>p.id==='chair'));
  assert.equal(board.scenes[1].props[0].id,'brain');
});
test('remote disabled with no binding on the static candidate',()=>{
  assert.equal(REMOTE_LIMIT,0);
  assert.equal(load('../wrangler.ai-preview.jsonc').vars.MAX_CALLS,'0');
  const config=load('../wrangler.studio.jsonc');
  for(const key of ['ai','main','durable_objects'])assert.ok(!(key in config));
});
test('UTC changes day once, zero cannot spend and a rollback cannot reopen quota',()=>{
  const kv=Object.assign(new Map(),{put:Map.prototype.set}),take=(date,limit=2)=>reserveAttempt(kv,limit,new Date(date));
  const eve='2026-12-16T15:59:59-08:00',next='2026-12-16T16:00:00-08:00';
  assert.equal(take(eve,0),false);assert.equal(kv.size,0);
  assert.ok(take(eve));assert.ok(take(eve));assert.ok(!take(eve));
  assert.ok(take(next));assert.ok(!take(eve));
  assert.deepEqual(kv.get('daily'),{date:'2026-12-17',used:1});
});
test('malformed provider output including commentary fails closed after two charged mock attempts',async()=>{
  const kv=Object.assign(new Map(),{put:Map.prototype.set});
  await assert.rejects(generate({PROVIDER:'cloudflare',AI:{run:async()=>({response:'before {} after'})}},'example',()=>reserveAttempt(kv,2)),e=>e.stage==='validation');
  assert.equal(kv.get('daily').used,2);
});

test('light defaults are conservative when capacity is low',()=>{
  assert.ok(autoLight({hardwareConcurrency:2}));assert.ok(autoLight({deviceMemory:4}));
  assert.ok(!autoLight({hardwareConcurrency:8,deviceMemory:8}));
  assert.ok(!autoLight({}));
});
