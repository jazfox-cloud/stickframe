// Local director. Keep the original words as the only source of narration.
// First resolve the setting and cast; then stage the action with the previous
// shot's object state. A missing visual is a review item, never a random icon.
import {planProcesses} from './process.mjs';
import {check,tableTarget} from './director.mjs';

const rooms=[
  [/\b(stage|concert|theater|theatre|auditorium)\b/,'stage'],
  [/\b(office|inbox|emails?|colleagues?|coworkers?)\b/,'office'],
  [/\b(gym|workout|training|exercise|weights?)\b/,'gym'],
  [/\b(classroom|teacher|students?|lesson)\b/,'classroom'],
  [/\b(kitchen|breakfast|cooking|bake|dinner)\b/,'kitchen'],
  [/\b(garden|park|outdoors|forest|starting line|running track|race track|at the track)\b/,'park'],
  [/\b(street|sidewalk|traffic)\b/,'street'],
  [/\b(room|bedroom|home|desk|shelf|couch|window)\b/,'room']
];
const pair=/\b(meet(?:s|ing)? (?:someone|somebody|a stranger)|another (?:passenger|visitor|customer|traveler|person|rider)|two (?:passengers|visitors|customers|riders|classmates|partners|people|friends|students|colleagues|coworkers|neighbors|children|strangers|teammates|travelers|readers)|each other|one another|shake hands|handshake|teammate|colleague|friend|coworker|partner|neighbor|classmate)\b/;
const book=/\b(books?|textbooks?|novels?|pages?|chapters?|notebooks?|journals?|diaries|diary|manual|magazine|paragraph|library|bookmark|reread|reading)\b/;
const device=/\b(phone|smartphone|cellphone|mobile|notifications?|messages?|texts?|texting|scroll(?:s|ing)?|alerts?)\b/;
const money=/\b(money|coins?|budget|prices?|spend(?:s|ing)?|bills?|costs?|savings|cash|payments?|pay|paid|expensive|purchase[sd]?|purchasing|buy(?:s|ing)?|wallet|total|expenses?)\b/;
const computer=/\b(laptop|computer|emails?|inbox|typing|type|keyboard|work|working|tasks?|files?|draft|browser|tabs?)\b/;
const itemRules=[
  [/\b(box(?:es)?|parcel|package|carton|packing|pack)\b/,'box','Packing'],
  [/\b(keys?|unlock(?:s|ing)?)\b/,'key','Key'],
  [/\b(alarms?|timer|clock|minutes?|hours?|time|deadline|later|wait)\b/,'clock','Time'],
  [/\b(dumbbells?|weights?|workout|exercise|lifting|training)\b/,'dumbbell','Training'],
  [/\b(umbrella|rain(?:y|ing)?|downpour)\b/,'umbrella','Rain'],
  [/\b(batter(?:y|ies)|charg(?:e|ing|er))\b/,'battery','Power'],
  [/\b(coffee|mug|cup|tea|cocoa)\b/,'coffee','Break'],
  [/\b(plant|plants|houseplant|seedling|flower|pot|leaves|leaf|roots?|sprout|soil|seed)\b/,'plant','Growth'],
  [/\b(schedule|calendar|appoint(?:ment|ments)|plan(?:ning)?|dates?|tomorrow|week)\b/,'calendar','Planning'],
  [/\b(idea|solution|inspiration)\b/,'lightbulb','Idea'],
  [/\b(brain|attention|memory|remember|focus)\b/,'brain','Attention'],
  [/\b(love|kindness|heart|gratitude)\b/,'heart','Care']
];
const titles=Object.fromEntries(itemRules.map(([,id,name])=>[id,name]));
const gestureRules=[
  [/\b(shake hands|handshake)\b/,'handshake'],
  [/\b(hello|goodbye|hi|greet\w*|wave[sd]?|waving|welcomes?)\b/,'wave'],
  [/\b(applaud\w*|applause|claps?|clapping)\b/,'clap'],
  [/\b(congratulat\w*|celebrat\w*|cheer\w*|success)\b/,'celebrate'],
  [/\b(dance[sd]?|dancing)\b/,'dance'],
  [/\b(bow[sd]?|thank\w*)\b/,'bow'],
  [/\b(points?|pointing|gestures?|shows?|showing)\b/,'point'],
  [/\b(write[sd]?|writing|notes? down|record(?:s|ing)?)\b/,'write'],
  [/\b(ask\w*|say[si]?|talk\w*|speak\w*|explain\w*|tells?|repl(?:y|ies)|answer[sd]?|suggest\w*)\b/,'explain'],
  [/\b(jogs?|jogging|run(?:s|ning)?)\b/,'run'],
  [/\b(arrive[sd]?|approach\w*|walk\w*|cross(?:es)?|stepp?\w*|enter[sd]?|meet[si]?|passes|strides?)\b/,'walk'],
  [/\b(recall\w*|listen\w*|think\w*|wonder\w*|guess\w*|ponder\w*|consider\w*|remember\w*)\b/,'think'],
  [/\b(rests?|resting|pause[sd]?|stops?|waits?|quiet|silent|stand(?:s|ing)?|still)\b/,'idle']
];
const partner=/^(?:(?:then|now|next|finally)[, ]+)?(?:(?:my|your|a|an|the) )?(?:another (?:passenger|visitor|customer|traveler|person|rider)|other|partner|friend|colleague|neighbor|teammate|classmate|coworker|he|she)\b/;
const portable=['box','coffee','key','battery','dumbbell','umbrella','plant'];
const motion=/\b(lift\w*|carry|carrying|carries|take[sn]?|pick\w* up|holds?|holding|grab\w*|bring\w*|rais\w*)\b/;
const put=/\b(put\w*|slip\w*|tuck\w*|leave[sd]?|left|set[st]?|place[sd]?|placing|lay[sd]?|drop\w*)\b.{0,38}\b(down|on|away|aside|outside|back|behind|into|in|by|beside)\b/;
const stop=/\b(ignore\w*|avoid\w*|never|do(?:es)? not|did not|will not|cannot|doesn['’]t|didn['’]t|won['’]t|can['’]t|don['’]t|without|resist\w*|instead of|no more|skip\w*|refrain)\b/;
const anaphor=/\b(it|its|them|this|that|again|another|same|back)\b/;

function actor(id,x,facing,action,expression){
  return {id,x,facing,actions:[{at:0,action}],expressions:[{at:0,expression}]};
}
function then(ch,action,at=.55){ch.actions.push({action,at});}
function move(ch,to,duration=.61){
  ch.xTo=to;ch.xMoveAt=.04;ch.xMoveDur=duration;
}
function feel(ch,expression,at=.59){ch.expressions.push({at,expression});}
function stage(s,id,x,y,scale,extra={}){
  const item={id,x,y,scale,...extra};
  s.props.push(item);
  return item;
}
function hold(ch,id,grip,scale,extra={}){
  const item={id,grip,scale,at:0,...extra};
  (ch.holds??=[]).push(item);
  return item;
}
function sound(s,type,at){(s.sfx??=[]).push({type,at});}
function label(s,title){
  s.text={position:'top',appearAt:.06,content:title,size:92,backdrop:true};
}
function review(s,msg){s._review=msg;}
function seated(s,ch,action){
  ch.actions=[{action,at:0}];
  ch.x=320;
  ch.gaze=[{at:0,x:.34,y:.82}];
  stage(s,'chair',285,1363,1.5);
  s.camera={from:{x:495,y:1160,zoom:1.26},to:{x:485,y:1175,zoom:1.36}};
}
function tabletop(s,id,state){
  const table=stage(s,'side-table',655,1399,1.3);
  const {x,y,scale}=tableTarget(table,id,id==='phone' ? .8:.86);
  return stage(s,id,x,y,scale,state?{state}:{});
}
function illuminate(s,p){
  Object.assign(p,{state:'off',stateTo:'lit',stateAt:.38});
  sound(s,'ding',.38);
}

// A tracked item must start each cut in its last visible state.
function track(mem,p,name,next,at=.25){
  mem.items[name]??={prop:p.id,scale:p.scale,flip:false};
  p.item=name;
  p.state=mem.states[name]??p.state??next;
  if(next!==p.state)Object.assign(p,{stateTo:next,stateAt:at,stateDur:.21});
  mem.states[name]=next;
  return p;
}
function pages(s,ch,t,mem){
  const shut=/\b(closes?|closed|closing|shut\w*|cover\w*|put away)\b/.test(t);
  const open=/\b(open\w*|reopen\w*|flip\w*|turn\w*|reread|read|reading|check|scan\w*)\b/.test(t);
  const negated=stop.test(t.split(/\b(?:close|shut|read|open|check|turn)\w*\b/)[0]);
  const closed=shut?!negated:open?negated:mem.closed;
  const wasClosed=mem.closed;
  mem.closed=closed;
  mem.book=true;
  if(closed){
    const recall=/\b(recall\w*|remember\w*|memory|think\w*)\b/.test(t);
    if(mem.duo){
      ch.actions=[{at:0,action:recall?'think':'idle'}];
      stage(s,'book',580,1170,1.1);
      stage(s,'side-table',580,1399,1.3);
      return;
    }
    const table=stage(s,'side-table',565,1399,1.3);
    const point={x:table.x,y:1210};
    if(!wasClosed&&shut&&!negated){
      seated(s,ch,'sit-read');
      const h=hold(ch,'open-book','both',1.05,{state:'reading',until:.82,releaseDur:.23,
        release:{...point,state:'closed',surface:'side-table'}});
      track(mem,h,'volume','closed',.31);
      ch.reach=[{limb:'handR',x:point.x,y:point.y,at:.53,until:.9}];
      sound(s,'click',.52);
    }else{
      const remembering=recall||mem.states.volume==='recall'&&!shut;
      seated(s,ch,'sit-alert');
      ch.gaze=[{at:0,x:.65,y:.7},{at:.27,x:.45,y:remembering?-.8:.2}];
      if(remembering)feel(ch,'thinking',.25);
      track(mem,stage(s,'open-book',point.x,point.y,1.05,{state:'closed'}),'volume',remembering?'recall':'closed');
    }
    label(s,recall&&wasClosed?'Recall':'Book closed');
    return;
  }
  const scan=/\b(lost|lose|scan\w*|rebuild|find|review|reread|again|search\w*|check|missing)\b/.test(t);
  const finish=/\b(finish\w*|complete\w*|last|end)\b/.test(t);
  seated(s,ch,scan?'scan':'sit-read');
  const h=hold(ch,'open-book','both',1.05,{state:wasClosed?'closed':scan?'lost':'page-turn'});
  if(mem.duo)Object.assign(h,{stateTo:finish?'done':'reading',stateAt:.67});
  else track(mem,h,'volume',finish?'done':'reading',wasClosed ? .18 : .62);
  if(scan)ch.gaze=[{at:0,x:-.6,y:.86},{at:.32,x:.72,y:.84},{at:.58,x:-.48,y:.86}];
  if(scan||finish)feel(ch,'happy',.76);

  if(!device.test(t))label(s,wasClosed?'Reopen':scan?'Find the line':'Reading');
}
function release(s,ch,id,t,mem){
  const phone=id==='phone',powerOff=/\b(off|dark)\b/.test(t);
  ch.actions=[{action:phone?'phone':'carry',at:0}];
  const single=phone||['coffee','key','umbrella'].includes(id);
  const h=hold(ch,id,single?'handR':'both',phone ? .78 : .85,{until:.62});
  if(phone){
    mem.phoneHeld=false;
    h.state=mem.phone==='away'?'off':mem.phone||'lit';
    if(powerOff&&h.state!=='off')Object.assign(h,{stateAt:.39,stateTo:'off'});
    mem.phone=/\b(away|outside)\b/.test(t)?'away':h.stateTo||h.state;
  }
  if(/\b(?:in|into|inside)\b.{0,16}\b(pocket|purse|bag|backpack|drawer|suitcase)\b/.test(t)){
    // Unsupported storage target. Show the lowering motion and flag the
    // missing destination instead of inventing a landing surface.
    ch.reach=[{limb:'handR',x:ch.x+55,y:1260,at:.16,until:.68}];
    then(ch,'idle',.65);
    review(s,'The prop is lowered. The container is not visible.');
    return;
  }
  const outside=/\boutside\b/.test(t)&&!mem.duo;
  if(outside){
    // Pull back before the object crosses the doorway. Leave a clear beat
    // beyond the frame of the door, with no overlapping table.
    // Use an uncluttered insert. A room's decorative plant occupies
    // the same area as the prop and is not part of the layout geometry.
    s.background='plain';
    if(mem.book&&id!=='book'){
      stage(s,'chair',212,1363,1.5);
      if(!mem.closed)stage(s,'open-book',259,1346,.8,{state:'reading'});
    }
    stage(s,'door',722,1290,2.35,{state:'closed',stateTo:'open',stateAt:.12,stateDur:.2});
    s.camera={from:{x:493,y:1100,zoom:1.12},to:{x:560,y:1090,zoom:.91}};
    ch.actions=[{action:'walk',at:0}];move(ch,566,.48);
    h.release={x:965,y:phone?1437:1447,scale:.88,surface:'outside-door'};
    h.until=.72;
    label(s,'Outside');
  }else{
    const table=stage(s,'side-table',mem.duo?593:655,1399,1.3);
    h.release=tableTarget(table,id,phone ? .8 : .86);
    label(s,'Put it down');
    if(/\boutside\b/.test(t))review(s,'Two people shown. Check the destination by the door.');
  }
  if(phone)h.release.state=h.stateTo??h.state;
  h.releaseDur=.20;
  ch.reach=[{limb:'handR',x:h.release.x-25,y:h.release.y-24,at:h.until-.29,until:h.until+.08}];
  then(ch,'idle',h.until+.04);feel(ch,'happy',.82);sound(s,'click',h.until);
}
function screen(s,ch,t,mem){
  const avoid=stop.test(t)||/\b(only after|before (checking|reading|opening)|stays?|remains?|on the (table|shelf|desk))\b/.test(t);
  const off=/\b(silen\w*|mut\w*|off|dark|quiet)\b/.test(t);
  const buzz=/\b(buzz\w*|ring\w*|light\w* up|flash\w*|vibrat\w*|ping\w*|arrives?|interrupt\w*|notification\w*)\b/.test(t);
  // The task can stay in view during an interruption. A reminder mentioned
  // in a prohibition is not a new alert, even if the word is "notification".
  const desk=(computer.test(t)||mem.task==='laptop')&&!book.test(t);
  if(desk&&(avoid||buzz)&&!put.test(t)&&!off){
    const p=stage(s,'phone',790,1210,.72,{state:mem.phone==='away'?'off':mem.phone||'off'});
    stage(s,'side-table',790,1399,1.3);
    object(s,ch,t,'laptop','type',mem);
    if(buzz&&!avoid){
      illuminate(s,p);
      then(ch,'idle',.44);feel(ch,'surprised',.47);
      ch.gaze=[{at:.44,x:1,y:.2}];
    }
    mem.phone=p.stateTo||p.state;
    mem.phoneHeld=false;
    return;
  }
  if(put.test(t)&&!stop.test(t))return release(s,ch,'phone',t,mem);
  // A power change is independent of ownership. Keep the phone in
  // the same hand until a placement verb or location supplies a target.
  if(off&&mem.phoneHeld&&(!avoid||stop.test(t))){
    const change=!stop.test(t);
    seated(s,ch,'sit-phone');
    const state=mem.phone||'lit';
    const h=hold(ch,'phone','handR',.77,{state});
    if(change&&state!=='off'){
      Object.assign(h,{stateTo:'off',stateAt:.44});
      sound(s,'click',.44);
    }
    ch.reach=[{limb:'handR',x:630,y:1215,at:0,until:1}];
    if(change)mem.phone='off';
    label(s,mem.phone==='off'?'Screen off':'Phone');
    return;
  }
  if(avoid||buzz||off||/\b(rests?|sits?|lies?) on\b/.test(t)){
    mem.phoneHeld=false;
    const reading=book.test(t)||mem.book&&!mem.closed&&/\b(read\w*|page|message)\b/.test(t);
    if(reading){
      seated(s,ch,'sit-read');
      const volume=hold(ch,'open-book','both',1.05,{state:'reading'});
      if(!mem.duo)track(mem,volume,'volume','reading');
      mem.book=true;mem.closed=false;
    }
    const p=tabletop(s,'phone',mem.phone==='away'?'off':mem.phone||'off');
    if(off&&!avoid){
      Object.assign(p,{state:'lit',stateTo:'off',stateAt:.44});sound(s,'click',.44);
    }else if(buzz&&!off&&!avoid){
      illuminate(s,p);
      if(!avoid){
        then(ch,reading?'sit-alert':'surprised',.45);feel(ch,'surprised',.47);
        ch.gaze=[...(ch.gaze||[]),{at:.44,x:1,y:.26}];
      }
    }
    mem.phone=p.stateTo||p.state;
    if(/\b(before|only after)\b/.test(t))review(s,'Review the first action before the phone appears.');
    if(!reading)label(s,mem.phone==='off'?'Screen off':'Alert');
    return;
  }
  seated(s,ch,'sit-phone');
  const message=/\b(messages?|text\w*|chat|send\w*|reply|read\w*)\b/.test(t);
  const display=motion.test(t)&&mem.phoneHeld?mem.phone:'lit';
  hold(ch,'phone','handR',.77,{state:display,...(message?{stateTo:'message',stateAt:.26}:{})});
  ch.reach=[{limb:'handR',x:630,y:1215,at:0,until:1}];
  if(mem.book&&!mem.closed)stage(s,'open-book',432,1372,.96,{state:'reading'});
  mem.phoneHeld=true;
  mem.phone=message?'message':display;
  if(/\b(lose|lost|breaks|distract\w*)\b/.test(t))feel(ch,'worried');
  if(/\b(scan\w*|ticket|barcode)\b/.test(t))review(s,'Check the phone contents and any scanning action.');
  label(s,message?'Message':'Phone');
}

function conversation(s,ch,t,mem,gesture,{keepHands=false}={}){
  const guest=actor('guest',mem.right,-1,'idle',/\b(quiet|sad|worried|wrong)\b/.test(t)?'worried':'neutral');
  ch.x=mem.left;
  s.characters.push(guest);
  s.camera={from:{x:540,y:1040,zoom:1.03},to:{x:540,y:1070,zoom:1.06}};
  if(mem.door)stage(s,'door',540,1260,2.68);
  if(/\b(listen\w*|hear\w*)\b/.test(t)){
    // Cut closer to the person listening. The door is out of this shot.
    s.props=s.props.filter(p=>p.id!=='door');
    ch.x=335;guest.x=745;
    s.camera={from:{x:540,y:1050,zoom:1.22},to:{x:540,y:1060,zoom:1.32}};
  }
  const both=/\b(both|they|each other|together|two)\b/.test(t);
  const other=partner.test(t);
  const speaking=other?guest:ch,listener=other?ch:guest;
  if(stop.test(t.split(/\b(?:wave|shake|dance|walk|run|listen)\w*\b/)[0])){
    review(s,'Check the action the pair should avoid.');
    return;
  }
  if(!keepHands&&/\b(switch\w*|swap\w*|exchange\w*|revers\w*) (?:their |our )?roles\b/.test(t)&&
     !/\b(if|might|could|not|before)\b|\?/.test(t)){
    const [first,next]=mem.speaker==='guest'?[guest,ch]:[ch,guest];
    first.actions=[{at:0,action:'explain'},{at:.5,action:'listen'}];
    next.actions=[{at:0,action:'listen'},{at:.5,action:'explain'}];
    mem.speaker=next.id;
    label(s,'Switch roles');
    return;
  }
  if(/\b(step\w* aside|yield\w*|make[sd]? way)\b/.test(t)){
    for(const c of both?[ch,guest]:[speaking]){
      c.actions=[{at:0,action:'yield'}];
      const left=c===ch;
      move(c,left?185:895,.42);
      mem[left?'left':'right']=c.xTo;
    }
    return;
  }
  if(gesture==='handshake'){
    ch.x=mem.left=350;guest.x=mem.right=730;
    for(const c of [ch,guest]){
      c.actions=[{at:0,action:'handshake'}];
      feel(c,'happy',.36);
    }
    return;
  }
  if(gesture==='walk'||gesture==='run'){
    const aside=/\baside|back away|move back\b/.test(t);
    const through=mem.door&&/\b(through|past|enter\w*)\b/.test(t);
    // In a travelling two-shot preserve the separation, not the facing
    // directions of a conversation. Do not redirect an explicit approach.
    if(!keepHands&&!mem.door&&!aside&&both&&/\b(together|side by side|alongside|in tandem)\b/.test(t)&&
        !/\b(towards?|meet\w*|each other|approach\w*|apart)\b/.test(t)){
      const sign=/\bleft(?:ward)?\b/.test(t)?-1:1;
      for(const c of [ch,guest]){
        c.facing=sign;
        c.x=(c===ch?325:755)-sign*112;
        c.actions=[{at:0,action:gesture}];
        move(c,c.x+224*sign,.73);then(c,'idle',.79);
        mem[c===ch?'left':'right']=c.xTo;
      }
      return;
    }
    for(const c of both?[ch,guest]:[speaking]){
      const left=c===ch;
      const dest=through?both?(left?375:705):(left?490:590):aside?(left?215:865):(left?310:770);
      if(left&&mem.right-dest<300||!left&&dest-mem.left<300)continue;
      if(Math.abs(dest-c.x)<25)continue;
      c.facing=dest>c.x?1:-1;
      c.actions=[{at:0,action:gesture}];
      move(c,dest);then(c,'idle',.66);
      if(left)mem.left=dest;else mem.right=dest;
    }
    if(through)review(s,'Check whether the person visibly passes the doorway.');
    return;
  }
  if(gesture==='dance'||both&&['wave','celebrate','clap','bow'].includes(gesture)){
    for(const c of [ch,guest])c.actions=[{at:0,action:gesture}];
    return;
  }
  const listening=/\b(listen\w*|hear\w*)\b/.test(t);
  const action=listening?'listen':gesture||'idle';
  speaking.actions=[{at:0,action}];
  listener.actions=[{at:0,action:listening?'explain':action==='explain'?'listen':'idle'}];
  if(listening||action==='explain'){
    const recipient=listening?speaking:listener;
    mem.speaker=(listening?listener:speaking).id;
    feel(recipient,'happy',.62);
    if(listening&&/\b(ask\w*|answer\w*|repl\w*|respond\w*)\b/.test(t)){
      mem.speaker=speaking.id;
      then(listener,'idle',.48);then(speaking,'explain',.52);
    }else then(recipient,'bow',.72);
  }else if(action==='wave')then(listener,'wave',.45);
  else if(!gesture&&!device.test(t))review(s,'Check the interaction between the two people.');
  if(!keepHands&&device.test(t)&&!stop.test(t)){
    speaking.actions=[{at:0,action:'phone'}];
    hold(speaking,'phone','handR',.75,{state:'lit',stateTo:'message',stateAt:.34});
    sound(s,'ding',.34);feel(listener,'happy',.62);
  }
  if(/\b(smile\w*|happy|thank\w*|kind\w*|laugh\w*)\b/.test(t)){
    feel(ch,'happy',.68);feel(guest,'happy',.76);
  }
}
function object(s,ch,t,id,gesture,mem){
  const prior=mem.cargo?.id===id?mem.cargo:null;
  const continued=prior&&(!stop.test(t)&&/\b(it|them|keep|remain\w*|still|pause\w*|wait\w*|stop\w*|hold\w*)\b/.test(t));
  if(continued&&prior.placed&&!motion.test(t)&&!put.test(t)){
    ch.actions=[{at:0,action:'idle'}];
    return prior;
  }
  if(put.test(t)&&portable.includes(id)&&!stop.test(t))return release(s,ch,id,t,mem);
  if(id==='coins'){
    const writing=gesture==='write'||/\b(record|track|log|notebook)\b/.test(t);
    const pile=/\b(add\w* up|more|every|repeat\w*|sav\w*|accumulat\w*|grows?|again|total)\b/.test(t);
    if(writing){
      hold(ch,'open-book','both',.9,{state:'reading'});
      ch.actions=[{action:'write',at:0}];
    }else if(pile){
      stage(s,'coins',535,1210,.86);
      stage(s,'coins',715,890,.86,{appearAt:.27,yTo:1210,moveAt:.27,moveDur:.28});
    }
    stage(s,'coins',pile&&!writing?873:735,writing?1040:pile?1210:1010,pile ? .85 : 1.35,
      pile&&!writing?{appearAt:.65}:{});
    label(s,writing?'Record':pile?'Total':'Cost');
  }else if(id==='laptop'){
    const closing=/\b(shut\w*|clos\w*|log out|disconnect\w*)\b/.test(t)&&!stop.test(t);
    const laptop=stage(s,'laptop',512,1200,1.25,{state:'working'});
    stage(s,'side-table',512,1399,1.3);
    const closed=mem.states.computer==='closed';
    const reopen=/\b(reopen\w*|open\w*|typing|type\w*|resume\w*)\b/.test(t)&&!stop.test(t);
    const next=closing||closed&&!reopen?'closed':'working';
    if(!mem.duo)track(mem,laptop,'computer',next,closing ? .36 : .12);
    else laptop.state=next;
    ch.actions=[{action:closed?'idle':'type',at:0}];
    if(closed&&next==='working')then(ch,'type',.36);
    if(next==='closed'){
      if(!closed)then(ch,'idle',.34);
      label(s,'Laptop closed');
      return;
    }
    label(s,/\b(email\w*|inbox)\b/.test(t)?'Inbox':'Work');
  }else if(!stop.test(t)&&(id==='dumbbell'||portable.includes(id)&&(motion.test(t)||continued&&!prior.placed))){
    const single=['key','coffee','umbrella'].includes(id);
    ch.actions=[{at:0,action:id==='dumbbell'?'lift':single?'phone':'carry'}];
    if(/\b(across|walk\w*|carry\w*|carries|bring\w* (?:it|them) to)\b/.test(t)&&!/\b(?:stop|pause)\w*\b/.test(t))move(ch,435,.8);
    hold(ch,id,single?'handR':'both',id==='dumbbell'?1.24:.85);
    if(id==='box'&&/\b(offer\w*|give\w*|pass\w*)\b/.test(t))review(s,'Check who receives the box.');
  }else{
    const direction=/\b(left|right|toward\w*)\b/.test(t);
    stage(s,id,696,1050,1.42,{appearAt:.1,...(direction?{xTo:/\bleft\b/.test(t)?520:825,moveDur:.56,moveAt:.18}:{})});
    if(id==='clock'&&/\b(ring\w*|alarm\w*)\b/.test(t)){sound(s,'ding',.23);then(ch,'surprised',.31);}
    if(id==='plant'&&/\b(turn\w*|rotate\w*|lean\w*|grow\w*|bare|direction)\b/.test(t))
      review(s,'Plant shown. Check orientation or growth.');
    if(id==='box'&&/\b(pack\w*|inside|into)\b/.test(t))review(s,'Check whether the contents are visible.');
    if(titles[id])label(s,titles[id]);
  }
}

// Use only explicitly stated directions and endpoints. Never attach
// numeric values to a qualitative change or reverse a negated claim.
const changes=[
  [/\b(longer|lengthens?|stretches? out|extends?)\b/,'extend','Longer'],
  [/\b(shorter|shortens?|contracts?)\b/,'shrink','Shorter'],
  [/\b(closer together|come[s]? together|moves? closer|converge[sd]?)\b/,'closer','Closer'],
  [/\b(farther apart|further apart|spread[s]? (?:out|apart)|move[s]? apart|separate[sd]?)\b/,'apart','Apart'],
  [/\b(rises?|rising|climbs?|moves? up|floats? up|higher)\b/,'rise','Rising'],
  [/\b(falls?|falling|sinks?|moves? down|drops? lower|lower)\b/,'fall','Falling']
];
function illustrate(s,ch,t,mem){
  if(stop.test(t)||/\b(not|no|less|unlike|if|before|might|could|may|cannot|can't|isn't|doesn't|won't|than)\b|\?/.test(t))return false;
  const route=t.replace(/ (?:again|once more|now|slowly|quickly)(?=[.!]?$)/,'');
  const flow=route.match(/\b(?:flow|travel|move|pass|transfer|spread|go|run|carry|send|push|pour)(?:s|es)?\b[^.,]*?\bfrom (?:the |a |an )?([a-z]+(?: [a-z]+)?) (?:to|into) (?:the |a |an )?([a-z]+(?: [a-z]+)?)[.!]?$/);
  const draw=t.match(/^(?:the |a |an )?([a-z]+) (?:takes?|absorbs?|draws?|pulls?|receives?) (?:the )?([a-z]+) from (?:your |the |a |an )?([a-z]+)[.!]?$/);
  const send=t.match(/^(?:the |a |an )?([a-z]+) (?:sends?|gives?|passes?|transfers?|supplies?) (?:the )?([a-z]+) to (?:your |the |a |an )?([a-z]+)[.!]?$/);
  const transfer=draw||send;
  const motionText=t.replace(/\b(?:(?:a|the|my|your|our|this|that) |(?:kitchen|bathroom|utility) )(?:\w+ )?sink\b/g,'');
  const matches=changes.filter(([re])=>re.test(motionText));
  const liquid=/\b(water|liquid|tide|fluid) (level|surface)\b/.test(t);
  const follows=t.match(/\bfollows? (?:the )?(water|liquid|surface|tide|fluid) (up|down)\b/);
  if(!matches.length&&liquid&&/\bdrop(?:s|ped|ping)?\b/.test(t))matches.push([null,'fall','Falling']);
  if(!matches.length&&follows)matches.push([null,follows[2]==='up'?'rise':'fall','Together']);
  const floating=/\bfloats? (?:in|on) (?:the |a |an )?(?:water|surface|liquid|glass|tank|bowl|pool|river|lake|sea)\b/.test(t);
  const graphic={x:540,y:532,scale:1.22,qualitative:true};
  // Retain a single shape through compression and recovery. Require
  // explicit material/action context, not just an adjective like "soft".
  const foam=/\b(foam|sponge|cushion|pillow)\b/.test(t);
  const atRest=foam&&/\b(rests?|sits?|lies?|on the|beside|at rest)\b/.test(t);
  const squeeze=/\b(squeez\w*|compress\w*|squish\w*|press\w* .*(?:between|together|inward))\b/.test(t)&&
    (/\b(foam|rubber|sponge|ball|balloon|dough|clay|cushion|pillow)\b/.test(t)||mem.shape&&anaphor.test(t));
  const recovery=mem.shape&&/\b(release\w*|relax\w*|let go|springs? back|bounces? back|returns? to)\b/.test(t);
  const continuing=mem.shape&&matches.length===1&&['closer','extend','apart'].includes(matches[0][1])&&
    /\b(it|sides|ends|edges|shape|rubber|sponge|ball|balloon|dough|clay|cushion|pillow)\b/.test(t);
  const ends=flow?.slice(1)||(draw?[draw[3],draw[1]]:send?[send[1],send[3]]:null);
  if(floating&&!matches.length){
    s.diagram={...graphic,type:'change',change:'float-up',levelPose:'low'};
    label(s,'Floating');
  }else if(squeeze||recovery||continuing||atRest){
    const relaxing=recovery||continuing&&matches[0][1]==='apart';
    const change=atRest&&!squeeze&&!continuing?'rest':relaxing?(mem.shape==='rest'?'rest':'release'):mem.shape==='compressed'?'compressed':'compress';
    s.diagram={...graphic,type:'change',change};
    if(foam||mem.material==='foam'&&mem.shape&&(!squeeze||anaphor.test(t)))s.diagram.material='foam';
    label(s,squeeze?'Squeeze':recovery?'Release':continuing?matches[0][2]:'At rest');
  }else if(ends&&ends[0]!==ends[1]&&ends.every(x=>x.length<=14&&!/^(?:it|they|he|she|you|i|we|them|him|her)$/.test(x))){
    if(transfer)label(s,transfer[2][0].toUpperCase()+transfer[2].slice(1));
    s.diagram={...graphic,type:'arrow-flow',items:ends.map(x=>({label:x[0].toUpperCase()+x.slice(1)}))};
  }else if(matches.length===1&&!/\b(no longer|longer (?:time|to)|takes? longer|falls? asleep|fall in love|lower case|separate (?:the|a|your))\b/.test(t)){
    const [,change,title]=matches[0];
    const vertical=change==='rise'||change==='fall';
    const coupled=vertical&&(follows||/\bwith (?:the )?(?:water|liquid|surface|tide)\b/.test(t));
    const surface=vertical&&liquid;
    const movement=coupled||surface&&mem.level?(change==='rise'?'float-up':'float-down'):
      surface?(change==='rise'?'fill':'drain'):change;
    s.diagram={...graphic,type:'change',change:movement};
    // A second sentence about the same motion holds the end position.
    if(mem.level===movement)s.diagram.levelPose=change==='rise'?'high':'low';
    label(s,coupled?'Together':surface?'Level':title);
  }else return false;
  // A plain insert keeps the diagram legible even over busy backgrounds.
  s.background='plain';
  ch.x=440;
  ch.actions=[{at:0,action:'point'},{at:.65,action:'explain'}];
  ch.gaze=[{at:0,x:.36,y:-.8}];
  s.camera={from:{x:540,y:904,zoom:1},to:{x:540,y:900,zoom:1.035}};
  review(s,'Schematic only. Check that the direction matches the narration.');
  return true;
}

const passVerb=/\b(give[sn]?|gave|pass(?:es|ed)?|return(?:s|ed)?)\b|\bhand(?:s|ed)?\s+(?:it|them|me|us|you|her|him|a|an|the|my|your|his|our|their|over|back|keys?|coins?)\b/;
const reaction=/\b(paus\w*|wait\w*|think\w*|remember\w*|recall\w*|nod\w*|smil\w*|listen\w*|thank\w*|repl\w*|answer\w*|explain\w*|say\w*|talk\w*|meet\w*|greet\w*|wave\w*|look\w*|stand\w*|watch\w*)\b/;
const explicitProp=t=>device.test(t)||money.test(t)||book.test(t)||computer.test(t)||
  itemRules.some(([re,id])=>portable.includes(id)&&re.test(t));

const smallItem=t=>/\bkeys?\b/.test(t)?'key':/\bcoins?\b/.test(t)?'coins':
  /\b(phone|smartphone|mobile)\b/.test(t)?'phone':null;
function destination(t){
  if(stop.test(t)||!(/\b(put\w*|slip\w*|drop\w*|place[sd]?|tuck\w*|pack\w*|store[sd]?)\b/.test(t)))return;
  const kind=t.match(/\b(?:in|into|inside)\b.{0,22}?\b(tote(?: bag)?|bag|box|crate|carton)\b/);
  if(kind)return /bag|tote/.test(kind[1])?'tote-bag':'box';
}
function resolve(t,mem){
  if(mem.closed&&!mem.duo&&mem.item==='book'&&!smallItem(t)&&!device.test(t)&&!computer.test(t)&&
    (/\b(open|check|read|review|shut|close)\w*\b/.test(t)&&anaphor.test(t)||reaction.test(t)&&!explicitProp(t)))return 'book';
  if(mem.closed&&/\b(recall\w*|remember\w*|reopen\w*)\b/.test(t)&&!device.test(t)&&!computer.test(t))return 'book';
  if(mem.states.computer==='closed'&&/\b(lid|it|reopen\w*)\b/.test(t)&&!device.test(t)&&!book.test(t))return 'laptop';

  if(mem.item&&/\b(it|them)\b/.test(t)&&!device.test(t)&&!book.test(t)&&(put.test(t)||/\b(keep|turn|switch) (it|them) (off|on)\b/.test(t)))return mem.item;
  if(mem.item==='phone'&&/\b(screen|display)\b/.test(t)&&!computer.test(t))return 'phone';
  if(mem.item==='phone'&&/\b(it|that)\b/.test(t)&&stop.test(t)&&/\b(reading|typing|working)\b/.test(t))return 'phone';
  if(mem.cargo&&(/\b(it|them)\b/.test(t)||/^(?:you )?(?:pause|stop|wait)\b/.test(t))&&
     !device.test(t)&&!book.test(t)&&!computer.test(t)&&!money.test(t)&&!itemRules.some(([re,id])=>portable.includes(id)&&re.test(t)))return mem.cargo.id;
  if(/\b(emails?|inbox)\b/.test(t)&&!/\b(phone|notifications?)\b/.test(t)&&!/\b(schedule|time)\b/.test(t))return 'laptop';
  if(device.test(t))return 'phone';
  if(/\b(read|readers?|page|pages?|novels?|book|textbook|chapter|chapters?)\b/.test(t))return 'book';
  if(money.test(t)&&!/\bpay attention\b/.test(t))return 'coins';
  if(book.test(t))return 'book';
  // Leaves can be a verb. A loose falling leaf is not a potted plant.
  if(/\b(leaves|leaf)\b/.test(t)&&!/\b(plant|houseplant|pot|garden|seedling)\b/.test(t)&&
      (mem.item!=='plant'||changes.some(([pattern])=>pattern.test(t))))return null;
  const explicit=itemRules.find(([pattern])=>pattern.test(t));
  if(explicit&&(!computer.test(t)||!['brain','lightbulb'].includes(explicit[1])))return explicit[1];
  if(computer.test(t))return 'laptop';
  if(anaphor.test(t)&&/\b(turn|switch|set|hold|check|open|close|shut|put|pick|take|leave|carry|use|flip|read|charge|lift|drop|keep|grab|raise|look|scan|place|off|away|down)\b/.test(t))return mem.item;
  if(mem.item==='clock'&&/\b(silence|reset|press|snooze)\b/.test(t))return 'clock';
  if(mem.book&&/\b(read|line|thread|text|place|ending|chapter|recall)\b/.test(t))return 'book';
  return null;
}

function exchange(s,ch,mem,id,owner){
  const guest=actor('guest',715,-1,'idle','neutral');
  ch.x=365;
  ch.actions=[{action:'idle',at:0}];
  s.characters.push(guest);
  const [give,take]=owner==='guest'?[guest,ch]:[ch,guest];
  then(give,'give',.21);then(give,'idle',.84);
  then(take,'receive',.32);feel(take,'happy',.75);
  // Both palms meet at a shared point before the receiver draws back.
  give.reach=[{limb:'handR',x:540-give.facing*10,y:1115,at:.27,until:.70}];
  take.reach=[{limb:'handL',x:540-take.facing*10,y:1115,at:.40,until:.76}];
  s.camera={from:{x:540,y:1070,zoom:1.10},to:{x:540,y:1090,zoom:1.27}};
  const scale=mem.items[id]?.scale??.72;
  const extra={item:id};
  if(id==='phone'){
    extra.state=mem.states.phone??(mem.phone==='away'?'off':mem.phone||'lit');
    mem.phone=mem.states.phone=extra.state;
    mem.phoneHeld=true;
  }
  mem.items[id]??={prop:id,scale,flip:false};
  const grip=mem.cargo?.id===id&&mem.cargo.owner===owner?mem.cargo.grip:'handR';
  give.reach[0].limb=grip==='both'?'handR':grip;
  hold(give,id,grip,scale,{...extra,until:.72,transfer:{to:take.id,at:.46,dur:.26}});
  hold(take,id,'handL',scale,{...extra,at:.72,fromTransfer:true});
  mem.left=ch.x;mem.right=guest.x;
  mem.cargo={id,owner:take.id,x:take.x,grip:'handL'};
  label(s,'Hand over');
}
function store(s,ch,mem,id,kind){
  const x=540;
  ch.x=437;
  ch.actions=[{at:0,action:'carry'}];
  const box=kind==='box', name='container'+Object.keys(mem.items).length;
  const bin=stage(s,kind,x,box?1245:1234,1.16,{state:'open'});
  track(mem,bin,name,'full',.67);
  const scale=mem.items[id]?.scale??.75;
  mem.items[id]??={prop:id,scale,flip:false};
  const grip=mem.cargo?.id===id&&mem.cargo.grip|| (id==='coins'?'both':'handR');
  const h=hold(ch,id,grip,scale,{item:id,until:.74,releaseDur:.29,
    release:{into:name,x,y:box?1229:1192,surface:kind}});
  if(id==='phone'){
    h.state=mem.states.phone??(mem.phone==='away'?'off':mem.phone||'lit');
    mem.phone=mem.states.phone=h.state;
    mem.phoneHeld=false;
  }
  ch.reach=(grip==='both'?['handL','handR']:[grip]).map(limb=>({limb,x,y:h.release.y,at:.32,until:.81}));
  then(ch,'idle',.57);sound(s,'click',.74);
  label(s,box?'Into the box':'Into the bag');
  mem.bin=mem.stored[id]=bin;
  mem.binItem=id;
}
// A reaction changes the speaker, not ownership. Only carry forward an
// established, hand-held item. A new task or two-handed action ends the insert.
function continueHold(s,ch,t,mem,gesture,id){
  const cargo=mem.cargo;
  if(!cargo||cargo.placed||!['key','coins','phone','coffee'].includes(cargo.id)||!mem.items[cargo.id])return false;
  if(['handshake','clap','dance'].includes(gesture))return false;
  const named=smallItem(t);
  if(named?named!==cargo.id:explicitProp(t))return false;
  const refused=stop.test(t)&&(passVerb.test(t)||/\b(receiv\w*|accept\w*|takes?|put|drop|set|place)\b/.test(t));
  const inspect=cargo.id!=='phone'&&!stop.test(t)&&!put.test(t)&&!motion.test(t)&&
    (named===cargo.id||/\b(it|them)\b/.test(t))&&/\b(check\w*|inspect\w*|examin\w*)\b/.test(t);
  if(!refused&&!inspect&&(!reaction.test(t)||motion.test(t)||put.test(t)||/\b(switch|turn|off|buzz\w*|flash\w*|read|check|unlock\w*)\b/.test(t)))return false;
  if(id&&id!==cargo.id&&portable.includes(id))return false;
  ch.actions=[{action:'idle',at:0}];
  if(mem.duo){
    conversation(s,ch,t,mem,inspect?'idle':gesture,{keepHands:true});
    // Leave space on both sides for the occupied hand during a gesture.
    s.props=s.props.filter(p=>p.id!=='door');
    ch.x=355;s.characters[1].x=725;
    // A close-up already places both people together. A second approach
    // must not turn them away from one another at the cut.
    if(gesture==='walk'&&/\bmeet\w*\b/.test(t)){
      for(const person of s.characters){
        delete person.xTo;
        person.actions=[{action:'idle',at:0}];
        person.facing=person.id==='host'?1:-1;
      }
    }
    mem.left=ch.xTo??ch.x;mem.right=s.characters[1].xTo??s.characters[1].x;
    s.camera={from:{x:540,y:1060,zoom:1.08},to:{x:540,y:1080,zoom:1.13}};
  }else{
    ch.x=cargo.x;
    ch.actions=[{action:refused?'idle':gesture||'idle',at:0}];
  }
  const person=s.characters.find(c=>c.id===cargo.owner);
  const h=hold(person,cargo.id,cargo.grip,mem.items[cargo.id].scale,{item:cargo.id});
  if(cargo.id==='phone')h.state=mem.states.phone;
  if(inspect){
    person.actions=[{at:0,action:'phone'}];
    person.gaze=[{at:0,x:.45*person.facing,y:.65}];
    label(s,'Inspect');
  }
  if(refused)review(s,'The current holder keeps the object. Check the negative instruction.');
  mem.item=cargo.id;
  return true;
}

function continueContainer(s,ch,t,mem,owner){
  const b=mem.bin;
  if(!b||smallItem(t)||book.test(t)||computer.test(t)||device.test(t)||money.test(t))return false;
  const named=(b.id==='box'?/\b(box|crate|carton)\b/:/\b(bag|tote)\b/).test(t);
  const focus=mem.binActive;
  const close=/\b(clos\w*|shut\w*)\b/.test(t),open=/\b(reopen\w*|open\w*)\b/.test(t);
  if(!named&&!(focus&&(reaction.test(t)||anaphor.test(t)&&(open||close))))return false;
  if((!named&&explicitProp(t))||motion.test(t)||put.test(t))return false;
  const state=mem.states[b.item];
  const next=stop.test(t)?state:close?'closed':open?'full':state;
  ch.x=mem.duo?245:410;
  if(mem.duo)s.characters.push(actor('guest',835,-1,'idle','neutral'));
  const actorInShot=s.characters.find(c=>c.id===owner)??ch;
  ch.actions=[{at:0,action:'idle'}];
  actorInShot.actions=[{at:0,action:next!==state?'point':reaction.test(t)?'think':'idle'}];
  track(mem,stage(s,b.id,b.x,b.y,b.scale),b.item,next,.39);
  if(next!==state)sound(s,'click',.56);
  mem.item=null;
  return true;
}

const liftOff=/\b(pick(?:s|ed|ing)? (?:(?:it|them|(?:the |a |some |your )?(?:mug|cup|coins?|keys?)) )?up|lift(?:s|ed|ing)?|grab(?:s|bed|bing)?)\b/;
const fromBin=/\b(retriev\w*|remov\w*|pull\w*|take[sn]?|taking|get[st]?)\b.{0,38}\b(out|from|back|bag|box|crate|tote)\b|\b(retriev\w*|remov\w*)\b/;
function closeShot(s,ch,mem,owner,x){
  const right=mem.duo&&owner==='guest',dir=right?-1:1;
  ch.id=right?'guest':'host';ch.facing=dir;ch.x=x-dir*103;
  ch.actions=[{at:0,action:'idle'}];
  if(mem.duo)s.characters.push(actor(right?'host':'guest',right?210:870,-dir,'idle','neutral'));
  s.camera={from:{x:540,y:1090,zoom:1},to:{x:540,y:1100,zoom:mem.duo?1.02:1.15}};
  return dir;
}
function takeTable(s,ch,mem,id,owner,t,prior){
  const scale=mem.items[id]?.scale??.66;
  const down=put.test(t),right=mem.duo&&owner==='guest';
  const table=prior?.table??{id:'side-table',x:540,y:1340,scale:1.3};
  s.props.push({...table});
  const target=tableTarget(table,id,scale);

  const x=prior?.landing?.x??table.x+(down?(right?61:-61):0);
  const dir=closeShot(s,ch,mem,owner,x);
  const pickup={...target,x,y:prior?.landing?.y??target.y,at:.24,dur:.16};
  mem.items[id]??={prop:id,scale,flip:false};
  const h=hold(ch,id,'handR',scale,{item:id,pickup});
  if(id==='key'||id==='coffee')h.contact=true;
  else ch.reach=[{limb:'handR',x,y:pickup.y,at:.07,until:.24}];
  then(ch,'phone',.26);
  sound(s,'click',.24);
  if(down){
    const end=table.x+dir*61;
    h.release={...target,x:end};h.until=.89;h.releaseDur=.19;
    ch.xTo=end-dir*103;ch.xMoveAt=.39;ch.xMoveDur=.26;
    then(ch,'idle',.89);
    ch.reach?.push({limb:'handR',x:end,y:target.y,at:.68,until:.92});
    sound(s,'click',.89);
  }
  label(s,down?'Pick up and place':'Pick up');
  mem.cargo={id,owner:ch.id,x:ch.xTo??ch.x,grip:h.grip,placed:down,
    landing:down?{id,x:h.release.x,y:h.release.y,scale,flip:false}:null,table};
  mem.item=id;
}
function takeStored(s,ch,mem,id,owner,give){
  const bin=mem.stored[id], name=bin.item, x=bin.x;
  const dir=closeShot(s,ch,mem,owner,x);
  const at=.32;
  const b=track(mem,stage(s,bin.id,x,bin.y,bin.scale),name,'open',mem.states[name]==='full'?at:.03);
  if(b.stateTo)b.stateDur=.18;
  const y=Math.round(bin.y-(bin.id==='box'?14:36)*bin.scale);
  const scale=mem.items[id].scale,extra={item:id};
  if(id==='phone'){
    extra.state=mem.states.phone;
    mem.phoneHeld=true;
  }
  const h=hold(ch,id,'handR',scale,{...extra,at,retrieve:{from:name,x,y,at,dur:.18}});
  ch.reach=[{limb:'handR',x,y,at:.15,until:at}];
  then(ch,'carry',.35);sound(s,'click',at);
  mem.cargo={id,owner:ch.id,x:ch.x,grip:h.grip};
  if(give&&mem.duo){
    const other=s.characters[1];
    other.x=540+dir*245;
    then(ch,'give',.51);then(other,'receive',.54);
    const mid=(other.x+ch.x)/2;
    ch.reach.push({limb:'handR',x:mid,y:1115,at:.55,until:.83});
    other.reach=[{limb:'handL',x:mid,y:1115,at:.55,until:.84}];
    h.transfer={to:other.id,at:.62,dur:.2};h.until=.82;
    hold(other,id,'handL',scale,{...extra,at:.82,fromTransfer:true});
    mem.cargo={id,owner:other.id,x:other.x,grip:'handL'};
  }
  delete mem.stored[id];
  if(mem.bin?.item===name){mem.bin=null;mem.binItem=null;}
  mem.item=id;
  label(s,give?'Take out and give':'Take out');
}
function crossDoor(s,ch,mem,t,who){
  const sign=/\bleft(?:ward)?\b/.test(t)?-1:/\bright(?:ward)?\b/.test(t)?1:who==='guest'?-1:1;
  const at=x=>sign===1?x:1080-x;
  const guest=actor('guest',0,sign,'idle','happy');
  s.characters.push(guest);
  const [passer,yielder]=who==='guest'?[guest,ch]:[ch,guest];
  Object.assign(yielder,{x:at(514),xTo:at(333),xMoveAt:.18,xMoveDur:.31,y:72,scale:1.06,facing:sign,
    actions:[{action:'walk',at:0},{action:'yield',at:.49},{action:'idle',at:.9}]});
  Object.assign(passer,{x:at(245),xTo:at(860),xMoveAt:.24,xMoveDur:.64,y:-127,scale:.89,facing:sign,
    actions:[{action:'idle',at:0},{action:'walk',at:.24},{action:'idle',at:.9}]});
  stage(s,'door',at(620),1095,3.04,{instance:'threshold',state:'closed',stateTo:'open',stateAt:.1,stateDur:.14});
  s.pass={who,yielder:yielder.id,door:'threshold',direction:sign===1?'right':'left'};
  s.camera={from:{x:540,y:1080,zoom:.95},to:{x:540,y:1080,zoom:.95}};
  const cargo=mem.cargo;
  if(cargo&&!cargo.placed&&mem.items[cargo.id]){
    const c=cargo.owner==='guest'?guest:ch;
    hold(c,cargo.id,cargo.grip,mem.items[cargo.id].scale,{item:cargo.id});
    cargo.x=c.xTo;
  }
  // Later frontal inserts use ordered screen slots, never actor IDs.
  mem.left=Math.min(ch.xTo,guest.xTo);mem.right=Math.max(ch.xTo,guest.xTo);
  label(s,'After you');
}

// Resolve a two-name introduction once. Only rewrite the interpretation
// string: spoken text, subtitles and scene edits retain the exact input.
const roles=new Set(('teacher student tutor coach athlete runner player instructor learner mentor trainee '+
  'parent child mother daughter father son visitor host customer clerk driver passenger guide traveler '+
  'librarian reader interviewer candidate manager employee cashier shopper assistant chef baker guest').split(' '));
function namedPair(lines){
  const jobs=lines[0].match(/^(?:an?|the) ([a-z]+) and (?:an?|the) ([a-z]+)\b/i);
  if(jobs){
    const [a,b]=jobs.slice(1).map(w=>w.toLowerCase());
    if(a!==b&&roles.has(a)&&roles.has(b)){
      const role=w=>new RegExp('\\b(?:(?:a|an|the) )?'+w+'\\b','gi');
      return t=>t.replace(role(a),'you').replace(role(b),'your partner');
    }
  }
  const cast=lines[0].match(/^([A-Z][a-z]{1,16}) and ([A-Z][a-z]{1,16}) (?:both |each )?(?:meet|wait|stand|sit|arrive|walk|work|talk|share|enter|greet|study|are)\b/);
  if(!cast||cast[1]===cast[2])return;
  const [a,b]=cast.slice(1);
  if(![a,b].every(n=>lines.slice(1).some(l=>l.startsWith(n+' '))))return;
  return t=>t.replace(new RegExp('\\b'+a+'\\b','g'),'you')
    .replace(new RegExp('\\b'+b+'\\b','g'),'your partner');
}

const rotationObject=/\b(wheel|rotor|pinwheel|fan|turntable|spinning top|flywheel|disc|disk|turbine|propeller)\b/;
function processShot(s,ch,t,last){
  if(stop.test(t)||/\b(not|no|if|could|might|may|before|unless)\b|\?/.test(t))return false;
  const prev=last?.change==='rotate';
  const object=rotationObject.test(t);
  const spin=/\b(rotat\w*|spin(?:s|ning)?|turn(?:s|ing)?|revolv\w*)\b/.test(t);
  const moving=object||prev&&/\b(it|this|rotation|motion|speed|spinning|blades?|hub|rim)\b/.test(t);
  const stopping=object&&/\b(?:comes? to (?:a (?:stop|halt)|rest)|stops?)[.!]?$/.test(t);
  if(moving&&(prev||spin||stopping)&&!/\b(turns? (?:off|on|into)|fan of|turns? (?:red|green|blue))\b/.test(t)){
    const mode=/\b(stops?|stopping|halt|to rest)\b/.test(t)?'stop':
      /\b(remain\w*|stay\w*|is|sits?) (?:completely )?(?:still|motionless|stationary|stopped)\b/.test(t)?'still':
      /\b(slower|slows?|slowing|(?:loses?|losing) (?:its )?speed|deceler\w*)\b/.test(t)?'slower':
      /\b(faster|speeds? up|(?:gains?|gathers?|picks? up) (?:more )?speed|acceler\w*)\b/.test(t)?'faster':
      /\b(begins?|starts?|resumes?)\b/.test(t)?'start':
      spin||prev&&/\b(steady|constant|same|even) speed\b/.test(t)?'steady':null;
    if(!mode)return false;
    const reverse=/\b(counterclockwise|anticlockwise)\b/.test(t)?true:
      /\bclockwise\b/.test(t)?false:prev&&last.reverse===true;
    s.diagram={type:'change',change:'rotate',spin:mode,reverse,x:540,y:544,scale:1.26,qualitative:true};
    label(s,({start:'Start',steady:'Rotation',faster:'Faster',slower:'Slower',stop:'Stop',still:'At rest'})[mode]);
  }else if(last?.type==='arrow-flow'&&last.items?.length===2&&
    /\b(flow|current|stream|signal|traffic|it)\b/.test(t)&&!/\b(from|into|toward|towards)\b/.test(t)){
    const flow=/\b(stops?|blocked|blocks?|cuts? off|halts?|interrupted)\b/.test(t)?'blocked':
      /\b(slows?|slower|weakens?|decreases?)\b/.test(t)?'slow':
      /\b(resumes?|restarts?|flows? again|starts?|restored|unblocked|continues?)\b/.test(t)?'moving':null;
    if(!flow)return false;
    s.diagram={...last,flow};
    label(s,flow==='blocked'?'Blocked':flow==='slow'?'Slower':'Flow');
  }else return false;
  s.background='plain';ch.x=444;
  s.camera={from:{x:540,y:904,zoom:1},to:{x:540,y:900,zoom:1.035}};
  ch.actions=[{at:0,action:'point'},{at:.56,action:'explain'}];
  ch.gaze=[{at:0,x:.35,y:-.85}];
  review(s,'Schematic only. Check the motion against the narration.');
  return true;
}

export function planScript(lines){
  const identify=namedPair(lines);
  const inserts=planProcesses(lines);
  // Reciprocal action plus a plural introduction is evidence for two actors
  // even when the occupation is unknown. Do not infer a pair from count alone.
  const pairedIntro=/^two (?:\w+ )?(?:\w+(?:ers|ors|ists|ians)|athletes|kids|parents|guests|artists|pupils) (?:meet|arrive|walk|wave|dance|talk|perform|stand|wait|enter|greet|run|sit)\b/i.test(lines[0])
    &&lines.slice(1).some(l=>/\b(each other|one another|both|the other)\b/i.test(l));
  let lastDiagram;
  const corpus=lines.join(' ').toLowerCase();
  const room=rooms.find(([re])=>re.test(corpus))?.[1]||'room';
  const mem={stored:{},items:{},states:{},item:null,book:false,closed:false,phone:null,duo:false,door:false,left:230,right:850};
  const characters={host:{look:{hair:'spiky',shirt:'blue'}}};
  const scenes=lines.map((narration,i)=>{
    const t=(identify?identify(narration):narration).toLowerCase();
    const priorDiagram=lastDiagram;lastDiagram=null;
    const lastLevel=mem.level;
    mem.level=null;
    if(pair.test(t)||pairedIntro&&i===0){
      mem.duo=true;
      characters.guest={look:{hair:'bun',shirt:'green'}};
    }
    if(/\b(doorway|door|entrance|exit)\b/.test(t))mem.door=true;
    const kind=destination(t);
    const receiving=/\b(receiv\w*|accept\w*|takes?)\b.*\bfrom (?:me|him|her|you|my|your|a|the)\b/.test(t)&&
      !/\b(box|bag|tote|crate|table|desk|shelf)\b/.test(t);
    const giving=mem.duo&&(passVerb.test(t)||receiving)&&!stop.test(t)&&!put.test(t)&&
      !/\b(shake hands|pass(?:es|ed)? (?:by|through|the time))\b/.test(t);
    const cup=/\b(mug|coffee|cup|tea|cocoa)\b/.test(t);
    const small=smallItem(t)??(cup?'coffee':anaphor.test(t)?mem.cargo?.id??mem.item:null);
    // An offer alone doesn't establish receipt. Require a positive reply.
    const reply=lines[i+1]?.toLowerCase()||'';
    const accepted=mem.duo&&cup&&/\boffers?\b/.test(t)&&!stop.test(t)&&
      /\b(accept\w*|takes?|thank\w*)\b/.test(reply)&&!stop.test(reply)&&
      !/\b(no|decline\w*|refuse\w*|reject\w*|not)\b/.test(reply);
    const physical=small==='coffee'?(!kind&&(giving||accepted)):['key','coins','phone'].includes(small)&&!!(kind||giving);
    const introduction=(identify||pairedIntro)&&i===0;
    const id=introduction?null:physical?small:resolve(t,mem);
    const previous=mem.cargo?.id===id?mem.cargo:null;
    const subject=partner.test(t)?'guest':/^(?:you|i|we|one)\b/.test(t)?'host':previous?.owner||'host';
    const owner=giving&&receiving?(subject==='host'?'guest':'host'):subject;
    const repeat=/\b(repeat\w*|say\w*|pronounce\w*)\b.*\b(name|word|phrase|answer|line)\b/.test(t);
    const gesture=introduction&&/\b(meet|greet)\b/.test(t)?'wave':repeat?'explain':gestureRules.find(([re])=>re.test(t))?.[1];
    const mood=/\b(lost|wrong|worr\w*|crush\w*|missing|difficult|lose)\b/.test(t)?'worried':
      /\b(smile\w*|happy|enjoy\w*|finish\w*|thank\w*)\b/.test(t)?'happy':
      /\?|\b(why|think\w*|recall|wonder\w*)\b/.test(t)?'thinking':'neutral';
    const ch=actor('host',310,1,id?'point':gesture||'think',mood);
    const s={narration,background:room,transition:i===4?'fade':'cut',props:[],characters:[ch],
      camera:{from:{x:510,y:1050,zoom:1.06},to:{x:510,y:1090,zoom:1.16}}};
    const insert=inserts[i];
    if(insert&&!mem.duo&&!physical){
      const {title,unclear,...motionDiagram}=insert;
      s.diagram={type:'sequence',...motionDiagram,x:540,y:542,scale:1.37,qualitative:true};
      label(s,title);
      s.background='plain';
      ch.x=402;
      ch.gaze=[{at:0,x:.38,y:-.84}];
      ch.actions=[{action:insert.from===insert.to?'think':'point',at:0},{action:'explain',at:.68}];
      s.camera={from:{x:540,y:910,zoom:1},to:{x:540,y:900,zoom:1.04}};
      if(unclear)review(s,'Only the last known state is shown. Check this step.');
      mem.item=null;mem.shape=null;mem.binActive=false;
      return s;
    }
    if(!mem.duo&&!physical&&!explicitProp(t)&&processShot(s,ch,t,priorDiagram)){
      lastDiagram=s.diagram;mem.shape=null;mem.item=null;mem.binActive=false;
      return s;
    }
    let resting;
    const speaking=['explain','wave','clap','bow','handshake','celebrate'].includes(gesture);
    const handles=portable.includes(id)&&(motion.test(t)||put.test(t)||previous&&!speaking)||
      id==='phone'&&(put.test(t)||motion.test(t)||/\b(check\w*|off|read\w*)\b/.test(t));
    const putting=physical&&kind;
    const through=mem.door&&mem.duo&&!stop.test(t)&&!/\b(both|together|they)\b/.test(t)&&
      /\b(through|across the threshold|enters?)\b/.test(t)&&
      /\b(walk\w*|pass\w*|step\w*|go(?:es)?|let[s]?|enter\w*|cross\w*)\b/.test(t);
    if(through){
      const yieldFirst=/\b(let[s]?|aside|yield\w*|make[s]? way)\b/.test(t);
      const who=yieldFirst?(owner==='guest'?'host':'guest'):owner;
      crossDoor(s,ch,mem,t,who);
      mem.binActive=false;mem.shape=null;
      return s;
    }
    // Only an actual take can move an item out of a known container.
    // An ambiguous or contradictory instruction leaves it where it was.
    const wantsOut=fromBin.test(t);
    const target=small??(wantsOut?mem.binItem:id);
    const bin=mem.stored[target];
    if(bin){
      const wrong=bin.id==='box'?/\b(bag|tote)\b/.test(t):/\b(box|crate|carton)\b/.test(t);
      if(!stop.test(t)&&!wrong&&!putting&&(giving||wantsOut||liftOff.test(t))){
        takeStored(s,ch,mem,target,owner,giving);
        if(!wantsOut)review(s,'Check the inferred retrieval before handling the stored object.');
        mem.binActive=false;
      }else{
        ch.actions=[{action:'idle',at:0}];
        track(mem,stage(s,bin.id,bin.x,bin.y,bin.scale),bin.item,mem.states[bin.item]);
        mem.bin=bin;mem.binItem=target;mem.binActive=true;
        review(s,'Object remains stored. Check the container and the intended action.');
      }
      mem.shape=null;
      return s;
    }
    if(previous?.placed&&previous.table&&['key','coffee','coins'].includes(id)&&!physical&&
        !liftOff.test(t)&&!put.test(t)&&reaction.test(t)){
      closeShot(s,ch,mem,owner,previous.landing.x);
      ch.actions=[{action:'think',at:0}];
      s.props.push({...previous.table},{...previous.landing,...(mem.items[id]?{item:id,flip:mem.items[id].flip}:{})});
      mem.item=id;
      return s;
    }
    if(!physical&&!stop.test(t)&&liftOff.test(t)&&['key','coffee','coins'].includes(id)&&
       (!mem.items[id]||previous?.placed&&previous.table)){
      takeTable(s,ch,mem,id,owner,t,previous);
      mem.binActive=false;mem.shape=null;
      return s;
    }
    if(!physical&&continueContainer(s,ch,t,mem,owner)){
      mem.shape=null;
      mem.binActive=true;
      return s;
    }
    mem.binActive=false;
    if(!physical&&continueHold(s,ch,t,mem,gesture,id)){
      mem.shape=null;
      return s;
    }
    if(putting)store(s,ch,mem,id,kind);
    else if(physical)exchange(s,ch,mem,id,owner);
    else if(id==='phone'&&mem.items.phone&&/\b(off|dark|turn it on|switch it on)\b/.test(t)&&!put.test(t)){
      const state=mem.states.phone;
      const next=stop.test(t)?state:/\b(off|dark)\b/.test(t)?'off':'lit';
      ch.actions=[{action:'phone',at:0}];
      const h=hold(ch,id,previous?.grip??'handR',mem.items.phone.scale,{state});
      track(mem,h,'phone',next,.42);
      if(next!==state)sound(s,'click',.42);
      if(!previous&&mem.bin)review(s,'Check the pickup from storage before the screen change.');
      mem.phone=next;
      mem.phoneHeld=true;
      label(s,next==='off'?'Screen off':'Phone');
    }else if(previous&&id==='coins'&&put.test(t)&&!stop.test(t)){
      release(s,ch,id,t,mem);
    }else if(previous&&['phone','coins'].includes(id)&&!stop.test(t)&&/\b(hold\w*|keep\w*|carr\w*)\b/.test(t)&&!put.test(t)){
      ch.actions=[{at:0,action:'carry'}];
      hold(ch,id,previous.grip,mem.items[id].scale,{item:id,...(id==='phone'?{state:mem.states.phone}:{})});
    }else if(id==='coins'&&motion.test(t)&&!stop.test(t)){
      ch.actions=[{at:0,action:'carry'}];
      hold(ch,id,'both',.75);
    }else if(mem.duo&&!handles&&(speaking||!['book','laptop','coins'].includes(id))){
      ch.actions=[{at:0,action:'idle'}];
      conversation(s,ch,t,mem,gesture);
      if(repeat&&/\bname\b/.test(t)&&!mem.door){
        s.diagram={type:'name-link',name:'Name',feature:'bun',x:540,y:538,scale:.90};
        review(s,'Check the name association against the person speaking.');
      }
      if(id&&id!=='phone'&&!mem.door&&(!speaking||id==='lightbulb' || id==='heart')){
        stage(s,id,540,820,1.05);
        review(s,'Check which person should interact with the prop.');
      }
    }else if(id==='book')pages(s,ch,t,mem);
    else if(id==='phone')screen(s,ch,t,mem);
    else if(id)resting=object(s,ch,t,id,gesture,mem);
    else if(!illustrate(s,ch,t,{...mem,level:lastLevel})){
      const human=/\b(we|you|i|they|he|she|person|man|woman|child|girl|boy|someone|worker|runner|student)\b/.test(t);
      const direct=/^(walk|run|wave|dance|stop|clap|bow|smile|pause|point)\b/.test(t);
      const act=!stop.test(t)&&(human||direct)?gesture:null;
      ch.actions=[{at:0,action:act||'think'}];
      ch.x=act==='walk'||act==='run'?275:530;
      if(act==='walk'||act==='run'){move(ch,752,.78);then(ch,'idle',.85);}
      if(!act||['think','idle','explain'].includes(act)){
        review(s,'No matching illustration. Choose an action or add a prop.');
        if(!act)ch.actions=[{at:0,action:i%2?'explain':'think'}];
      }
    }
    if(mem.duo&&s.characters.length===1){
      // Preserve cast identity on insert shots. Leave the object in the
      // space between the actors rather than putting it over the listener.
      s.camera={from:{x:540,y:1010,zoom:1},to:{x:540,y:1060,zoom:1.025}};
      const right=owner==='guest';
      // Build a left-facing insert by reflecting the whole composition,
      // including reach targets. Keep the active actor first for the editor.
      ch.x=previous&&(!previous.placed||resting)?(right?1080-mem.right:mem.left):245;
      if(putting)ch.x=437;
      if(ch.xTo)ch.xTo=355;
      const reply=/\b(other|guest|partner|friend)\b/.test(t)&&['wave','point','explain','bow'].includes(gesture);
      s.characters.push(actor('guest',875,-1,reply?gesture:'idle','thinking'));
      for(const item of s.props){
        if(item.id==='chair')item.x=ch.x-35;
        else if(item.id==='coins'){item.x=410+(item.x-500)*.66;item.scale*=.76;}
        else item.x=Math.min(item.x,600);
      }
      if(right){
        ch.id='guest';s.characters[1].id='host';
        for(const c of s.characters){c.x=1080-c.x;c.facing*=-1;if(c.xTo)c.xTo=1080-c.xTo;}
        for(const item of s.props)item.x=1080-item.x;
        for(const h of ch.holds??[])if(h.release)h.release.x=1080-h.release.x;
        for(const r of ch.reach||[])r.x=1080-r.x;
        for(const g of ch.gaze||[])g.x*=-1;
      }
      for(const c of s.characters)mem[c.id==='guest'?'right':'left']=c.xTo??c.x;
      if(!handles&&!putting&&id!=='coins')review(s,'Check which person handles this object.');
    }
    if(s.props.some(p=>p.id==='laptop')){
      if(!mem.duo&&mem.deskPhone&&mem.task==='laptop'&&!s.props.some(p=>p.id==='phone')){
        stage(s,'phone',790,1210,.72,{state:mem.phone});
        stage(s,'side-table',790,1399,1.3);
      }
      mem.deskPhone=s.props.some(p=>p.id==='phone');
      mem.task='laptop';
    }else{
      mem.deskPhone=false;
      if(id&&id!=='phone')mem.task=id;
    }
    if(portable.includes(id)&&s.characters.length===1&&previous&&!previous.placed){
      ch.x=previous.x;
      if(ch.xTo===ch.x)delete ch.xTo;
    }
    // Recorded landings are already in world coordinates. Add them after
    // actor placement so a right-side pickup is only reflected once.
    if(resting){
      s.props.push({...resting.landing});
      if(resting.table)s.props.push({...resting.table});
    }
    // A stationary object should not disappear on a reaction shot.
    if(mem.cargo?.landing&&mem.cargo.placed&&!id&&!s.diagram&&!s.props.length&&
       !s.characters.some(c=>c.xTo||Math.abs(c.x-mem.cargo.landing.x)<155)){
      const {landing,table}=mem.cargo;
      s.props.push({...landing,appearAt:0});
      if(table)s.props.push({...table});
    }
    const carrying=ch.holds?.find(h=>portable.includes(h.id)||h.id==='coins'||h.id==='phone'&&h.item);
    if(physical&&!putting){mem.item=id;mem.shape=null;return s;}
    if(putting){
      mem.cargo=null;
      mem.binActive=true;mem.item=null;mem.shape=null;
      return s;
    }
    if(carrying&&(!carrying.until||carrying.release)){
      if(['coffee','key','coins'].includes(carrying.id)&&mem.items[carrying.id]){
        carrying.item=carrying.id;
        carrying.scale=mem.items[carrying.id].scale;
        carrying.grip=previous?.grip??carrying.grip;
        if(carrying.release){
          const table=s.props.find(p=>p.id==='side-table');
          if(table)carrying.release=tableTarget(table,carrying.id,carrying.scale);
          if(carrying.grip!=='both')for(const r of ch.reach??[])r.limb=carrying.grip;
        }
      }
      if(['key','coins'].includes(carrying.id)&&!carrying.release){
        mem.items[carrying.id]??={prop:carrying.id,scale:carrying.scale,flip:false};
        carrying.item=carrying.id;
        carrying.scale=mem.items[carrying.id].scale;
        if(previous?.grip)carrying.grip=previous?.grip??carrying.grip;
      }
      mem.cargo={id:carrying.id,grip:carrying.grip,owner:ch.id,placed:!!carrying.until,x:ch.xTo??ch.x,
        landing:carrying.release?{id:carrying.id,x:carrying.release.x,y:carrying.release.y,scale:carrying.release.scale,flip:ch.facing<0}:null,table:s.props.find(p=>p.id==='side-table')};
    }else if(!mem.cargo?.placed||id&&!previous)mem.cargo=null;
    // Kitchen scenery contains an extra cup. Isolate scenes that need
    // the audience to track a specific mug across hand and table.
    if(room==='kitchen'&&(id==='coffee'||s.props.some(p=>p.id==='coffee')))s.background='plain';
    lastDiagram=s.diagram;
    mem.material=s.diagram?.material;
    const deformation=s.diagram?.change;
    if(deformation?.startsWith('float-'))mem.level=s.diagram.levelPose==='low'?'float-down':deformation;
    mem.shape=['compress','compressed'].includes(deformation)?'compressed':
      ['release','rest'].includes(deformation)?'rest':null;
    mem.item=id;
    return s;
  });
  // Match the approach side across an entrance cut. Reflect only a
  // standalone first pickup and the preceding static two-person setup.
  for(const [i,scene] of scenes.entries()){
    if(!scene.pass||i===0)continue;
    const prior=scenes[i-1], active=prior.characters[0];
    const h=active.holds?.find(o=>o.pickup&&!o.release);
    if(!h||active.id!==scene.pass.who||active.xTo!=null||
       !scene.characters.find(c=>c.id===active.id)?.holds?.some(o=>o.item===h.item)||
       (active.x<540)===(scene.pass.direction==='right'))continue;
    if(scenes.slice(0,i-1).some(s=>s.characters.some(c=>c.holds?.some(o=>o.item===h.item))))continue;
    const setup=scenes[i-2];
    const shots=[prior];
    if(setup?.characters.length===2&&setup.props.every(p=>p.id==='door')&&
       setup.characters.every(c=>!c.holds&&!c.xTo&&!c.gaze&&!c.reach)&&!setup.diagram)shots.push(setup);
    for(const shot of shots){
      for(const c of shot.characters){
        c.x=1080-c.x;c.facing*=-1;
        for(const r of c.reach??[])r.x=1080-r.x;
      }
      for(const p of shot.props)p.x=1080-p.x;
    }
    h.pickup.x=1080-h.pickup.x;
  }
  for(const s of scenes){
    // Keep tracked containers on a supporting surface across all cuts.
    if(s.props.some(p=>p.item?.startsWith('container'))){
      stage(s,'side-table',540,1423,1.06);
    }
  }
  return check({version:1,title:lines[0].slice(0,66),characters,...(Object.keys(mem.items).length?{items:mem.items}:{}),scenes});
}
