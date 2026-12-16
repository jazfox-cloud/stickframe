import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generate,compile,infer} from './provider.mjs';
const line={line:'You sit down to work and your phone lights up.',label:'A distraction',prop:'phone',action:'scratch',mood:'surprised',place:'office'};
const draft={title:'Distracted',scenes:Array(5).fill(line)};
test('reject invalid and unsupported storyboards',()=>{
  for(const edit of [{line:'85 percent of people say so'},{prop:'random'},{label:'<img>'}]){
    assert.throws(()=>compile({...draft,scenes:[{...line,...edit},...draft.scenes.slice(1)]}));
  }
  assert.throws(()=>compile({...draft,scenes:{}}));
});
test('one repair, each attempt reserved before use',async()=>{
  let calls=0,reserved=0;
  const env={PROVIDER:'cloudflare',AI:{async run(id,opts){
    assert.equal(opts.max_tokens,1350);
    assert.equal(++calls,reserved);
    return {response:calls===1?'not JSON':JSON.stringify(draft)};
  }}};
  const result=await generate(env,'focus',()=>++reserved);
  assert.equal(result.attempt,2);
  assert.equal(result.board.scenes.length,5);
  assert.equal(await generate(env,'focus',()=>false),null);
  assert.equal(calls,2);
});
test('Ubuntu contract is server-only, no automatic paid fallback',async t=>{
  const env={PROVIDER:'ubuntu',OLLAMA_URL:'https://example.invalid',ACCESS_ID:'test',ACCESS_SECRET:'test'};
  const spy=t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(url.href,'https://example.invalid/api/chat');
    assert.equal(JSON.parse(opts.body).model,'qwen3:8b');
    assert.equal(opts.redirect,'error');
    assert.equal(opts.headers['CF-Access-Client-Secret'],'test');
    return Response.json({message:{content:JSON.stringify(draft)}});
  });
  assert.deepEqual((await generate(env,'focus',()=>true)).board,compile(draft));
  await assert.rejects(infer({...env,ACCESS_ID:''},[]));
  await assert.rejects(infer({...env,OLLAMA_URL:'http://localhost'},[]));
  await assert.rejects(infer({...env,PROVIDER:'invalid'},[]));
  assert.equal(spy.mock.callCount(),1);
});
test('replacement model and usage include repair costs without logging the topic',async()=>{
  let n=0;
  const env={PROVIDER:'cloudflare',AI:{run:async model=>{
    assert.equal(model,'@cf/google/gemma-4-26b-a4b-it');
    return {choices:[{message:{content:n++?JSON.stringify(draft):'{}'}}],usage:{prompt_tokens:400,completion_tokens:300}};
  }}};
  const output=await generate(env,'private context',()=>true);
  assert.deepEqual(output.calls.map(c=>[c.input,c.output]),[[400,300],[400,300]]);
  assert.ok(!JSON.stringify(output.calls).includes('private context'));
});
test('no model reroll on a service outage and no raw error passthrough',async()=>{
  let n=0;
  await assert.rejects(generate({PROVIDER:'cloudflare',AI:{run:()=>{n++;throw Error('5035 private')}}},'focus',()=>true),
    e=>e.stage==='inference' && e.code==='5035' && !e.message.includes('private'));
  assert.equal(n,1);
});
import {fromScript,editLine} from './scenes.mjs';
test('script mode and a single edit preserve the other scenes',()=>{
  const raw=fromScript(Array(5).fill(line.line).join('\n'));
  const edited=editLine(raw,2,'Keep your phone outside the room while you work.');
  assert.equal(edited.scenes[2].props[0].id,'phone');
  assert.equal(raw.scenes[2].narration,line.line);
  assert.notEqual(edited.scenes[2].narration,line.line);
  for(const i of [0,1,3,4])assert.deepEqual(edited.scenes[i],raw.scenes[i]);
  assert.throws(()=>editLine(raw,0,'Everyone gains 80 percent.'));
  assert.throws(()=>fromScript('One sentence only.'));
});
