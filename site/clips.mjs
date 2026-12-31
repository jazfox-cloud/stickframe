// Permanent public link codes. Never recycle a suffix or a content ID for a new cut.
// The destination can change without rewriting the history of the referring video.
const originals=['key','phone','growth','recall','bus','bounce','coffee','one-task','wheel','focus','bag','first-run'];
export const clips=[
  ['seed','wb_seed','growth'],['ball','wb_ball','bounce'],['wheel','wb_wheel','wheel'],
  ['sketch','story_sketch',null],['bus','story_bus',null],
  ...originals.map((template,i)=>{
    const number=String(i+1).padStart(2,'0');
    return [number,number+'_'+template,template];
  })
].map(([suffix,id,template])=>({suffix,id,template}));

export const clipTargets=clips.map(c=>c.id+':'+(c.template||'-')).join(' ');
export const clipLinks=clips.flatMap(({suffix,id,template})=>
  [['y','youtube','stickmankit_shorts'],['t','tiktok','stickmankit_tiktok']].map(([prefix,platform,campaign])=>{
    const query=new URLSearchParams();
    if(template)query.set('template',template);
    query.set('utm_source',platform);
    query.set('utm_medium','organic_social');
    query.set('utm_campaign',campaign);
    query.set('utm_content',id);
    const target=(template?'/':'/templates/')+'?'+query+(template==='key'?'#portrait':'');
    return {code:prefix+suffix,id,platform,target};
  })
);
