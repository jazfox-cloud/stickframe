// Qualitative inserts. All drawings fit the same local 616 x 304 envelope.
import {clamp,lerp,roundRectPath} from './drawutil.mjs';
const flight=['ready','high','flying','falling','ground','bounce','rolling','rest'];
const growth=['seed','root','shoot','leaves','bloom'];
const form=['round','flat','bowl'],power=['on','muted','off'];
const states={zip:['closed','jammed','clear','open'],water:['ice','slush','wet','warm','thin','dry','drops'],
  ball:flight,plane:flight,seed:growth,lamp:power,speaker:power,clay:form,dough:form};
export function validSequence(d){
  if(typeof d.subject!=='string'||!Object.hasOwn(states,d.subject))return false;
  const allowed=states[d.subject];
  if(d.surface!=null&&(d.subject!=='ball'||!['stone','marble'].includes(d.surface)))return false;
  if(d.axis!=null&&(d.subject!=='ball'||d.axis!=='vertical'))return false;
  if(d.sun!=null&&(d.subject!=='water'||typeof d.sun!=='boolean'))return false;
  if(d.subject==='zip'&&d.from==='jammed'&&!['jammed','clear'].includes(d.to))return false;
  return d.qualitative===true&&!d.items?.length&&allowed.includes(d.from)&&allowed.includes(d.to);
}
const smooth=x=>x*x*(3-2*x);
const part=(f,a,b)=>smooth(clamp((f-a)/(b-a),0,1));
const positions={ready:[-220,72],high:[-214,-87],flying:[20,-77],falling:[102,4],
  ground:[154,72],bounce:[184,-32],rolling:[212,72],rest:[248,72]};
