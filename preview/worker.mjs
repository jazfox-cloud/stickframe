import { DurableObject } from 'cloudflare:workers';
import { generate } from './provider.mjs';

import { REMOTE_LIMIT,reserveAttempt } from './quota.mjs';
const allowed=env=>Math.min(REMOTE_LIMIT,Number(env.MAX_CALLS));
export class PreviewQuota extends DurableObject {
  reserve() {
    return reserveAttempt(this.ctx.storage.kv,allowed(this.env));
  }
}

const reply=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store','X-Robots-Tag':'noindex'}});
export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    if(url.pathname!=='/api/storyboard')return reply({error:'Unknown route'},404);
    if(request.method!=='POST')return reply({error:'POST required'},405);
    if(request.headers.get('origin')!==url.origin || !request.headers.get('content-type')?.startsWith('application/json'))
      return reply({error:'Use the studio to create a video.'},403);
    if(!(Number(request.headers.get('content-length')||Infinity)<=1024))return reply({error:'Shorten your topic.'},413);
    const body=await request.json().catch(()=>null);
    const topic=typeof body?.topic==='string'?body.topic.trim():'';
    if(topic.length<3 || topic.length>180)return reply({error:'Enter a topic of 3–180 characters.'},400);
    if(!(allowed(env)>0))return reply({error:'Online generation is disabled. Use script mode.'},503);
    try{
      const quota=env.QUOTA.getByName('stickframe-preview');
      const output=await generate(env,topic,()=>quota.reserve());
      return output?reply(output):reply({error:'Preview generation limit reached. You can still play or export existing scenes.'},429);
    }catch(e){
      console.warn(JSON.stringify({stage:e.stage||'quota',code:e.code||null,attempt:e.attempt||null}));
      if(e.stage==='inference')return reply({error:'Model unavailable. Use script mode.',stage:e.stage},503);
      return reply({error:'Could not produce a valid storyboard. Your current scenes are unchanged.'},502);
    }
  }
};
