// Landscape passes world coordinates to the same rig and prop renderer as portrait.
// Art is in 1920 × 1080 units and reused for previews, thumbnails and MP4.
const ink='#202226', white='#fffefa', tau=Math.PI*2;
function paint(c){
  c.lineJoin=c.lineCap='round';
  const finish=(fill,line,w)=>{if(fill){c.fillStyle=fill;c.fill()}if(line){c.lineWidth=w;c.strokeStyle=line;c.stroke()}};
  function dot(x,y,r,h,fill,line=null,w=5,angle=0){
    c.beginPath();c.ellipse(x,y,r,h,angle,0,tau);finish(fill,line,w);
  }
  function path(d,fill,line=ink,w=6){
    const p=new Path2D(d);
    if(fill){c.fillStyle=fill;c.fill(p)}
    if(line){c.strokeStyle=line;c.lineWidth=w;c.stroke(p)}
  }
  function line(a,b,w,color=ink){c.beginPath();c.moveTo(a.x,a.y);c.lineTo(b.x,b.y);finish(null,color,w)}
  return {path,dot,line};
}
function park(c,t){
  const {path,dot,line}=paint(c);
  const sky=c.createLinearGradient(0,0,0,700);
  sky.addColorStop(0,'#aee2fc');sky.addColorStop(1,'#f5fbec');
  c.fillStyle=sky;c.fillRect(0,0,1920,1080);
  const cloud=(x,y,s)=>{
    c.save();c.translate(x+t*6,y);c.scale(s,s);
    path('M-175 22 Q-192 -27 -119 -33 C-110 -105 -32 -126 9 -66 Q87 -106 114 -25 Q181 -26 172 14 Q53 22 -175 22Z',white,'#364951',5);
    path('M-85 51 L-18 51 M7 50L20 50',null,'#52656b',5);c.restore()
  };
  const sun='#ffda44';
  dot(1547,202,94,96,sun,ink,7);
  for(let i=0;i<12;i++){
    const a=i*tau/12+.08+t*.025,ray=r=>({x:1547+Math.cos(a)*r,y:202+Math.sin(a)*r});
    line(ray(126),ray(i%2?151:164),8);
  }
  cloud(379,207,.92);cloud(1275,321,.63);cloud(1892,142,.69);cloud(68,359,.52);
  path('M620 313q24 -11 45 16q8 -31 38 -32 M716 253q23 -5 35 12q12 -23 30 -23',null,'#34464c',7);
  path('M-40 580 Q355 336 940 650 Q1400 314 1960 514 V940 H-40Z','#abdabc','#496d62',5);
  path('M-10 566 Q495 452 1080 694 Q1538 434 1935 634 V925 H-10Z','#94ce83','#395f4c',6);
  path('M-10 694 Q419 531 1038 673 T1930 676V1085H-10Z','#c9e989','#415635',7);
  path('M-20 917 C426 713 1123 849 1930 636 V1090H-20Z','#b1dc73','#649244',5);
  path('M-20 786 Q425 783 910 806 T1930 752V933 Q1130 891 640 926 T-20 964Z','#f9e4ab','#614d35',5);
  path('M-10 795 Q430 792 915 815 T1930 761',null,'#fff2c8',13);
  function tree(x,y,s){
    c.save();c.translate(x,y);c.scale(s,s);
    dot(3,6,107,15,'#91bf61');
    path('M-14 0L-15 -168H19L15 1Z','#cd905b',ink,8);
    path('M0 -105C-104 -74 -216 -146 -150 -270 Q-188 -359 -96 -400C-75 -528 94 -523 105 -389Q188 -346 145 -256C204 -141 107 -66 0 -105Z','#74bc6a',ink,9);
    path('M-149 -182Q-54 -115 22 -181Q123 -155 146 -268Q192 -150 103 -117Q81 -97 4 -110Q-84 -84 -149 -182','#59a765',null);
    path('M-67 -399q35 -56 89 -36M-110 -321l7 -14',null,'#c3e88e',17);
    path('M0 -65 Q-5 -219 0 -315M0 -177L-78 -242M-1 -212L70 -275',null,ink,8);c.restore()
  }
  tree(105,777,1.04);tree(327,743,.57);tree(1704,719,.74);tree(1904,725,1.13);
  function bush(x,y,s){
    c.save();c.translate(x,y);c.scale(s,s);
    path('M-132 5Q-157 -73 -87 -70C-80 -158 40 -140 42 -79Q112 -98 116 -29Q175 -32 166 10Z','#75bf67',ink,7);
    path('M-65 -32l-14 -13M-21 -47l6 -16M68 -36l15 -10',null,'#3e7948',7);c.restore()
  }
  bush(0,785,.79);bush(477,739,.54);bush(1516,712,.58);bush(1883,758,1.02);
  for(let i=0;i<64;i++){
    const x=i*137%1900,y=i%2?952+i*73%135:684+i*41%90;
    if(x>724&&x<1195)continue;
    c.save();c.translate(x,y);
    if(i%3)path('M-10 1l-9 -13 M0 1l5 -18 M11 1l11 -9',null,'#659f49',4);
    else dot(0,0,11,5,'#f6fbba');c.restore();
  }
  for(const [x,y,s]of [[85,1050,1.55],[203,1000,.85],[452,746,.55],[1642,1023,1.25],[1784,1050,1.65],[1398,772,.66],[358,1025,.66]]){
    const dx=Math.sin(t*3+x)*5*s;
    c.save();c.translate(x,y);c.scale(s,s);
    path('M0 4Q-3 -33 '+dx+' -58 M0 -19q-35 -3 -29 -15Q-7 -39 0 -19', '#388757','#2b5838',4);
    for(let n=0;n<5;n++)dot(dx+14*Math.sin(n*tau/5),-57+14*Math.cos(n*tau/5),11,11,white,'#3e5637',2);
    dot(dx,-57,10,10,'#ffcf33','#4f4a21',3);c.restore()
  }
  for(let i=0;i<21;i++)dot((121*i)%1900,843+Math.sin(4*i)*34,9+i%3*5,3,'#dfbd81');
}
function room(c,s,theme){
  const {path,dot}=paint(c),color=theme.id==='color',modern=theme.id==='modern';
  const fill=x=>color?x:theme.bg, outline=theme.ink;
  c.fillStyle=color?({office:'#e3e6ff',gym:'#fce4cc',kitchen:'#ffead4',plain:'#ffefbf',street:'#d6ebfb',classroom:'#dff1ea'}[s.background]||'#e1f1f0'):theme.bg;
  c.fillRect(0,0,1920,1080);
  c.fillStyle=color?'#f5d6ab':modern?'#e6dfcf':'#f5f5f5';c.fillRect(0,803,1920,277);
  path('M-10 802H1940',null,outline,6);
  if(s.background==='plain'||s.diagram)return;
  if(s.background==='street'){
    for(const x of [36,330,1480,1730]){
      c.save();c.translate(x,800);c.scale(.7,1);
      path('M0 0V-485H240V0Z',fill('#fce9b4'),outline,7);
      for(let y=-410;y<-40;y+=115)for(const n of [40,145]){
        c.fillStyle=fill('#9ec6dc');c.fillRect(n,y,60,62);c.lineWidth=5;c.strokeRect(n,y,60,62)
      }c.restore();
    }return
  }
  path('M95 178H495V531H95Z',fill(white),outline,8);
  path('M116 199H474V510H116Z',fill('#b8e6fd'),outline,5);
  dot(377,274,43,43,fill('#ffdb52'),outline);
  path('M117 454 Q209 386 322 460Q400 410 474 436V510H117Z',fill('#9bcd7c'),outline,5);
  path('M294 193V512 M115 351H474',null,outline,8);
  path('M1450 455H1790V480H1450Z',fill('#ae744d'),outline,8);
  for(let i=0;i<4;i++){
    const x=1482+53*i,y=290+(i%3)*26;
    c.fillStyle=fill(['#ffcc47','#f48e68','#a8d5ee','#95c682'][i]);c.fillRect(x,y,49,450-y);c.lineWidth=6;c.strokeRect(x,y,49,450-y);c.fillStyle=outline;c.fillRect(x+10,y+22,30,7)
  }
  path('M217 688L243 840H390L416 688Z',fill('#e98559'),outline,8);
  path('M315 688Q250 560 353 573Q399 582 315 688Q411 537 463 605Q477 657 315 688Q148 671 165 590Q192 533 315 688',fill('#78c57f'),outline,8)
}
const simple=prep=>!prep.scene.diagram&&!prep.scene.props?.length&&prep.chars.length===1&&!prep.occupied.size;
const sideBySide=s=>['sequence','change'].includes(s.diagram?.type)&&s.characters.length===1&&!s.props?.length;
export const wideStage={
  placeDiagram(prep,el){
    if(!sideBySide(prep.scene))return;
    // The host points from the left. Keep each step of the process at the same scale.
    el.x=1230;el.y=1125;
  },
  world(c,prep,theme,t){
    const s=prep.scene;
    if(s.background==='park'){
      c.save();
      if(theme.id!=='color')c.filter=theme.id==='bw'?'grayscale(1) brightness(1.13)':'saturate(.48) sepia(.15)';
      park(c,t);
      c.restore();
    }else room(c,s,theme);
    if(sideBySide(s))return c.translate(0,857-1520);
    const scale=s.diagram? .51 : simple(prep)?1.02:.85;
    c.translate(960,857);c.scale(scale,scale);c.translate(-540,-1520)
  },
  actor(c,prep,ch,{J,root},theme,t){
    if(theme.id!=='color'||!simple(prep)||prep.scene.background!=='park')return false;
    const {path,dot,line}=paint(c);
    const isWave=ch.actions[0].action==='wave',x=J.neck.x,y=J.neck.y;
    dot(root.x,1529,161,17,'rgba(96,78,52,.22)');
    c.save();c.translate(x,y);
    const d=14*Math.sin(t*4);
    path('M-24 8 Q-95 '+(d-27)+' -138 14 T-255 '+(d+19)+' L-231 '+(d+51)+' L-265 '+(d+82)+' Q-180 110 -121 62 T-15 63Z','#ffce26',ink,11);
    path('M-201 48Q-183 59 -150 37',null,'#fff09b',7);c.restore();
    for(const [side,sign] of [['L',-1],['R',1]]){
      let knee=J['knee'+side],foot=J['foot'+side],elbow=J['elbow'+side],hand=J['hand'+side];
      if(isWave){
        knee={x:J.hip.x+sign*43,y:J.hip.y+123};foot={x:J.hip.x+sign*78,y:1512};
        if(sign===1){
          elbow={x:x+141,y:y+16};hand={x:elbow.x+42+44*Math.sin(t*7),y:elbow.y-135+10*Math.sin(t*7)};
          c.save();c.translate(hand.x,hand.y);path('M36 -26q22 -8 32 -39 M51 0q31 -3 55 -48',null,ink,9);c.restore()
        }else{elbow={x:x-91,y:y+95};hand={x:x-108,y:y+200}}
      }
      line(J.hip,knee,24);line(knee,foot,24);
      dot(foot.x+(isWave?sign:1)*15,foot.y+4,33,15,ink,null,0,-sign*.1);
      line({x,y:y+54},elbow,22);line(elbow,hand,22);dot(hand.x,hand.y,15,16,ink);
    }
    line(J.hip,J.neck,27);
    c.save();c.translate(x,y);
    path('M-41 5Q5 -5 42 5Q66 26 41 55Q-4 72 -46 49Q-60 32 -41 5Z','#ffd333',ink,11);
    c.restore();
    c.save();c.translate(J.head.x,J.head.y-10);c.rotate(isWave?-.11+.023*Math.sin(t*4):.075*Math.sin(t*5));
    dot(0,0,115,113,white,ink,15);
    const blink=t%2.65>2.51;
    for(const a of [-1,1]){
      dot(12+38*a,-12,9,blink?3:16,ink);dot(10+72*a,20,15,8,'#ffb59f')
    }
    path('M-19 26 Q9 72 49 23',null,ink,10);
    c.restore();return true;
  },
  overlay(c,scene,theme,t,cue){
    c.textAlign='center';c.textBaseline='middle';
    if(scene.text?.content){
      c.font='bold 65px '+theme.fontDisplay;c.fillStyle=ink;c.fillText(scene.text.content,960,85,1360);
    }
    if(cue){
      c.font='50px NotoSansBold';
      const w=Math.min(1650,c.measureText(cue.text).width+89);
      c.beginPath();c.roundRect(960-w/2,930,w,98,25);c.fillStyle='rgba(22,24,27,.89)';c.fill();
      c.fillStyle='white';c.fillText(cue.text,960,977,w-76)
    }
  }
};
