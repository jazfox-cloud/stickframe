// A qualitative insert needs evidence of both a subject and a physical change.
// Resolve one uninterrupted thread at a time. Never rewrite the spoken line.
const water=/\b(water(?= .*freez)|puddles?|ice(?: cubes?)?|meltwater|wet (?:patch|spot)|water vapor|droplets?|dew)\b/;
const flight=/\b(paper (?:airplane|plane|glider)|glider|ball|basketball|tennis ball|marble|rubber ball|stone|pebble)\b/;
const growth=/\b(seed|seedling|sprout|bean|sapling|plant|bulb)\b/;
const power=/\b(lamp|light bulb|lightbulb|bulb|speakers?|headphones?|radio)\b/;
const soft=/\b(clay|dough|putty)\b/;
const uncertain=/\b(not|never|no|unless|if|before|might|would|could|may|without|avoid\w*|cannot|skip\w*|pretend\w*)\b|n['’]t\b|\?/;
const metaphors=/\b(seed of|ball of light|break the ice|ice cream|steam engine|ball is in|ball rolling on|grow an idea|public speaker|light bulb moment|hot water with|plant a tree|plant a bug|speaker at|speaker of|speaker (?:gives|asks|explains|says|talks|addresses))\b/;
const changes={
  zip:[
    [/\b(free[sd]?|unstick\w*|loosen\w*|untrap\w*|clear\w*|remove\w*|pull\w* .*(?:aside|away|out|side))\b/,'clear','Clear'],
    [/\b(jam\w*|stuck|caught|trapped|snag\w*|wedged)\b/,'jammed','Stuck'],
    [/\b(unzip\w*|open\w*|down\w*|apart|separate\w*)\b/,'open','Open'],
    [/\b(close\w*|up\w*|together|shut|join\w*)\b/,'closed','Closed']
  ],
  water:[
    [/\b(dry|dried|dries|completely evaporated|evaporates completely|all gone|disappears?)\b/,'dry','Dry'],
    [/\b(freez\w*|refreez\w*|frozen|solidifies?|turns? (?:back )?(?:to|into) ice)\b/,'ice','Freeze'],
    [/\b(condens\w*|dew|droplets? (?:appear|form|collect|gather))\b/,'drops','Condense'],
    [/\b(evaporat\w*|shrink\w*|thinner|smaller|recede\w*|dries? up|water vapor rises)\b/,'thin','Evaporate'],
    [/\b(liquid|meltwater|melt\w* (?:away|completely)|fully melted|puddle forms|pool\w*|turn\w* (?:to|into) water)\b/,'wet','Liquid'],
    [/\b(melt\w*|soften\w*|thaw\w*)\b/,'slush','Melting'],
    [/\b(warm\w*|sun\w*|heat\w*)\b/,'warm','Warming'],
    [/\b(puddles?|wet|rain|water spreads)\b/,'wet','Water']
  ],
  seed:[
    [/\b(bloom\w*|blossom\w*|flowers?(?: \w+){0,2} opens?|petals?)\b/,'bloom','Bloom'],
    [/\b(leaves|leaf|leaflets?)\b/,'leaves','Leaves'],
    [/\b(shoots?|stems?|sprouts?|sprouting|seedling|above ground|breaks? through)\b/,'shoot','Shoot'],
    [/\b(roots?|rootlet\w*|germinat\w*|splits?|cracks? open)\b/,'root','Root'],
    [/\b(plants?|buries|buried|sows?|sowing|planted)\b.*\b(seed|bean)\b/,'seed','Plant']
  ],
  object:[
    [/\b(comes? to rest|to a stop|stops?|still|at rest|settles?)\b/,'rest','Rest'],
    [/\b(bounc\w*|rebounds?|springs? back)\b/,'bounce','Bounce'],
    [/\b(lands?|touch\w* down|hits?|strikes?|touches (?:the )?(?:floor|ground)|(?:falls?|drops?) to (?:the )?(?:floor|ground))\b/,'ground','Landing'],
    [/\b(drops?|dips?|falls?|falling|descend\w*|loses? height|downward\w*|down)\b/,'falling','Falling'],
    [/\b(rolls?|rolling|slides?)\b/,'rolling','Roll'],
    [/\b(throws?|toss\w*|launch\w*|fl(?:y|ies|ying)|glides?|gliding|sails?|soars?|arcs?)\b/,'flying','In flight'],
    [/\b(lifts?|raises?|rises?|higher|holds?|hangs?|above|upward\w*|top|peak|highest)\b/,'high','Up high']
  ],
  connection:[
    [/\b(unplug\w*|disconnect\w*|loose|unhook\w*|pull\w* .*out)\b/,'off','Disconnected'],
    [/\b(off|dark|goes silent|falls silent|cuts? out|(?:signal|music|sound|audio|current)(?: \w+){0,2} stops?)\b/,'muted','Silent'],
    [/\b(plug\w* .*in|connect\w*|reconnect\w*|reinsert\w*|back (?:in|into)|(?:turn|switch)\w* .*on|shines?|glows?|lights? up|plays?|playing|resumes?|restored|flows?|travels?)\b/,'on','Connected']
  ],
  form:[
    [/\b(bowls?|vase|hollow\w*|rim|cup|pot|walls? rise)\b/,'bowl','Shape'],
    [/\b(flat\w*|disk|disc|pancake|press\w* down|roll\w* out|spreads?)\b/,'flat','Flatten'],
    [/\b(balls?|round|lump|mound|spheres?)\b/,'round','Round']
  ]
};
const link={
  zip:/\b(it|zip\w*|slider|teeth|fabric|cloth|tab|track|seam|bag|coat|jacket|tent|pouch|pull\w*)\b/,
  water:/\b(it|ice|water|wet|sun\w*|edges?|surface|liquid|pavement|sidewalk|ground|air|vapor|frost|drops?|droplets?|evaporat\w*|melt\w*|dry|freeze\w*)\b/,
  seed:/\b(it|roots?|leaves|leaf|stem|seed\w*|shoot|flower|petals?|soil|bloom\w*|sprout\w*)\b/,
  object:/\b(it|this|ball|plane|nose|glider|marble|stone|pebble|ground|flight)\b/,
  connection:/\b(it|plug\w*|socket|cord|jack|power|cable|wire|sound|audio|light|music|signal|current)\b/,
  form:/\b(it|clay|putty|dough|potter|bowl|rim|shape|edges?|hands?|surface|lump)\b/
};
function recognize(t,context){
  if(/\b(zippers?|zip)\b/.test(t)&&!/\bzip (?:code|file|archive)\b/.test(t)&&
      /\b(slider|teeth|zipper|stuck|jammed|unzip\w*)\b/.test(context))return ['zip','zip','closed'];
  if(soft.test(t))return [/\bdough\b/.test(t)?'dough':'clay','form','round'];
  if(water.test(t)&&/\b(ice|melt\w*|puddles?|evaporat\w*|condens\w*|dry|freez\w*|dew)\b/.test(context))
    return ['water','water',/\bice\b/.test(t)&&!/\b(?:into|to) ice\b/.test(t)?'ice':/\b(vapor|dew|condens\w*)\b/.test(t)?'dry':'wet'];
  if(flight.test(t)&&/\b(bounc\w*|roll\w*|throws?|thrown|toss\w*|falls?|drop\w*|land\w*|flight|glid\w*|launch\w*|flies|fly|rebounds?|lift\w*)\b/.test(context))
    return [/\b(plane|airplane|glider)\b/.test(t)?'plane':'ball','object',/\b(drops?|falls?|hangs?|held|above)\b/.test(t)?'high':'ready'];
  if(power.test(t)&&/\b(plugs?|plugg\w*|unplug\w*|cord|cable|socket|connect\w*|disconnect\w*|jack)\b/.test(context))
    return [/\b(lamp|bulb|lightbulb)\b/.test(t)?'lamp':'speaker','connection',/\b(plug\w* .*in|connect\w*)\b/.test(t)?'off':'on'];
  if(growth.test(t)&&/\b(germinat\w*|sprout\w*|shoot|root\w*|blossom\w*|bloom\w*|stem)\b/.test(context))
    return ['seed','seed',/\b(seedling|sapling|sprout)\b/.test(t)?'shoot':'seed'];
}
const stages=['seed','root','shoot','leaves','bloom'];
const initialTitle={zip:'Zipper',water:'Water',ice:'Ice',ball:'Ball',plane:'Glider',seed:'Seed',lamp:'Lamp',speaker:'Audio',dough:'Dough',clay:'Clay'};
export function planProcesses(lines){
  const context=lines.join(' ').toLowerCase();
  let prior;
  const shots=lines.map(line=>{
    const t=line.toLowerCase();
    if(uncertain.test(t)||metaphors.test(t)){prior=null;return;}
    // A brief look at the driving mechanism does not replace the material.
    if(prior?.kind==='form'&&/\b(wheel|turntable|roller)\b/.test(t)&&!soft.test(t))return;
    const reshaping=prior?.kind==='form'&&/\b(it|this|back|again)\b.*\b(?:a |the )?ball\b/.test(t);
    const named=reshaping?null:recognize(t,context);
    const same=prior&&(!named||named[0]===prior.subject);
    if(!named&&(!prior||!link[prior.kind].test(t)||/\b(phone|book|laptop|keys?|coins?|clock|friend)\b/.test(t))){
      prior=null;return;
    }
    const [subject,kind,start]=named??[prior.subject,prior.kind];
    let from=same?prior.to:start;
    const event=changes[kind].find(([re])=>re.test(t));
    let to=event?.[1]??from;
    let title=event?.[2]??initialTitle[subject];
    if(kind==='zip'){
      if(!same&&(to==='jammed'||/\b(is|already|remains?|stays?)\b/.test(t)))from=to;
      if(from==='jammed'&&to!=='clear'){to=from;title='Stuck';}
      if(to==='clear'&&from!=='jammed'){to=from;title='Clear';}
    }
    if(kind==='connection'){
      if(to==='muted'&&subject==='lamp')title='Off';
      if(to==='muted'&&from==='off')to='off';
      if(to==='on'&&from==='muted')title=subject==='lamp'?'Light':'Sound';
      if(!same&&/\b(is|already|remains?|stays?|lies?)\b/.test(t))from=to;
    }
    if(kind==='water'){
      if(to==='warm'&&['ice','slush'].includes(from))to=from;
      if(to==='slush'&&from==='slush')to='wet';
      if(to==='wet'&&from==='thin'&&!/\b(rain|more|add\w*)\b/.test(t))to=from;
      if(to==='ice'&&!event)title='Ice';
    }
    if(kind==='object'&&to==='rest'&&!same)to=from;
    if(kind==='object'&&to==='rolling'&&from==='rest')to='rest';
    if(kind==='seed'&&same&&stages.indexOf(to)<stages.indexOf(from)){to=from;title='Growth';}
    if(!event&&!named&&!/\b(stays?|remains?|still|closer|edges?|surface|check\w*|watch\w*)\b/.test(t)){
      prior=null;return;
    }
    const surface=subject==='ball'?(/\b(stone|pebble)\b/.test(t)?'stone':/\bmarble\b/.test(t)?'marble':
      /\b(basketball|ball)\b/.test(t)?undefined:prior?.surface):undefined;
    prior={subject,kind,to,surface};
    return {subject,from,to,title,...(surface?{surface}:{}),unclear:!event&&!named,
      ...(kind==='water'&&/\b(sun\w*|sunlight)\b/.test(t)&&title==='Warming'?{sun:true}:{})};
  });
  // Choose an axis for a continuous flight, including its establishing
  // shot. The next unrelated shot must not inherit this constraint.
  for(let i=0;i<shots.length;){
    if(shots[i]?.subject!=='ball'){i++;continue;}
    const start=i;
    while(shots[i]?.subject==='ball')i++;
    const segment=lines.slice(start,i).join(' ').toLowerCase();
    if(/\b(straight (?:down|up)|vertical\w*|directly (?:down|up)|in place|drops?|falls?|bounc\w*)\b/.test(segment)&&
        !/\b(across|left|right|forward|sideways|roll\w*|throw\w*|toss\w*)\b/.test(segment)){
      for(const shot of shots.slice(start,i))shot.axis='vertical';
    }
  }
  return shots;
}
