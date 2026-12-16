// The offline build cannot enable either provider via an environment override.
export const REMOTE_LIMIT=0;
export function reserveAttempt(kv,limit,now=new Date()){
  if(!Number.isSafeInteger(limit)||limit<1)return false;
  const date=now.toISOString().slice(0,10);
  const previous=kv.get('daily');
  if(previous?.date>date)return false;
  const used=previous?.date===date?previous.used:0;
  if(!Number.isSafeInteger(used)||used<0||used>=limit)return false;
  // Synchronous Durable Object storage. Charge before the call, including repairs and failures.
  kv.put('daily',{date,used:used+1});
  return true;
}
