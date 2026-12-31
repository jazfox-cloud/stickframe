// Original vector art. Everything is a pure function of the measured shot
// and local time, including the already drawn parts of the lesson.
import {rotation, positionBall, floorY, radius} from './lessons.mjs';

const palettes={
  color:['#192e30','#fffdf5','#33915a','#94d974','#ffcb46','#f57346','#69cddd'],
  modern:['#152442','#f5faff','#3971d8','#8cdde9','#ffcf56','#e56758','#72c9ff'],
  whiteboard:['#1b2a4a','#fff','#239769','#bde9dc','#ffda55','#df493d','#74bded'],
  bw:['#191c23','#fff','#636773','#ddd','#eee','#aaa','#c5c8cf']
};

export function drawLesson(ctx,plan,i,local,style='color',captions=true){
  const [ink,paper,green,mint,amber,orange,turq]=palettes[style]||palettes.color;
  const white='#fffef6',darkGreen=style==='modern'?'#254baa':'#186c49';
  const W=1280,H=720,pi=Math.PI;
  const {kind,shots}=plan,shot=shots[i];
  const {phase,onset,span}=shot;
  let p=ctx;
  const unit=x=>Math.min(1,Math.max(0,x)),mix=(x,y,u)=>x+(y-x)*u,s=x=>unit(x)**2*(3-2*unit(x));
  const tween=(t,a,b)=>s((t-a)/(b-a));
  function group(x,y,ang,scale,fn,alpha=1){if(alpha<=0||scale<=.001)return;p.save();p.translate(x,y);p.rotate(ang);p.scale(scale,scale);p.globalAlpha*=alpha;fn();p.restore()}
  function paint(fill,border=ink,w=4,q){if(fill){p.fillStyle=fill;q?p.fill(q):p.fill()}if(border&&w){p.lineWidth=w;p.strokeStyle=border;q?p.stroke(q):p.stroke()}}
  function path(d,fill,border=ink,w=4){paint(fill,border,w,new Path2D(d))}
  function ellipse(x,y,rx,ry,fill,co=null,w=3,a=0){p.beginPath();p.ellipse(x,y,rx,ry,a,0,2*pi);paint(fill,co,w)}
  function text(str,x,y,font,color=ink,align='left'){p.font=font;p.textAlign=align;p.fillStyle=color;p.fillText(str,x,y)}
  function stroke(pts,c=ink,w=4){if(!pts.length)return;p.beginPath();p.moveTo(...pts[0]);for(const v of pts.slice(1))p.lineTo(...v);paint(null,c,w)}
  const point=(a,b,r)=>a.map((x,i)=>mix(x,b[i],r));
  function curve(pts,u=1,c=ink,w=4){const ret=[];for(let i=0;i<=Math.ceil(u*65);i++){const r=Math.min(u,i/65);let a=pts;while(a.length>1)a=a.slice(1).map((v,k)=>point(a[k],v,r));ret.push(a[0])}if(u>0)stroke(ret,c,w);return ret.at(-1)}
  function arrow(pts,u,c=ink){if(u<=0)return;const tip=curve(pts,unit(u*1.1),c,3.8);if(u>.83){const tail=pts.at(-2);group(...tip,Math.atan2(tip[1]-tail[1],tip[0]-tail[0]),s((u-.83)/.17),()=>path('M-16 -8 Q-10 -6 0 0 L-14 9',null,c,3.8))}}
  function spark(x,y,r,rot,c){group(x,y,rot,r,()=>path('M0 -1 Q.1 -.08 .82 0 Q.1 .12 0 1 Q-.1 .1 -.8 0 Q-.1 -.1 0 -1Z',c,null))}
  let rng=87435912;const rand=()=>((rng=(Math.imul(rng,1664525)+1013904223)>>>0)/4294967296);

  function board(){
    p.fillStyle=paper;p.fillRect(0,0,W,H);
    p.fillStyle='#e3e7dc';
    for(let x=17;x<W;x+=27)for(let y=13;y<600;y+=27)p.fillRect(x,y,2,2);
    path('M67 107 C181 91 330 107 453 94 Q457 103 450 112 C354 112 207 110 68 121Z','#ffe28a',null);
    group(69,97,-.031,1,()=>text(({seed:'How a seed grows',ball:'A ball in motion',wheel:'A spinning wheel'})[kind],0,0,'61px PatrickHand'));
    path('M71 118 Q321 101 446 110',null,ink,2.6);
    if(kind==='seed'){
    // A single cutaway with an uneven top edge, strata, small stones and roots.
    const soil='M427 355 Q423 349 441 347 C510 339 548 355 609 347 Q681 337 729 346 Q788 350 834 342 Q895 340 957 349 Q984 346 1006 343 Q1024 341 1024 354 L1020 545 Q1019 566 1000 568 Q910 563 818 571 L593 568 Q495 575 443 566 Q428 562 428 549Z';
    group(0,9,0,1,()=>path(soil,'#e8d9c5',null));
    p.save();p.clip(new Path2D(soil));path(soil,'#b67352',null);
    path('M405 433 C574 493 620 414 740 456 S915 466 1050 443 L1041 583 L410 586Z','#97573e',null);
    path('M411 310 H1035 V375 Q960 390 894 371 Q848 357 788 372 Q716 384 663 368 Q578 387 547 377 Q472 370 409 383Z','#d9925d',null);
    for(let i=0;i<180;i++){
      const x=430+rand()*589,y=345+rand()*220,d=rand()*3+.8,col=['#814e36','#edb074','#d79566','#643d30'][i%4];
      if((x-724)**2+(y-408)**2<2800)continue;
      if(i%5)ellipse(x,y,d,d*.69,col,null,0,rand()*pi);
      else stroke([[x,y],[x+rand()*9+2,y-1.3]],col,2);
    }
    for(const [x,y,r] of [[507,409,11],[615,524,10],[961,514,14],[567,452,6],[820,384,5],[897,414,8],[469,512,6],[695,550,6]]){
      group(x,y,-.16,r,()=>path('M-1 .1 L-.4 -.62 Q.55 -1 1 .14 Q1.12 .7 -.39 .58Z','#e4a06d','#633b2b',.2))
    }
    p.restore();path(soil,null,ink,5);
    for(const [x,y,sz]of [[466,346,.9],[557,351,.65],[854,343,.63],[981,346,1.1]])group(x,y,0,sz,()=>path('M-20 0 Q-29 -20 -37 -20 Q-16 -22 -8 -7 Q-9 -25 0 -36 Q6 -25 5 -9 Q14 -26 31 -23 Q22 -19 17 -2 Q-7 3 -20 0Z',mint,ink,3.5));
    }
    // Two stray ink marks frame the moving guide.
    ellipse(217,564,128,12,'#e4e5d5');
    path('M92 560 Q189 566 356 561 M155 574 L238 574',null,ink,3);

  }

  function guide(t){
    const breathe=Math.sin(t*3)*2.7;
    const lean=kind==='seed'?tween(t,2.9,4.35)-tween(t,6.3,7.4):kind==='ball'?ball.y/565:0;
    const look=kind==='seed'?tween(t,6.3,8.3)+tween(t,9.5,12.5)*.48:kind==='ball'?1.6-ball.y/300:.43;
    const headX=225+lean*15,headY=268+breathe+lean*12-look*4;
    const excited=tween(t,12.9,13.9),blink=[2.48,5.87,9.17,12.55,15.8].some(b=>Math.abs(t-b)<.075);
    // Legs, then bent far arm, over which the striped knit is drawn.
    stroke([[206,434],[178,497],[162,553]],ink,9);stroke([[218,435],[247,496],[253,551]],ink,9);
    path('M149 546 Q161 540 172 548 L190 553 Q197 562 182 562 L148 561Z',darkGreen,ink,5);
    path('M242 547 Q254 541 265 549 L282 553 Q288 562 277 562 L240 560Z',darkGreen,ink,5);
    path('M180 356 Q134 380 128 409 Q140 425 180 428',null,ink,8);
    const tilt=lean*-.065-look*.035;
    group(211,439,tilt,1,()=>{
      const body='M-33 -89 Q-13 -117 21 -101 Q43 -93 46 -65 L34 -60 L38 0 Q-5 9 -43 -3 L-35 -62 L-52 -67Z';
      path(body,green,ink,5);p.save();p.clip(new Path2D(body));
      path('M-54 -55 Q-4 -42 54 -54 L53 -36 Q4 -25 -54 -36Z',white,null);
      path('M-54 -24 Q-9 -14 48 -22',null,mint,5);
      p.restore();path(body,null,ink,5)
    });
    const handY=373+lean*39-look*49+Math.sin(t*3)*3;
    stroke([[253,373],[298,404],[352,handY]],ink,8);
    group(352,handY,.25+lean*.27-.55*look,1,()=>{
      path('M-5 -4 Q-4 -11 3 -11 L24 -12 Q34 -11 31 -6 L13 -2 Q20 13 6 13 Q-5 11 -5 -4Z','#ffe0be',ink,4);
    });
    group(headX,headY,.049+lean*.09-look*.105,1,()=>{
      path('M-16 -64 C22 -78 68 -47 69 -7 C78 46 37 78 -6 74 C-47 74 -79 45 -77 2 Q-74 -53 -16 -64Z','#ffe0bf',ink,6);
      path('M-72 6 Q-94 -6 -86 23 Q-83 32 -70 30','#ffe0bf',ink,5);
      // Tousled hair and a sunflower-yellow watch cap.
      path('M-74 3 Q-78 -28 -59 -43 Q-38 -72 -1 -55 L47 -47 L68 -28 Q50 -25 27 -39 Q32 -24 24 -24 L0 -33 Q-21 -23 -37 -29 Q-46 -15 -65 3Z',ink,ink,3);
      path('M-83 -52 Q-96 -86 -67 -99 C-44 -116 10 -107 32 -85 Q51 -66 49 -46Z',amber,ink,5);
      path('M-53 -64 Q-62 -90 -49 -103 M-26 -61 Q-31 -91 -26 -102 M6 -60 Q9 -86 -1 -99',null,'#df9032',3.3);
      path('M-86 -66 Q-20 -74 53 -51 Q59 -39 51 -30 Q-25 -46 -87 -40 Q-95 -51 -86 -66Z',amber,ink,5);
      path('M-42 -21 Q-24 -35 -8 -22 M31 -22 Q48 -31 55 -19',null,ink,4.5);
      ellipse(-41,28,14,7,'#f89d78');ellipse(53,27,10,6,'#f89d78');
      for(const x of [-19,37]){
        if(blink)stroke([[x-6,7],[x+7,7]],ink,4);
        else ellipse(x+5,10+lean*4-look*6,5.4,8,ink)
      }
      path('M14 12 L19 18 L12 20',null,'#aa6c54',3.5);
      if(excited>.4)path('M-1 36 Q14 45 33 32 Q26 63 8 53 Q4 52 -1 36Z',ink);
      else path('M0 36 Q17 49 34 32',null,ink,4);
      path('M-68 -8 L-53 -4 M12 -3 Q18 -9 21 -2',null,ink,4);
      ellipse(-20,3,32,27,null,ink,4.7);ellipse(45,1,25,25,null,ink,4.7)
    });
    if(excited)spark(337,207,15*excited,.18,amber)
  }
  function leaf(x,y,d,a,r){
    if(r<.001)return;
    group(x,y,d*a,r,()=>{
      p.scale(d,1);
      path('M0 0 C23 -67 79 -58 137 -38 Q103 39 37 18 Q12 14 0 0Z',green,ink,4.8);
      path('M6 -3 Q58 -27 129 -37 Q94 20 52 18 Q20 12 6 -3Z',mint,null);
      path('M0 0 Q41 -20 120 -34 M55 -18 L72 -36 M73 -22 L93 -8 M30 -11 L40 4',null,ink,3.4)
    });
  }
  function sun(t){
    const k=tween(t,9.65,10.42);
    group(1127,117,.05*Math.sin(2*t),k,()=>{
      for(let i=0;i<12;i++)group(0,0,i*pi/6,1,()=>stroke([[0,-58],[1,-74+4*Math.sin(i*5+t*4)]],'#ec9c29',5));
      ellipse(0,0,45,44,amber,ink,4.6);path('M-30 -4 Q-22 -30 -2 -30',null,'#ffeb9e',5)
    });
    const u=tween(t,10.33,11.6);
    if(u)for(let i=0;i<3;i++)group(0,0,0,1,()=>{
      const x=1030-18*i,y=125+26*i;
      const end=[910-8*i,169+26*i];
      p.setLineDash([13,14]);stroke([[x,y],point([x,y],end,u)],'#efb532',4.4);p.setLineDash([])
    },(1-tween(t,12.4,13.1))*.95)
  }
  function bloom(t,x,y,b){
    group(x,y,.04*Math.sin(t*2),b,()=>{
      for(let i=0;i<9;i++){
        const r=.32+.68*tween(t,13.54+i*.063,14.29+i*.063);
        group(0,0,i*2*pi/9-.13,r,()=>{
          path('M-9 -8 C-42 -47 -22 -80 2 -79 C28 -80 43 -41 9 -7Z',i%2?'#ff8963':orange,ink,4.4);
          path('M0 -57 Q-2 -43 1 -33',null,'#ffc3a4',3.8)
        })
      }
      ellipse(0,0,32,31,amber,ink,4.7);
      for(let i=0;i<12;i++)ellipse(Math.cos(i*2.4)*6*Math.sqrt(i),Math.sin(i*2.4)*6*Math.sqrt(i),2.8,2.9,'#94532d');
    });
    for(const [dx,dy,ts]of[[107,-34,14.2],[-102,20,14.34],[-71,-78,14.59],[83,68,14.8]])spark(x+dx,y+dy,13*(tween(t,ts,ts+.27)-.77*tween(t,ts+.32,ts+.85)),.3,amber)
  }
  function label(t,start,stop,x,y,str,points,accent,deg=-.06){
    const a=tween(t,start,start+.21)*(stop?1-tween(t,stop,stop+.25):1);
    const u=tween(t,start+.14,start+.74);
    if(!a)return;
    group(0,0,0,1,()=>{
      group(x,y+6*(1-a),deg,1,()=>{
        text(str,0,0,'47px PatrickHand',ink);
        const w=p.measureText(str).width;
        curve([[-1,10],[w*.63,5],[w+2,9]],u,accent,5)
      });
      if(points)arrow(points,u);
    },a)
  }
  function plant(t){
    const root=tween(t,3.48,5.57),wet=tween(t,2.73,3.6);
    const shoot=tween(t,6.40,8.56),long=tween(t,8.70,10.29),last=tween(t,12.3,13.64);
    const first=tween(t,9.69,10.95),second=tween(t,10.03,11.48);
    const headX=716+Math.sin(t*1.95)*3.4*long+last*4,headY=414-140*shoot-59*long-81*last;
    if(plan.sun)sun(t);
    if(wet&&plan.water)for(const [x,y,z]of [[861,519,1.03],[900,487,.66],[809,545,.55]])group(x,y+1.8*Math.sin(.15*x+3*t),.16,wet*z,()=>{
      path('M0 -25 Q-16 -6 -15 1 C-16 27 18 24 16 1 Q15 -6 0 -25Z',turq,ink,3.5);
      path('M-8 0 Q-11 8 -5 9',null,white,3.5)
    });
    if(root){
      const roots=[
        [[[725,410],[699,487],[806,463],[845,516]],root,10],
        [[[722,453],[705,470],[682,500],[648,493]],tween(t,4.17,5.31),6],
        [[[724,450],[750,451],[767,443],[789,454]],tween(t,4.24,5.64),5.6],
        [[[761,480],[770,495],[758,510],[736,531]],tween(t,4.72,6.14),6],
        [[[788,487],[811,464],[848,476]],tween(t,4.99,6.15),4.4],
        [[[684,489],[686,511],[669,527]],tween(t,5.48,6.83),3.3],
        [[[790,489],[802,501],[796,523]],tween(t,5.51,6.88),3.9],
        [[[743,525],[725,524],[710,540]],tween(t,6,7.39),3.3],
      ];
      // Root branches start at the growing parent, after the tip reaches the fork.
      for(const [i,parent,at] of [[1,0,.29],[2,0,.30],[3,0,.55],[4,0,.71],[5,1,.66],[6,0,.735],[7,3,.93]]){
        const [path,len]=roots[parent];roots[i][0][0]=curve(path,at,null,0);
        roots[i][1]*=tween(len,at,at+.05);
      }
      for(const [pts,u,w]of roots)curve(pts,u,'#553527',w+4.3);
      for(const [pts,u,w]of roots)curve(pts,u,'#fff2cb',w);
    }
    if(shoot){
      const stem=[[723,414],[754,358],[704,mix(389,253,shoot)],[headX,headY]];
      // Keep the shoot tip above its control points during emergence.
      stem[1][1]=mix(414,363,shoot);stem[2][1]=mix(414,286,shoot)-21*long;
      stem[1][0]=mix(723,747,shoot);stem[2][0]=mix(723,705,shoot);
      curve(stem,1,ink,18*shoot);curve(stem,1,green,10.4*shoot);
      if(shoot>.48){
        const tip=shoot*(1-tween(t,12.78,13.48));
        group(headX,headY,.13*Math.cos(3*t),tip,()=>{path('M0 2 Q-41 -6 -27 -42 Q2 -32 0 2Z',mint,ink,4);path('M1 2 Q-1 -42 39 -33 Q35 0 1 2Z',green,ink,4)});
      }
      if(first){
        leaf(720,296,-1,.8-.54*first+.04*Math.sin(3*t),first*1.03);
        leaf(716,274,1,.95-.78*second+.03*Math.sin(3*t),second*1.08)
      }
      bloom(t,headX,headY,tween(t,13.12,13.91))
    }
    group(725,411,-.42,1-.16*shoot,()=>{
      const split=tween(t,3.32,4.39)*4+shoot*6;
      if(t<3.45){
        path('M-1 -26 C-66 -36 -60 35 1 25 C56 23 58 -25 -1 -26Z','#f6c267',ink,4.2);
        path('M-35 -6 Q-32 -16 -16 -16',null,'#fff0bc',4);
        curve([[2,-25],[-22,-4],[14,-3],[-2,24]],tween(t,3.23,3.45),ink,3.8);
        return;
      }
      group(-split,0,-.05*split,1,()=>{
        path('M2 -26 Q-49 -36 -47 -1 Q-41 26 -4 25 L-10 9 L3 1 L-6 -9Z','#f6c267',ink,4.2);
        path('M-36 -7 Q-34 -16 -19 -17',null,'#fff0bc',4)
      });
      group(split,0,.032*split,1,()=>path('M2 -26 Q47 -23 43 0 Q39 28 -4 25 L-10 9 L3 1 L-6 -9Z','#ebb05b',ink,4.2))
    });
    // Contrast edge for pointers leading onto brown soil.
    const seedArrow=[[1054,388],[972,400],[873,406],[784,410]];
    const rootArrow=[[1054,493],[977,462],[904,439],[836,467]];
    for(const [pts,st] of [[seedArrow,.45],[rootArrow,4.58]])if(t>st+.14)curve(pts,unit(tween(t,st+.14,st+.74)*1.1),paper,7);
    label(t,.45,0,1077,397,'Seed',seedArrow,amber);
    label(t,4.58,0,1076,506,'Root',rootArrow,turq);
    label(t,7.39,9.64,873,263,'Shoot',[[855,251],[827,235],[792,241],[764,269]],mint);
    label(t,10.69,0,926,289,'Leaves',[[910,279],[881,287],[879,257]],mint);
    label(t,13.64,0,884,94,'Flower',[[876,100],[838,100],[808,122]],orange);
    // Small attention lines give the eye a destination before each change.
    for(const [cx,cy,st]of[[725,407,.04],[726,329,7.42],[843,515,5.42]]){
      const k=tween(t,st,st+.23)-tween(t,st+.45,st+.91);
      if(k)for(let i=0;i<3;i++)group(cx,cy,(cx>800?.65:Math.PI)+(i-1)*.46,k,()=>stroke([[55/k,0],[55/k+16,0]],cy>350?amber:darkGreen,4.4))
    }
  }
  function drawBall(){
    const {x,y,h,squash,spin}=ball;
    const base=floorY-radius;
    const title={high:'Up high',falling:'Falling',ground:'Contact',bounce:'Bounce',rolling:'Rolling',rest:'At rest'};
    // Keep the floor and reference line when the camera jumps between shots.
    path('M409 505 Q763 501 1193 505 L1188 539 Q745 535 411 540Z','#f4d6a2',ink,4);
    for(let k=0;k<32;k++)stroke([[430+23*k,531],[443+23*k,516]],'#dba76a',3);
    ellipse(x,floorY+2,52-h*.094,7,ink+'39');
    const entering=phase==='high'?0:phase==='falling'||phase==='ground'?1-h/290:1;
    p.save();p.setLineDash([6,14]);
    if(entering)stroke([[518,base-290],[518,base-290+290*entering]],darkGreen,4);
    // Trace the very same path that is used for the centre of the ball.
    for(let j=0;j<=i;j++){
      if(!['bounce','rolling'].includes(shots[j].phase))continue;
      const max=j===i?local:shots[j].length;
      const pts=Array.from({length:51},(_,k)=>{
        const v=positionBall(shots,j,k*max/50);return [v.x,v.y];
      });
      stroke(pts,darkGreen,4);
    }
    p.restore();
    if(phase==='falling'||phase==='high'){
      const progress=phase==='high'?tween(local,.2,1.04):1;
      label(local,0,0,854,286,title[phase],null,mint);
      arrow([[826,277],[731,233],[644,223+(y-171)*.83],[x+67,y]],progress);
      if(phase==='falling')arrow([[448,189],[441,280],[448,403]],tween(local,onset,onset+.4),green);
    }else{
      label(local,0,0,795,164,title[phase],null,amber);
      if(phase==='bounce'){
        const u=tween(local,.12,.56);
        arrow([[781,159],[712,147],[x+50,Math.max(173,y-146)],[x,y-67]],u);
      }else if(phase==='rolling'){
        arrow([[x-12,347],[x+72,340],[x+141,347]],tween(local,.12,.6),green);
        stroke([[x-96,y-11],[x-64,y-11]],ink,4);
        stroke([[x-121,y+7],[x-68,y+7]],ink,4);
      }else arrow([[860,186],[867,258],[x-58,282],[x,y-63]],tween(local,.12,.75));
    }
    if(squash>.006)for(const dir of [-1,1]){
      group(x+dir*47,floorY-6,0,squash*6,()=>{
        stroke([[dir*8,0],[dir*33,-11]],orange,5);
        stroke([[dir*4,-10],[dir*16,-26]],orange,5);
      });
    }
    group(x,y,0,1,()=>{
      p.scale(1/(1-squash),1-squash);
      ellipse(0,0,radius,radius,orange,ink,5);
      group(0,0,spin,1,()=>{
        path('M-30 -30 Q-4 -10 -5 3 Q-4 25 12 41 M39 -16 Q16 -27 0 -10 Q-12 11 -39 14',null,ink,3.5);
        path('M-11 -41 Q5 -35 20 -5 Q25 11 40 15',null,ink,3);
      });
      ellipse(-17,-20,10,5,'#ffffffa6',null,0,-.64);
    });
  }

  function wheel(){
    const {turn,speed}=rotation(shot,local);
    const x=717,y=329;
    const name={start:'Starting',faster:'Faster',steady:'Steady',slower:'Slower',stop:'Stopping',still:'At rest'};
    const title=speed<.01&&phase==='stop'?'At rest':name[phase];
    ellipse(x,548,197,11,'#e4e5d5');
    path('M509 548 Q727 553 928 548',null,ink,3);
    path('M703 322 L731 322 L764 537 L670 537Z','#d1e4de',ink,5);
    path('M620 531 L807 531 L817 550 L611 550 Z',green,ink,4);
    // A fixed pointer at noon and a bright spoke make rotation visible.
    group(x,y,0,1,()=>{
      ellipse(0,0,178,178,ink);
      ellipse(0,0,161,161,turq,ink,3);
      ellipse(0,0,145,145,paper,ink,5);
      for(let n=0;n<12;n++){
        group(0,0,turn+n*pi/6,1,()=>{
          stroke([[0,-143],[0,-16]],n===0?orange:ink,n===0?18:5);
          if(n===0){
            ellipse(0,-156,18,18,amber,ink,4);
            ellipse(0,-156,6.4,6.4,ink);
          }
          if(n%3===0)stroke([[0,-171],[0,-168]],white,3.5);
        });
      }
      ellipse(0,0,29,29,amber,ink,5);ellipse(0,0,10,10,ink);
      path('M-17 -217 L18 -217 L0 -190Z',orange,ink,4);
      if(speed>.1){
        const d=shot.direction;
        for(let j=0;j<2;j++){
          const a=j*pi+.39,b=a+Math.min(speed*.28,1.44);
          p.beginPath();p.arc(0,0,197,a,b);paint(null,j?green:ink,5);
          group(197*Math.cos(d===1?b:a),197*Math.sin(d===1?b:a),(d===1?b:a)+d*pi/2,1,
            ()=>path('M-12 -9 L5 0 L-12 9',null,j?green:ink,5));
        }
      }
    });
    label(local,0,0,970,242,title,null,amber);
    text('Speed',973,347,'36px PatrickHand');
    for(let k=0;k<6;k++){
      const v=speed>k*.76+.01,w=21,h=20+10*k;
      const bar=new Path2D();bar.roundRect(975+k*30,443-h,w,h,6);
      paint(v?green:paper,ink,3,bar);
    }
    if(speed<.01&&(phase==='still'||phase==='stop'))path('M1035 484 L1050 499 L1082 464',null,green,7);
  }

  function captionsForShot(){
    const cue=shot.cues.find(c=>local<c.end)??shot.cues.at(-1);
    const value=cue?.text||shot.line;
    const key=(shot.keyword||'').toLowerCase().replace(/[^a-z]/g,'');
    const clean=w=>w.toLowerCase().replace(/[^a-z]/g,'');
    const tokens=value.split(/\s+/);
    const hit=tokens.findIndex(w=>clean(w)===key);
    p.font='bold 38px DM, sans-serif';
    const width=p.measureText(value).width,scale=Math.min(1,1150/width);
    group(640,652,0,1,()=>{
      p.scale(scale,1);
      const rect=new Path2D();
      rect.roundRect(-width/2-35,-42,width+70,81,22);
      paint(ink,null,0,rect);
      let x=-width/2;
      tokens.forEach((token,j)=>{
        text(token,x,12,'bold 38px DM, sans-serif',j===hit?'#ffce51':white);
        x+=p.measureText(token+' ').width;
      });
    });
  }

  const ball=kind==='ball'?positionBall(shots,i,local):null;
  // Key poses are indexed by meaning. The cue drives the action inside
  // each interval. The last pose carries through the gap to the next shot.
  const keyframes={seed:[0,.45,3.12],root:[3.12,3.48,6.24],shoot:[6.24,6.72,9.36],
    leaves:[9.36,9.69,12.88],bloom:[12.88,13.54,16.15]};
  const [from,reveal,to]=keyframes[phase]??[i*3.2,i*3.2+.5,(i+1)*3.2];
  const key=local<onset?mix(from,reveal,unit(local/onset)):mix(reveal,to,unit((local-onset)/span));
  const t=shot.parts>1?from+((to-from)*shot.part+key-from)/shot.parts:key;
  ctx.save();
  try{
    ctx.scale(1.5,1.5);
    ctx.lineCap=ctx.lineJoin='round';
    if(style==='bw')ctx.filter='grayscale(1)';
    board();
    guide(t);
    if(kind==='seed')plant(t);
    else if(kind==='ball')drawBall();
    else wheel();
    if(captions)captionsForShot();
  }finally{ctx.restore()}
}
