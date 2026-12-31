import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync,readFileSync,copyFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {brandFiles} from './brand.mjs';
import {posters} from './art.mjs';
import {examples,pathsToExamples,exampleBody,sampleTools} from './examples.mjs';
import {templates,editorTemplate} from './templates.mjs';
import {icon as i} from './icons.mjs';
import {createCanvas} from '@napi-rs/canvas';
import qrcode from 'qrcode-generator';
import {clips,clipTargets,clipLinks} from './clips.mjs';
process.chdir(fileURLToPath(new URL('../',import.meta.url)));
const root='kit-static/', host='https://stickmankit.com', live=process.argv.includes('--public');
execFileSync(process.execPath,['preview/build.mjs','--kit']);
const write=(path,content)=>writeFileSync(root+path,content);
mkdirSync(root+'first-run',{recursive:true});
for(let n=1;n<=5;n++)copyFileSync('site/first-run/'+n+'.wav',root+'first-run/'+n+'.wav');
for(const file of ['analytics.mjs','key.mp4','kit.css','kit.mjs','logo.svg','templates.mjs','icons.mjs','stage.mjs','lessons.mjs','lesson-stage.mjs','voice-level.mjs','pages.mjs']) copyFileSync('site/'+file,root+file);
for(const {id} of examples){
 for(const ext of ['.mp4','-cover.jpg'])copyFileSync('site/'+id+ext,root+id+ext);
}
const dm='site/node_modules/@fontsource-variable/dm-sans/';
copyFileSync(dm+'files/dm-sans-latin-wght-normal.woff2',root+'dm.woff2');
copyFileSync(dm+'LICENSE',root+'dm-LICENSE.txt');
await brandFiles(root);
const boards=posters(root+'art');
copyFileSync('site/key-cover.webp',root+'art/key-cover.webp');
const editorDialog=readFileSync('preview/index.html','utf8').match(/<dialog id="editDialog"[\s\S]*?<\/dialog>/)[0];
const guide='/how-to-make-stick-figure-animation/';
const brand='<a class="brand" href="/"><img src="/logo.svg" width="46" height="46" alt="">StickmanKit</a>';
// Only enable after verifying independent delivery to the owner's mailbox.
const mail=live?'<a href="mailto:contact@stickmankit.com">contact@stickmankit.com</a>':'';
// Retire cached player and consent code when their HTML contract changes.
const asset=file=>'/'+file+'?v='+createHash('sha256').update(readFileSync(root+file)).digest('hex').slice(0,12);
// Serve just one 24 kHz mono PCM request for the selected template.
// Keep the old starter URLs working for existing tabs.
mkdirSync(root+'voices',{recursive:true});
const checksums=JSON.parse(readFileSync('site/voices/index.json','utf8'));
const tracks={};
for(const {id,lines} of templates){
 const file='voices/'+id+'.wav';
 let wav,lengths;
 if(id==='first-run'){
   const clips=lines.map((_,i)=>readFileSync(root+'first-run/'+(i+1)+'.wav'));
   lengths=clips.map(c=>(c.length-44)/2);
   wav=Buffer.concat([clips[0],...clips.slice(1).map(c=>c.subarray(44))]);
   wav.writeUInt32LE(wav.length-8,4);
   wav.writeUInt32LE(wav.length-44,40);
 }else{
   wav=readFileSync('site/'+file);
   const signature=createHash('sha256').update(lines.join('\n')).update(wav).digest('hex');
   if(signature!==checksums[id])throw Error('Check the narration against the script for '+id);
   // Each line occupies its original 0.4 s/word. The editor adds its own gaps.
   lengths=lines.map(line=>line.split(/\s+/).length*9600);
 }
 if(wav.length!==44+lengths.reduce((sum,n)=>sum+2*n,0))throw Error('Invalid audio length for '+id);
 write(file,wav);
 tracks[id]={url:asset(file),lengths};
}
const urls=[];
function page(url,title,desc,body){
 const example=examples.find(e=>e.path===url);
 const home=url==='/',error=url==='/404.html';
 const cover=example?.id||(home?editorTemplate().id:'first-run');
 const link=(path,label)=>'<a href="'+path+'" '+(path===url?'aria-current="page"':'')+'>'+label+'</a>';
 if(!error){urls.push(host+url);mkdirSync(root+url.slice(1),{recursive:true})}
 write(error?'404.html':url.slice(1)+'index.html',`<!doctype html>
<!-- StickmanKit
For creators with five lines, the first screen is their editor.
A numbered script faces a strip of frames with one shared playhead.
Ink, sunlight and hand drawn margins grow from the scarf in the film.
The same composition travels through preview and local export.
On small screens the featured lesson opens above its script. -->
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}">
${!live||error?'<meta name="robots" content="noindex,nofollow">':''}
${!error?'<link rel="canonical" href="'+host+url+'"><meta property="og:url" content="'+host+url+'">':''}
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}"><meta property="og:image" content="${host}/art/${cover}.webp">
${live&&home?'<meta name="msvalidate.01" content="43A4AF45BBD0BE5F7D4DA2720F5FF6D3">':''}
<meta property="og:type" content="website"><meta property="og:site_name" content="StickmanKit">
<meta property="og:image:width" content="768"><meta property="og:image:height" content="432"><meta name="twitter:card" content="summary_large_image">
<link rel="shortcut icon" href="/favicon.ico?v=1" type="image/x-icon">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16.png?v=1">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png?v=1">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png?v=1">
<link rel="icon" type="image/svg+xml" href="/logo.svg?v=1"><link rel="preload" href="/dm.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="${asset('kit.css')}"><script type="importmap">{"imports":{"mediabunny":"/mediabunny.mjs"${home?`,"/kit.mjs":"${asset('kit.mjs')}","/templates.mjs":"${asset('templates.mjs')}","/voice-level.mjs":"${asset('voice-level.mjs')}","/lessons.mjs":"${asset('lessons.mjs')}","/lesson-stage.mjs":"${asset('lesson-stage.mjs')}","/plan.mjs":"${asset('plan.mjs')}","/process.mjs":"${asset('process.mjs')}"`:''}}}</script></head>
<body data-kit data-clips="${clipTargets}" data-templates="${templates.map(t=>t.id).join(' ')}"><a class="skip" href="#main">Skip to content</a>
<header><div class="nav wrap">${brand}<nav>${link('/','Animation maker')}${link('/templates/','Templates')}${link(guide,'How to use')}</nav>
${home?'<button class="black" id="download" disabled>'+i('download',18)+'Export MP4</button>':example?'<a class="black" href="/?template='+example.id+'" data-example>Edit '+(example.width>example.height?'lesson':'Short')+' '+i('arrow',17)+'</a>':'<a href="/" class="black">Open maker '+i('arrow',17)+'</a>'}</div></header>
${live&&!error?`<aside class="measureChoice" id="measureChoice" aria-label="Optional analytics" hidden>
<div class="wrap"><p>Allow Google Analytics to measure visits, traffic sources, edits, sample use and video exports? Your script stays private. <a href="/privacy/">Privacy</a></p>
<button id="decline">Decline</button><button id="accept">Allow analytics</button></div></aside>`:''}
<main id="main" class="wrap">${body}</main>
<footer><div class="wrap">${brand}<nav>${link('/about/','About')}${link('/contact/','Contact')}${link('/privacy/','Privacy')}${link('/terms/','Terms')}${mail}${live&&!error?'<button hidden id="privacyChoices">Analytics choices</button><span id="choiceResult" role="status"></span>':''}</nav></div></footer>
${live&&!error?`<script type="module" src="${asset('analytics.mjs')}"></script>`:''}
${home?`<script id="voiceTracks" type="application/json">${JSON.stringify(tracks)}</script>`:''}
<script type="module" src="${home?asset('app.mjs'):asset('pages.mjs')}"></script></body></html>`);
}
const accent=s=>`<span class="marker">${s}<svg viewBox="0 0 250 18" preserveAspectRatio="none" aria-hidden="true"><path d="M4 12Q83 -2 243 8 M22 13Q120 4 230 12" fill="none" stroke="#FFD139" stroke-width="7" stroke-linecap="round"/></svg></span>`;
const doodles=`<svg class="flight" aria-hidden="true" viewBox="0 0 160 90" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-linecap="round" stroke-width="2.3"><path d="M5 67C50 99 91 50 62 39S31 95 107 43" stroke-dasharray="5 7"/><path d="M95 28L151 6 132 60 118 39Z" fill="#ffda46"/><path d="M151 6L118 39 113 53 111 35Z" fill="white"/><path d="M113 53L124 48"/></svg>
<svg class="twinkle" aria-hidden="true" viewBox="0 0 94 86" stroke="currentColor" fill="#ffd545" stroke-width="2.6" stroke-linejoin="round"><path d="M34 16Q36 45 57 46Q36 51 34 76Q30 52 10 49Q30 45 34 16Z"/><path d="M65 3Q66 19 79 20Q67 24 65 37Q62 23 51 21Q64 18 65 3Z" fill="white"/><path d="M64 64l4 7m7-15 8 2M12 26l-6-5" fill="none" stroke-linecap="round"/></svg>`;
const heading=(title,copy)=>`<section class="heading">${doodles}<h1>${title}</h1><p>${copy}</p></section>`;
function cards(items, scripts=false){
 return '<div class="cards">'+items.map(t=>{
   const seconds=Math.round(t.lines.join(' ').split(/\s+/).length/2.5+4*.32+.45);
   return `<div class="story" data-category="${t.category}">
    <a class="card" href="/?template=${t.id}"><div><img loading="lazy" width="768" height="432" src="${asset('art/'+t.id+'.webp')}" alt=""><b>${i('arrow',19)}</b></div>
    <h3>${t.title}</h3><span>${boards.has(t.id)?'Whiteboard':t.category} · ${t.ratio==='portrait'?'9:16':'16:9'} · ~${seconds}s</span></a>
    ${scripts?`<details><summary>Read script ${i('plus',15)}</summary>
      <ol>${t.lines.map(line=>'<li>'+line+'</li>').join('')}</ol>
      <a href="/?template=${t.id}">Use this script →</a></details>`:''}
   </div>`;
 }).join('')+'</div>'
}
const select=(label,id,icon,options)=>`<label>${label}<span class="select">${i(icon,18)}<select id="${id}" aria-label="${label}">${options.map(([id,t])=>'<option value="'+id+'">'+t+'</option>').join('')}</select>${i('down',16)}</span></label>`;
const question=(title,answer)=>`<details><summary>${title}${i('plus')}</summary><p>${answer}</p></details>`;
const close='<button class="square" data-close type="button" aria-label="Close">'+i('close')+'</button>';
page('/','Free Stickman Animation Maker – No Watermark | StickmanKit','Make a stick figure video from five English lines. Edit individual scenes, add captions or a voiceover and export a free MP4 with no sign-up or watermark.',
heading('Free Stickman '+accent('Animation')+' Maker','Play the example, then edit five English lines. Export a free MP4 with no sign-up or watermark.')+`
<div class="workbench featured">
<section class="panel editor">
<div class="sectionhead"><h2>${i('pen',23)}Your script</h2><button class="quiet" id="paste">${i('paste',16)}Paste script</button><button class="square" id="clear" aria-label="Clear script" title="Clear script">${i('reset',17)}</button></div>
<form id="form" inert><div class="lines">${editorTemplate().lines.map((v,j)=>`<label class="row"><span>${j+1}</span><input aria-label="Scene ${j+1} narration" type="text" placeholder="Write scene ${j+1}…" required maxlength="130" value="${v}"></label>`).join('')}</div>
<textarea id="script" hidden></textarea>
<p class="note inputHint">Use 5–19 words per line. Skip numbers and percentages.</p>
<div class="options">${select('Style','style','art',[['color','Color doodle'],['bw','Ink'],['modern','Modern'],['whiteboard','Marker']])}
${select('Voice','voiceSel','mic',[['af_heart','Heart · US'],['bf_emma','Emma · UK'],['am_michael','Michael · US'],['','No voice']])}</div>
<p class="note" id="voiceNote" hidden>New narration is generated on this device. The first download is about 90 MB. Choose No voice to skip it.</p>
<button class="yellow" id="generate" disabled>${i('spark',22)}Animate video</button>
</form>
<div class="status" role="status"><p id="message"></p><p id="sbErrors" hidden></p></div>
</section>
<section class="panel viewer">
<div class="sectionhead"><h2>${i('movie',24)}Preview</h2><span id="sbStatus" class="sr"></span>
<label class="ratio select">${i('frame',17)}<select id="ratio" aria-label="Aspect ratio"><option value="wide">16:9</option><option value="portrait">9:16</option></select>${i('down',16)}</label>
<button id="expand" class="square" title="Expand preview" aria-label="Expand preview">${i('expand',19)}</button></div>
<div id="lessonChoice" hidden><span>Lesson view</span><div role="group" aria-label="Lesson view"><button id="boardOn" aria-pressed="true">Whiteboard</button><button id="boardOff" aria-pressed="false">Classic</button></div></div>
<div class="stage"><canvas id="preview" width="1920" height="1080" aria-label="Video preview">Animated stick figure</canvas>
<button id="playStage" aria-label="Play preview" disabled>
<span id="featureCover" hidden><img src="${asset('art/'+editorTemplate().id+'.webp')}" width="768" height="432" alt=""><span id="featurePlay" hidden>${i('play',17)}Play with sound · 16s</span></span>
<span id="opening" role="status">Preparing preview…</span></button></div>
<div class="transport"><button id="playBtn" aria-label="Play" disabled>${i('play',19)}</button><span id="timeLabel">0:00 / 0:00</span><input id="scrub" type="range" min="0" max="0" step=".01" value="0" aria-label="Video position" disabled>
<button class="square" id="captions" aria-label="Captions" title="Captions" aria-pressed="true">${i('cc',21)}</button>
<button class="square" id="sound" aria-label="Preview sound" title="Mute preview" aria-pressed="true">${i('audio',20)}</button></div>
<div class="status" role="status"><p id="lessonNote"></p><p id="soundStatus"></p><p id="ttsStatus"></p><button id="skipVoice" hidden>Cancel voice generation</button></div>
<div class="hiddenTools" hidden><input id="sfxToggle" type="checkbox" checked><input id="sfxVol" value=".45"><button id="restartBtn"></button><button id="ttsBtn"></button><span id="durSource"></span><span id="metrics"></span><button id="focus"></button><button id="sample"></button></div>
<ol id="sceneList" aria-label="Play or edit scenes"></ol><p id="review" class="note" hidden></p>
<button class="black" id="mobileExport" disabled>${i('download',18)}Export MP4</button>
</section></div>
<div class="below"><span>${i('lock',15)}Your script stays in your browser</span><a href="${guide}">How to make a video ${i('arrow',16)}</a></div>
<section class="suggest"><div class="sectionhead"><h2>Start with a template</h2><a href="/templates/">View all templates ${i('arrow',19)}</a></div>
${cards(['growth','phone','key','practice'].map(id=>templates.find(t=>t.id===id)))}${pathsToExamples()}</section>
<section class="faq"><h2>Questions, answered</h2>
${question('How do I turn a script into an animation?','Watch <a href="'+asset('growth.mp4')+'">a seed grow into a flower</a> in a 16-second whiteboard animation with English narration and captions. Write five English lines with 5–19 words each. Skip numbers and percentages. Each line becomes a scene. Select Animate video to preview your changes.')}
${question('Can I make a vertical video?','Yes. Choose 9:16 above the preview. Landscape uses a wider stage and can look different. Check the framing before exporting.')}
${question('Can I download a free MP4 without a watermark?','Yes. Choose Export MP4, select 720p or 1080p and click Download MP4. You do not need an account or credits. Save your video before leaving the page. Your script stays in this browser tab.')}
${question('How are the scenes and voices made?','The editor matches your script to a library of actions and objects using rules. Five connected steps about a growing seed, bouncing ball or spinning wheel can open as a 16:9 whiteboard lesson. Switch to Classic for manual scene direction. Every template comes with English narration. Select No voice for sound effects only. For new lines or another voice, press Play to generate narration on your device. Captions use estimated word timing.')}
${question('What if my download fails?','Use a current desktop browser with H.264 and AAC encoding support. Try 720p and No voice, keep the tab open, and check the download settings in your browser.')}
</section>
<dialog id="exportDialog" aria-labelledby="outTitle"><div class="sectionhead"><h2 id="outTitle">Export MP4</h2>${close}</div><p id="exportInfo"></p>
${select('Quality','quality','frame',[['full','1080p · 30 fps'],['lite','720p · 24 fps']])}
<p class="note">Keep this tab open. MP4 needs H.264 and AAC support. If your browser blocks saving, use Download again.</p>
<button class="yellow" id="exportBtn" disabled>${i('download')}Download MP4</button><button id="exportCancelBtn" hidden>Cancel export</button>
<progress id="exportProgress" max="1" value="0" hidden></progress><p id="exportStatus" role="status"></p><a id="save" hidden>Download again</a></dialog>
<dialog id="pasteDialog" aria-labelledby="pasteTitle"><div class="sectionhead"><h2 id="pasteTitle">Paste your script</h2>${close}</div><p>Write five English lines, each with 5–19 words. Leave out numbers.</p><textarea id="batch" aria-label="Five lines" rows="8" maxlength="680"></textarea><p id="pasteError" role="alert"></p><button id="useLines" class="yellow">Use script</button></dialog>
${editorDialog}`);
// Lead the gallery with the two walk-throughs.
const featured=examples.map(e=>templates.find(t=>t.id===e.id));
const gallery=[...featured,...templates.filter(t=>!featured.includes(t))];
page('/templates/','Free Stick Figure Animation Templates | StickmanKit','Browse '+templates.length+' free stick figure templates for lessons, Shorts and stories. Read each script, edit a scene and download a watermark-free MP4 without signing up.',
heading('Stick Figure '+accent('Templates'),'Choose from '+templates.length+' five-scene scripts. Each includes English narration. Select a picture to edit the story and export a free MP4.')+
pathsToExamples()+
'<div class="filters" role="group" aria-label="Filter templates">'+['All','Education','Productivity','Motivation','Storytelling'].map(a=>'<button aria-pressed="'+(a==='All')+'">'+a+'</button>').join('')+'</div>'+cards(gallery,true)+
'<section class="faq"><h2>Using a stick figure animation template</h2>'+
question('Which template works for a lesson or a short story?','For a narrated whiteboard lesson, try a <a href="/?template=bounce">bouncing ball</a> or a <a href="/?template=wheel">spinning wheel</a>. For a 16:9 lesson, <a href="/stick-figure-explainer-video/">watch a seed grow</a> and try changing the third line. For a 9:16 Short, <a href="/stick-figure-animation-for-youtube-shorts/">watch two friends share a phone</a> and write a new ending. The <a href="/how-to-make-stick-figure-animation/">spare key tutorial</a> shows how to edit a scene and add narration.')+
question('What can I edit and download?','Each template opens with five editable lines and English narration. Choose No voice for sound effects only. Change the script, adjust a shot with the pencil, then export your own MP4 without an account or watermark. You can also download the finished sample videos from the lesson, Shorts and tutorial pages.')+
'</section>');
for(const example of examples)page(example.path,example.title,example.description,exampleBody(example,asset(example.id+'.mp4'),asset(example.id+'-cover.jpg')));
const link='<a class="yellow" href="/?template=key#portrait">Edit this 9:16 story '+i('arrow')+'</a>';
const article=(h,main)=>`<article><h1>${h}</h1>${main}</article>`;
page(guide,'How to Make a Stick Figure Animation Without Drawing | StickmanKit','Make a short stickman video in your browser. Try a five-line sample, adjust the action, choose captions and export an MP4.',
article('How to make a stick figure animation',`
<p>Follow a spare key from a table to a friend’s bag. This short story uses an object, a handoff and a visible ending.</p>
<div class="lesson"><div class="example-film"><video controls playsinline preload="none" src="${asset('key.mp4')}" poster="/art/key-cover.webp" aria-label="The spare key, with English narration and embedded subtitles"></video><button class="black" id="playExample">${i('play',16)}Play example · 12s</button>
${sampleTools('key',404,720,asset('key.mp4'))}</div><div>
<h2>Write one action per line</h2><p>Use five short English sentences. Each needs 5–19 words and up to 130 characters. Skip numbers. Name the object when it changes hands.</p>
<blockquote>${templates.find(t=>t.id==='key').lines.join('<br>')}</blockquote>${link}
<p class="sample-note">Opens in portrait with Heart · US narration. Press Play to hear it.</p></div></div>
<h2>Preview the five scenes</h2><p>The example opens ready to play. After you change the wording, choose Animate video. Click a thumbnail to play that scene. Check that the key stays with the right person.</p>
<h2>Change a shot</h2><p>Choose the pencil on the second frame. Change its heading to “A spare key” and save. Scene edits keep the other shots intact. Some linked objects and poses are locked to preserve the handoff. To change the story itself, edit the main script and animate again.</p>
<h2>Choose a format and voice</h2><p>To match the sample, choose 9:16, Color doodle and Heart · US. Choose 16:9 for a landscape video. CC turns captions on or off. Choose a voice and press Play or Animate video. Every template includes Heart narration. New lines or a different voice may need a one-time download of about 90 MB. The speaker mutes both voice and effects in the preview only. Choose No voice to export with sound effects alone.</p>
<h2>Save the MP4</h2><p>Choose Export MP4 and a quality setting, then Download MP4. On slower devices try 720p. Keep this tab open until your download finishes. A current desktop browser with H.264 and AAC encoding is required.</p>
<p><a href="/templates/">Browse more scripts →</a></p>${pathsToExamples()}`));
page('/about/','About StickmanKit','Learn how StickmanKit turns five sentences into an editable stick figure animation.',article('About StickmanKit',`<p>Jazfox maintains StickmanKit, a free browser editor for teachers, short video creators and anyone with a small story to tell.</p><p>Five lines become five scenes. A rule-based director matches words to actions, settings and objects. You can change a scene or start again with a different script. It works best with everyday actions you can see.</p><p>Preview and video encoding happen on your device. Optional voiceover uses Kokoro. There is no account or cloud project library.</p><a class="yellow" href="/templates/">Explore templates ${i('arrow')}</a>`));
page('/contact/','Feedback & support | StickmanKit','Prepare a private issue summary for StickmanKit and learn what to try when a video fails.',article('Feedback & support',`<p>For a failed export, try 720p with No voice in a current desktop browser. For an unexpected action, describe which scene needs work.</p><h2>Prepare a feedback note</h2><p>${mail?'Email '+mail+' for help or corrections. Copy the summary below and paste it into your email app.':'Create a local note to keep or share. Email support is not available yet.'} Nothing is sent automatically. Leave out private scripts and personal information.</p>
<label>Where did it happen?<select id="area"><option>Script</option><option>Preview</option><option>Voice</option><option>MP4 download</option><option>Other</option></select></label>
<label>What were you trying to do?<textarea rows="2" id="expected" placeholder="For example, move the key in the third scene"></textarea></label>
<label>What happened?<textarea rows="3" id="feedback" placeholder="Describe the result or the error you saw"></textarea></label>
<pre id="summary" aria-live="polite" hidden></pre><button class="yellow" id="copy">Copy feedback</button><p id="copied" role="status"></p>`));
page('/privacy/','Privacy | StickmanKit','Learn how scripts, optional narration, site requests and video downloads work in your browser.',article('Privacy',`<h2>Scripts and videos</h2><p>Scripts, scene edits, generated audio and video frames are processed in this tab. The editor does not send your text or generated video to a server. Refreshing or leaving can discard your work. Exported files stay wherever you save them.</p><h2>Network requests</h2><p>Your browser requests this site’s files from the host. The original template voices load from this site. If you play or animate new text with narration or use a different voice, the speech engine may also download model, voice and runtime files from Hugging Face and content delivery networks. They can receive request details such as your IP address and browser type. Your browser may cache these files. You can skip those requests by using No voice.</p><h2>Feedback and measurement</h2><p>There is no sign-in or advertising. The editor keeps timing information in memory during the session.</p><p>On the main site, Google Analytics loads only if you choose Allow analytics. It uses cookies to count visits, template choices, sample plays, sample download clicks, editor previews and MP4 files ready for download. A click or export does not confirm a saved file. After you choose a template, this tab carries its public ID and the previous site section to the editor for attribution within one minute. We discard this temporary record on arrival or withdrawal.</p><p>With your permission, your browser checks for a recognized link tag or referring site. It sends Google a fixed source label for supported search engines, ChatGPT, YouTube, TikTok, X and selected directories. It never sends the referring URL or your search terms. A shared campaign link may travel beyond its original platform.</p><p>For the X challenge, if you allow analytics we count visits from the tagged link, the first time you apply a new ending and completed exports with that ending or another new ending. Only edits that keep the first four lines count. The comparison stays in your browser. We count these actions for 30 minutes on this page.</p><p>With analytics allowed, we count visitors from tagged TikTok and YouTube Shorts links separately. If you use a dedicated link or QR code, we include its fixed public video code with the visit and any MP4 exports completed in this tab within 30 minutes. Shared profile links count only toward the platform, even if you pick a matching template. These labels identify the link used and cannot tell us which videos you actually watched. When you follow a site link in this tab, session storage passes the platform, any video code, visit time, link time and public destination to the next page for up to one minute. We discard this record on arrival or withdrawal. We send Google event names for the tagged visit and any completed exports. Google receives browser and device information and the public page path. We exclude query strings, referring URLs, scripts, filenames, video files and feedback text from these events. We keep your choice in this browser’s local storage. Choose Analytics choices in the footer and Decline to stop analytics and remove its cookies. The editor works either way.</p><p> Feedback is copied only when you request it. You choose whether to share it.${mail?' If you email support, Cloudflare routes your address and message to our Gmail inbox so we can respond.':''}</p><a href="/contact/">Feedback & support</a>`));
page('/terms/','Terms of use | StickmanKit','Read the terms of use for the free StickmanKit browser editor.',article('Terms of use',`<p>Use the editor with material you have the right to use. You are responsible for the text you enter and for reviewing the video before sharing it. Do not use it to impersonate, harm or mislead others.</p><p>The editor is provided free of charge. Visuals and speech may be inaccurate. Performance and export support depend on your device. Save a copy of your video before leaving.</p><h2>Credits</h2><p>Includes <a href="/kokoro-LICENSE.txt">Kokoro JS</a>, <a href="/mediabunny-LICENSE.txt">Mediabunny</a>, <a href="/dm-LICENSE.txt">DM Sans</a>, <a href="/patrick-hand-LICENSE.txt">Patrick Hand</a>, <a href="/caveat-LICENSE.txt">Caveat</a> and <a href="/noto-sans-LICENSE.txt">Noto Sans</a>.</p>`));
page('/404.html','Page not found | StickmanKit','Return to the animation maker.',article('Page not found','<p>This page is missing.</p><a href="/" class="yellow">Open the maker</a>'));
write('sitemap.xml','<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(url=>'<url><loc>'+url+'</loc></url>').join('')+'</urlset>');
// Cross-host 301s are managed by the account bulk list stickmankit_to_apex.
if(live){
 write('robots.txt','User-agent: GPTBot\nDisallow: /\n\nUser-agent: *\nAllow: /\nSitemap: '+host+'/sitemap.xml\n');
 write('_headers',readFileSync(root+'_headers','utf8').replace('  X-Robots-Tag: noindex, nofollow\n',''));
}

// Pages serves these redirects and images directly. QR codes contain the short
// HTTPS address, never a visitor identifier or a URL from the editor.
if(clips.some(c=>c.template&&!templates.some(t=>t.id===c.template)))throw Error('Unknown clip target');
if(new Set(clips.map(c=>c.id)).size!==clips.length||new Set(clipLinks.map(l=>l.code)).size!==clipLinks.length)
  throw Error('Duplicate video code');
mkdirSync(root+'qr',{recursive:true});
const redirects=[];
for(const {code,target} of clipLinks){
  for(const slash of ['','/'])redirects.push('/'+code+slash+' '+target+' 302');
  const qr=qrcode(0,'Q');
  qr.addData(host+'/'+code);
  qr.make();
  const n=qr.getModuleCount(),unit=20,size=(n+8)*unit;
  const canvas=createCanvas(size,size),ctx=canvas.getContext('2d');
  ctx.fillStyle='white';ctx.fillRect(0,0,size,size);
  ctx.fillStyle='black';
  for(let y=0;y<n;y++)for(let x=0;x<n;x++)
    if(qr.isDark(y,x))ctx.fillRect((x+4)*unit,(y+4)*unit,unit,unit);
  write('qr/'+code+'.png',canvas.toBuffer('image/png'));
}
write('_redirects',redirects.join('\n')+'\n');
if(live)write('_headers',readFileSync(root+'_headers','utf8')+'\n/qr/*\n  X-Robots-Tag: noindex, nofollow\n');
