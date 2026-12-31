// Heart narration follows the original captioned cuts, 0.4 s per word plus the scene gap.
import {templates} from './templates.mjs';
import {icon} from './icons.mjs';
import {statSync} from 'node:fs';

export function sampleTools(id,width,height,url){
 const size=statSync(new URL('./'+id+'.mp4',import.meta.url)).size;
 const mb=(size/1e6).toFixed(size<1e6?2:1);
 const info=(id==='key'?'12':'16')+' seconds · Heart narration';
 return `<div class="sample-tools">
  <div>${width} × ${height} · ${info} · English captions</div>
  <a download="stickmankit-${id}.mp4" href="${url}">Download sample MP4 · ${mb} MB</a>
  <button class="quiet" id="sampleUnmute" hidden>Turn on sound</button>
  <div class="sample-error" role="status" hidden></div>
 </div>`;
}

export const examples=[
 {
  id:'growth', path:'/stick-figure-explainer-video/', label:'Stick figure explainer video',
  title:'Stick Figure Explainer Video Maker for Lessons | StickmanKit',
  description:'Watch a seed grow in five scenes. Edit the English script, check each stage and export a captioned 16:9 MP4 for free without an account.',
  heading:'Make a stick figure explainer video', subject:'From seed to flower',
  intro:'Turn five English lines into a 16:9 whiteboard lesson with English narration and captions. Watch the seed sprout, then edit line three to show a different step. Export a free MP4 without signing up or adding a watermark.',
  action:'Edit this 16:9 lesson', width:1280, height:720,
  alt:'A stick figure points to a seed as it grows roots, a shoot, leaves and a flower.',
  how:'How to show a process in five scenes',
  steps:[
   ['Pick a starting point','Begin with something your audience can see. Here the seed sits under the soil. Pause after the root appears and ask what will break the surface next.'],
   ['Change one thing at a time','Try changing the third line to “A green shoot pushes through the soil.” Select Animate video, then compare scenes two and three. The root should stay below the soil.'],
   ['Check the result','The final flower gives the class an ending they can recognize. Compare Whiteboard and Classic in the editor. Custom actions or props switch the lesson to Classic. Leave captions on for silent viewing.']
  ],
  faq:['Can I show the lesson without sound?','Yes. Mute the player to follow the English captions. Pause after the root appears and ask the class what comes next. Select line three to reveal the shoot.'],
  question:'Can I explain a different topic?',
  answer:'Try the whiteboard lessons on <a href="/?template=bounce">a bouncing ball</a> and <a href="/?template=wheel">a wheel slowing down</a>. For everyday scenes, try <a href="/?template=bus">setting aside bus fare</a> to show a budgeting habit, or <a href="/?template=recall">closing a book to practice recall</a>. The editor uses a library of actions and objects. Check each shot, especially if you describe an abstract idea or a specialized diagram.'
 },
 {
  id:'phone', path:'/stick-figure-animation-for-youtube-shorts/', label:'Stick figure animation for YouTube Shorts',
  title:'Stick Figure Animation for YouTube Shorts | StickmanKit',
  description:'Make a 9:16 stick figure Short without drawing. Edit a scene, add English narration and captions, then download a free MP4 with no sign-up or watermark.',
  heading:'Make a stick figure animation for YouTube Shorts', subject:'So much for directions',
  intro:'Make a 9:16 Short from five English lines. Watch the phone go dark in scene four, then write a new ending. Preview the English narration and captions, then export a free MP4.',
  action:'Edit this 9:16 Short', width:720, height:1280,
  alt:'Two friends pass a phone back and forth. The screen goes dark while the friend in green holds it.',
  how:'How to keep a two-person story clear',
  steps:[
   ['Give the object an owner','Watch the second shot. The person in blue hands over the phone. In the fourth line, “Your friend watches” tells the editor who still has it when the screen goes dark.'],
   ['Write a new ending','Try “Your friend hands the phone back and asks for a paper map.” in scene five. Select Animate video, then play the last two scenes to check the handoff.'],
   ['Check the vertical frame','Keep 9:16 selected. Use the pencil to adjust a shot, then play the last two scenes with captions on. Download the MP4 and upload it to YouTube yourself. StickmanKit does not post to your channel.']
  ],
  faq:['Can I make a vertical video without an account or watermark?','Yes. Open this story in 9:16 and edit one line. Choose Animate video, then export a free 720 × 1280 MP4. Upload it to YouTube from your own account.'],
  question:'Can I change the voice or aspect ratio?',
  answer:'Choose a different English voice and press Play. Voice timing can change the length of the video. You can also switch to 16:9 above the preview for a wider scene. Check the framing again before saving.'
 }
];
export function pathsToExamples(){
 return '<div class="example-links">'+examples.map(({label,path,width,height})=>
  `<a href="${path}"><span>${width>height?'16:9':'9:16'}</span>${label} ${icon('arrow',17)}</a>`).join('')+'</div>';
}
export function exampleBody(e,url,poster){
 const {lines}=templates.find(t=>t.id===e.id);
 let time=0;
 const list=lines.map((line,index)=>{
   const start=time;
   time+=line.split(' ').length*.4+.32;
   return `<li><button data-start="${start.toFixed(2)}"><b>${index+1}</b>${line}</button></li>`;
 }).join('');
 const vertical=e.height>e.width;
 return `<div class="demo${vertical?' tall':''}">
  <div class="demo-title"><h1>${e.heading}</h1><p>${e.intro}</p></div>
  <figure>
   <video controls playsinline preload="none" width="${e.width}" height="${e.height}" src="${url}" poster="${poster}" aria-label="${e.alt}"></video>
   <figcaption><button class="black" id="playExample">${icon('play',16)}Play with sound</button>${sampleTools(e.id,e.width,e.height,url)}</figcaption>
  </figure>
  <section class="script-sheet"><h2>${e.subject}</h2>
   <p>Select a line to play from that scene.</p>
   <ol>${list}</ol>
   <a href="/?template=${e.id}" class="yellow" data-example>${e.action} ${icon('arrow',18)}</a>
   <small>Free MP4 · No sign-up · No watermark</small>
  </section>
 </div>
 <article class="walkthrough">
  <h2>${e.how}</h2>
  ${e.steps.map(([label,copy])=>`<h3>${label}</h3><p>${copy}</p>`).join('')}
  <h2>${e.faq[0]}</h2><p>${e.faq[1]}</p>
  <h2>${e.question}</h2><p>${e.answer}</p>
  <h2>How do I save my video?</h2>
  <p>Use five English lines of 5–19 words each, up to 130 characters per line. Skip digits and percentages. The original voice is included. Narrating new lines or switching voices may require a one-time download of about 90 MB. Choose No voice for sound effects only. After editing, select Animate video, then Export MP4 and Download MP4. Start with 720p (${e.width} × ${e.height}) on a desktop browser with H.264 and AAC encoding. Keep the tab open until the file saves.</p>
  <p>Your script stays in your browser. Save your video before leaving the page. For more help, see the <a href="/how-to-make-stick-figure-animation/">editing guide</a> or <a href="/templates/">browse all templates</a>.</p>
 </article>`;
}