export function motionPoint({from,to,subject,axis},f){
  const [x,y]=positions[from],[endX,endY]=positions[to];
  const plane=subject==='plane';
  const lift=to==='high',roll=to==='rolling'||to==='rest';
  const u=lift?smooth(f):roll?1-(1-f)**2:f;
  let h=lerp(y,endY,u);
  if(from!==to&&!lift){
    if(roll&&y<72)h=lerp(y,72,Math.min(1,f/.32)**2);
    else if(to==='bounce'){
      const impact=y<72?.6:0;
      h=f<impact?lerp(y,72,(f/impact)**2):lerp(72,endY,1-((1-f)/(1-impact))**2);
    }
    else if(to==='flying')h-=4*f*(1-f)*(y>0?85:22);
    else if(endY>y)h=lerp(y,endY,f*f);
  }
  const xPos=axis==='vertical'?0:lerp(x,endX,u);
  const tilt=plane?lerp(from==='falling'?.34:0,to==='falling'?.34:0,f):(xPos+220)/32;
  return [xPos,h,tilt];
}
export function drawSequence(c,d,theme,fraction){
  const {subject,from,to}=d;
  const p=theme.palette,ink=theme.ink,bg=theme.bg;
  const f=clamp((fraction-.10)/.75,0,1),u=smooth(f);
  function paint(fill,width=6,stroke=ink){
    if(fill){c.fillStyle=fill;c.fill();}
    if(width){c.lineWidth=width;c.strokeStyle=stroke;c.stroke();}
  }
  function oval(x,y,w,h,fill,width,tilt=0){
    c.beginPath();c.ellipse(x,y,w,h,tilt,0,Math.PI*2);paint(fill,width);
  }
  function box(x,y,w,h,r,fill,width){
    roundRectPath(c,x,y,w,h,r);paint(fill,width);
  }
  function line(pts,width=6,stroke=ink,fill){
    c.beginPath();c.moveTo(...pts[0]);for(const pt of pts.slice(1))c.lineTo(...pt);
    if(fill)c.closePath();paint(fill,width,stroke);
  }
  function rays(x,y,n,r,length){
    for(let k=0;k<n;k++){
      const a=k*2*Math.PI/n;
      line([[x+r*Math.cos(a),y+r*Math.sin(a)],[x+(r+length)*Math.cos(a),y+(r+length)*Math.sin(a)]],6);
    }
  }
  c.save();
  if(subject==='plane'||subject==='ball'){
    const [x,y,angle]=motionPoint(d,f);
    line([[-280,106],[280,106]]);
    oval(x,110,30+(y+90)/6,6,theme.inkSoft,0);
    if(from!==to&&f>.02){
      c.setLineDash([8,15]);
      line(Array.from({length:25},(_,k)=>motionPoint(d,k*f/24).slice(0,2)),4,theme.inkSoft);
      c.setLineDash([]);
    }
    c.translate(x,y);c.rotate(angle);
    if(subject==='plane'){
      line([[-52,-29],[52,0],[-15,30],[-20,8]],6,ink,p.sky);
      line([[-20,8],[52,0],[-49,31]],5,ink,p.blue);
      line([[-52,-29],[52,0],[-35,-2]],5,ink,bg);
    }else if(d.surface==='stone'){
      line([[-30,-10],[-10,-31],[18,-25],[31,-4],[24,19],[-5,31],[-29,14]],5,ink,theme.inkSoft);
      line([[-19,-9],[-6,-20],[7,-18]],5,bg);
    }else if(d.surface==='marble'){
      oval(0,0,32,32,p.blue);
      oval(3,3,12,26,p.sky,0,.62);
      oval(-12,-14,6,6,bg,0);
    }else{
      oval(0,0,32,32,p.orange);
      line([[-31,0],[31,0]],4);
      c.beginPath();c.moveTo(0,-31);c.bezierCurveTo(24,-20,24,20,0,31);paint(null,4);
      oval(-12,-13,7,5,bg,0);
    }
  }else if(subject==='zip'){
    // Teeth meet below the pull. A caught fold pins the pull until freed.
    const opening=lerp(+(from==='open'),+(to==='open'),u);
    const stuck=lerp(+(from==='jammed'),+(to==='jammed'),u);
    const y=-87+165*opening;
    for(const j of [-1,1]){
      const edge=h=>j*(8+Math.max(0,y-h)*.53);
      line([[j*207,-129],[edge(-129),-129],[edge(y),y],[j*8,129],[j*207,129]],5,ink,p.blue);
      for(let h=-113;h<125;h+=21){
        const x=edge(h);
        box(x+(j<0?-16:-4),h,20,10,3,bg,3);
      }
    }
    const fold=lerp(148,6,stuck);
    if(stuck||from==='clear'||to==='clear'){
      c.globalAlpha=stuck;
      line([[181,-114],[fold,y+12],[159,-13]],5,ink,p.orange);
      c.globalAlpha=1;
    }
    box(-25,y-22,50,50,12,p.yellow,5);
    box(-10,y,20,58,8,bg,5);
    oval(0,y+44,4,4,ink,0);
  }else if(subject==='water'){
    const phase={ice:[1,0],slush:[.61,.66],wet:[0,1],warm:[0,1],thin:[0,.42],dry:[0,0],drops:[0,0]};
    const [ice,water]=phase[from].map((v,i)=>lerp(v,phase[to][i],u));
    line([[-273,91],[273,91]],6,theme.inkSoft);
    if(water>.01){
      oval(0,94,214*water,34*water,p.blue,5);
      line([[-123*water,91],[-73*water,85],[-42*water,85]],5,bg);
    }
    if(ice>.01){
      c.save();c.translate(0,88);c.scale(ice,ice);
      box(-84,-168,168,168,24,p.sky);
      line([[-66,-123],[-39,-150]],9,bg);
      line([[-64,-94],[-30,-128]],7,bg);c.restore();
    }
    if(d.sun||to==='warm'||to==='thin'||to==='dry'&&from!=='dry'){
      oval(213,-77,34,34,p.yellow);rays(213,-77,8,46,14);
    }
    if(to==='thin'||to==='dry'&&from!=='dry'){
      for(let k=-1;k<=1;k++){
        const y=33-118*f+15*Math.abs(k),x=k*69;
        c.globalAlpha=Math.sin(Math.PI*f);
        c.beginPath();c.moveTo(x,y);c.bezierCurveTo(x-37,y-22,x+37,y-39,x,y-63);paint(null,8,p.blue);
      }
      c.globalAlpha=1;
    }
    if(to==='drops'||from==='drops'){
      const size=from===to?1:to==='drops'?u:1-u;
      for(let i=0;i<5;i++)oval(72*(i-2),52-64*(i%2),21*size,26*size,p.blue,5*size);
    }
  }else if(subject==='seed'){
    const stage=lerp(growth.indexOf(from),growth.indexOf(to),u);
    const root=part(stage,0,1),stem=part(stage,1,2),leaves=part(stage,2,3),bloom=part(stage,3,4);
    box(-226,27,452,110,14,theme.fillProps?p.brown:bg,5);
    for(let i=0;i<12;i++)oval(i*36-201,48+(i*29)%76,5,3,theme.fillProps?p.skin:theme.inkSoft,0);
    if(root>0){
      line([[0,50],[-7,50+38*root],[4,50+75*root]],9,theme.fillProps?bg:ink);
      for(const j of [-1,1])line([[-5,50+36*root],[32*j,50+55*root]],6,theme.fillProps?bg:ink);
    }
    oval(0,51,28,16,p.yellow,5,-.27);
    if(stem>0){
      line([[0,45],[0,45-126*stem]],14,ink);
      line([[0,45],[0,45-126*stem]],6,p.green);
      const w=stem*13+leaves*38;
      for(const j of [-1,1])oval(j*.87*w,42-61*stem-21*leaves,w,w*.44,p.green,5,-j*.48);
    }
    if(bloom>0){
      for(let k=0;k<6;k++)oval(27*bloom*Math.cos(k*Math.PI/3),-83+27*bloom*Math.sin(k*Math.PI/3),19*bloom,19*bloom,p.orange,4);
      oval(0,-83,17*bloom,17*bloom,p.yellow,4);
    }
  }else if(subject==='speaker'||subject==='lamp'){
    const contact=lerp(+(from!=='off'),+(to!=='off'),u);
    const active=contact>.94&&(u<.5?from:to)==='on', x=-40+83*contact;
    box(72,-71,58,142,12,p.sky);
    line([[x-66,0],[x-94,0],[-172,95],[-208,95],[-208,45]],10);
    for(const j of [-1,1])line([[x,j*15],[x+28,j*15]],9);
    box(x-65,-41,65,82,12,p.orange);
    if(subject==='speaker'){
      box(-271,-102,126,178,17,p.blue);
      oval(-208,-65,15,15,bg);
      oval(-208,7,42,42,ink);
      oval(-208,7,active?25+4*Math.sin(32*f):19,active?p.yellow:bg,3);
      if(active)for(const r of [60,83]){
        c.beginPath();c.arc(-186,-50,r,-1.04,-.34);paint(null,6,p.orange);
      }
    }else{
      oval(-208,-32,55,55,active?p.yellow:bg);
      if(active)rays(-208,-32,8,67,17);
      box(-236,14,56,37,8,p.sky);line([[-235,31],[-182,31]],4);
    }
    for(const j of [-1,1])oval(101,22*j,5,13,ink,0);
  }else{
    const shape={round:[91,170,0],flat:[194,43,0],bowl:[148,141,1]};
    const [w,h,r]=shape[from].map((v,i)=>lerp(v,shape[to][i],u));
    const y=103-h,shade=subject==='clay'?p.orange:p.yellow;
    line([[-240,104],[240,104]]);
    c.beginPath();c.moveTo(-w*.52,102);
    c.bezierCurveTo(-w,98,-w*(1.16-.16*r),y,-w*r,y);
    c.lineTo(w*r,y);c.bezierCurveTo(w*(1.16-.16*r),y,w,98,w*.52,102);
    c.closePath();paint(shade);
    if(r>.01)oval(0,y,w*r,32*r,p.brown,6);
    else oval(-w*.29,y+h*.32,w*.18,h*.062,bg,0,-.22);
  }
  c.restore();
}
