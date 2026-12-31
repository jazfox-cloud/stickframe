// Basic consent mode. Never forward editor state, location.search, download names or form values.
const id='G-XSN4S4GN5M',origin='https://stickmankit.com',key='sk-analytics-v1';
const paths=['/','/templates/','/stick-figure-explainer-video/','/stick-figure-animation-for-youtube-shorts/','/how-to-make-stick-figure-animation/','/privacy/','/about/','/terms/','/contact/'];
// A previous 'allow' did not cover source recognition. Keep existing refusals.
const grant='allow-v2';
const ads={ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied'};
const canonical=document.querySelector('link[rel=canonical]')?.href;
const path=location.pathname;
const prompt=document.getElementById('measureChoice');
const manage=document.getElementById('privacyChoices');
if(prompt&&manage&&location.origin===origin&&paths.includes(path)&&canonical===origin+path&&window.self===window.top){
  let loaded=false,enabled=false;
  window.dataLayer=window.dataLayer||[];
  function gtag(){window.dataLayer.push(arguments)}
  window.gtag=gtag;
  gtag('consent','default',{...ads,analytics_storage:'denied'});
  const page={page_location:canonical,page_referrer:'',page_title:document.title};
  const ids=new Set((document.body.dataset.templates||'').split(' '));
  // Only the site's registered clip IDs may reach analytics. The selected
  // template is a separate dimension and may change after the initial click.
  const clipTargets=new Map((document.body.dataset.clips||'').split(' ').filter(Boolean).map(pair=>pair.split(':')));
  const sources=new Map([['/','maker'],['/templates/','gallery'],['/how-to-make-stick-figure-animation/','guide'],
    ['/stick-figure-explainer-video/','lesson'],['/stick-figure-animation-for-youtube-shorts/','short']]);
  const handoff='sk-next-template',videoHandoff='sk-next-shorts';
  const platforms=new Map([
    ['youtube',{name:'stickmankit_shorts',visit:'yt_shorts_visit',ready:'yt_shorts_export_ready'}],
    ['tiktok',{name:'stickmankit_tiktok',visit:'tiktok_visit',ready:'tiktok_export_ready'}]
  ]);
  const navigationLimit=60_000,campaignWindow=30*60_000;
  let entry={},video=null,challengeAt=0,endingCounted=false;
  function template(href){
    const id=/^\/\?template=([a-z-]+)(?:#portrait)?$/.exec(href)?.[1];
    return ids.has(id)?id:null;
  }
  function forget(name){
    try{sessionStorage.removeItem(name)}catch{}
  }
  // One tab, one internal link at a time. Never store a raw query or referrer.
  function recent(at,limit){
    const age=Date.now()-at;
    return Number.isSafeInteger(at)&&at>0&&age>=0&&age<limit;
  }
  // Never report arbitrary hostnames, paths or tag values. A referring site
  // is only a signal: a visit from google.com need not be an organic search.
  const referrals=new Map([
    ['google.com','google.com'],['www.google.com','google.com'],
    ['bing.com','bing.com'],['www.bing.com','bing.com'],['duckduckgo.com','duckduckgo.com'],
    ['chatgpt.com','chatgpt.com'],['chat.openai.com','chatgpt.com'],
    ['youtube.com','youtube.com'],['www.youtube.com','youtube.com'],['m.youtube.com','youtube.com'],
    ['tiktok.com','tiktok.com'],['www.tiktok.com','tiktok.com'],['m.tiktok.com','tiktok.com'],
    ['x.com','x.com'],['t.co','x.com'],['develif.com','develif.com'],['launchfree.io','launchfree.io']
  ]);
  function campaign(source,medium,name){
    return {campaign_source:source,campaign_medium:medium,campaign_name:name};
  }
  function landingCampaign(){
    const query=new URLSearchParams(location.search);
    const keys=[...query.keys()];
    if(keys.some(k=>/^(gclid|dclid|gbraid|wbraid|msclkid|ttclid)$/i.test(k)))return;
    if(keys.some(k=>/^(challenge|template)$/i.test(k)&&k!==k.toLowerCase()))return;
    const utm=keys.filter(k=>/^utm_/i.test(k));
    if(query.has('challenge')){
      if(!utm.length&&path==='/'&&query.getAll('template').length===1&&query.get('template')==='phone'&&
         query.getAll('challenge').length===1&&query.get('challenge')==='x5'){
        challengeAt=Date.now();
        return campaign('x','organic_social','stickmankit_line5');
      }
      return;
    }
    if(utm.length){
      const one=k=>query.getAll('utm_'+k).length===1?query.get('utm_'+k):null;
      const content=one('content');
      const profile=content==='channel_profile';
      const templates=query.getAll('template');
      const clip=clipTargets.has(content)&&(!templates.length||
        (templates.length===1&&ids.has(templates[0])&&clipTargets.get(content)===templates[0]));
      const source=one('source'),platform=platforms.get(source);
      if(utm.length===4&&platform&&one('medium')==='organic_social'&&
        one('campaign')===platform.name&&(profile||clip)){
        video={source,start:Date.now(),code:profile?'profile':content};
        return campaign(source,'organic_social',platform.name);
      }
      if(utm.length===1&&one('source')==='chatgpt.com')
        return campaign('chatgpt.com','referral','chatgpt_link');
      return;
    }
    try{
      const raw=document.referrer;
      if(raw){
        const ref=new URL(raw);
        if(ref.origin!==origin){
          const label=referrals.get(ref.hostname);
          if(label&&ref.protocol==='https:'&&!ref.username&&!ref.password&&!ref.port)
            return campaign(label,'referral','recognized_referrer');
          return;
        }
      }
    }catch{return}
    // Only an untagged internal hop may inherit the previous page's context.
    consume();
  }
  function consume(){
    try{
      const pending=sessionStorage.getItem(videoHandoff);
      if(pending){
        const record=JSON.parse(pending);
        // Previous pages only handed off YouTube. New records put the platform
        // first so an old editor cannot treat a TikTok visit as a Shorts visit.
        if(Array.isArray(record)){
          if(record.length===3)record.unshift('youtube');
          const [source,start,to,click,code]=record;
          const valid=record.length===4||(record.length===5&&(code==='profile'||clipTargets.has(code)));
          if(valid&&platforms.has(source)&&to===path+location.search&&click>=start&&
            recent(click,navigationLimit)&&recent(start,campaignWindow))video={source,start,code};
        }
      }
    }catch{}
    try{
      const value=sessionStorage.getItem(handoff);
      if(!value||path!=='/')return;
      const [from,id,at]=JSON.parse(value);
      if(sources.has(from)&&id&&template(path+location.search)===id&&recent(at,navigationLimit))
        entry={entry_page:sources.get(from),item_id:id};
    }catch{}
  }
  function track(name,params={}){
    if(enabled)gtag('event',name,{...page,...entry,...params,send_to:id});
  }
  function trackVideo(action){
    // Old handoffs contain no clip information. Never infer it from the export.
    track(platforms.get(video.source)[action],video.code?{content_id:video.code}:{});
  }
  function enable(){
    if(enabled)return;
    enabled=true;window['ga-disable-'+id]=false;
    gtag('consent','update',{...ads,analytics_storage:'granted'});
    if(loaded)return;
    loaded=true;
    // The tag can start a page view before processing its per-stream config.
    const settings={...page,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,cookie_domain:'none'};
    const attribution=landingCampaign();
    forget(handoff);forget(videoHandoff);
    gtag('set',{...settings,...attribution});
    gtag('js',new Date());
    gtag('config',id,settings);
    track('page_view');
    if(challengeAt)track('x_challenge_visit');
    if(video&&attribution)trackVideo('visit');
    const tag=document.createElement('script');
    tag.async=true;tag.referrerPolicy='no-referrer';
    tag.src='https://www.googletagmanager.com/gtag/js?id='+id;
    document.head.appendChild(tag);
  }
  function disable(){
    forget(handoff);forget(videoHandoff);entry={};video=null;challengeAt=0;
    window['ga-disable-'+id]=true;
    if(enabled){
      gtag('consent','update',{...ads,analytics_storage:'denied'});
      gtag('set',campaign(null,null,null));
    }
    enabled=false;
    for(const name of ['_ga','_ga_'+id.slice(2)]){
      for(const scope of ['', '; Domain=stickmankit.com'])
        document.cookie=name+'=; Max-Age=0; Path=/; Secure; SameSite=Lax'+scope;
    }
  }
  function choose(state,save){
    if(save)try{localStorage.setItem(key,state)}catch{}
    if(state===grant)enable();else disable();
    prompt.hidden=state===grant||state==='deny';
    manage.textContent='Analytics choices';
    if(save)document.getElementById('choiceResult').textContent=enabled?'Analytics on':'Analytics off';
  }
  manage.hidden=false;
  manage.onclick=()=>{
    prompt.hidden=false;
    document.getElementById('decline').focus();
  };
  document.getElementById('decline').onclick=()=>choose('deny',true);
  document.getElementById('accept').onclick=()=>choose(grant,true);
  let saved;
  try{saved=localStorage.getItem(key)}catch{}
  if([grant,'deny'].includes(saved))choose(saved,false);
  else{
    forget(handoff);forget(videoHandoff);
    prompt.hidden=false;
  }
  window.addEventListener('storage',e=>{if(e.key===key||!e.key)choose(e.newValue,false)});
  window.addEventListener('pageshow',e=>{
    if(!e.persisted)return;
    try{choose(localStorage.getItem(key),false)}catch{disable()}
  });
  document.addEventListener('click',e=>{
    if(!enabled||e.defaultPrevented)return;
    const a=e.target.closest?.('a[href]');
    if(!a)return;
    const href=a.getAttribute('href');
    const selected=template(href);
    const sameTab=!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&!a.target;
    if(sameTab&&video&&recent(video.start,campaignWindow)&&(selected||paths.includes(href))){
      const to=selected?'/?template='+selected:href;
      const record=[video.source,video.start,to,Date.now()];
      if(video.code)record.push(video.code);
      try{sessionStorage.setItem(videoHandoff,JSON.stringify(record))}catch{}
    }
    if(selected&&sources.has(path)){
      if(sameTab){
        try{sessionStorage.setItem(handoff,JSON.stringify([path,selected,Date.now()]))}catch{}
      }
      track('select_content',{content_type:'template',item_id:selected,entry_page:sources.get(path),transport_type:'beacon'});
    }
    const sample=/^\/(phone|growth|key)\.mp4(?:\?v=[a-f0-9]{12})?$/.exec(href);
    if(sample&&a.hasAttribute('download'))track('sample_download_click',{item_id:sample[1]});
  });
  document.querySelector('video')?.addEventListener?.('playing',()=>track('sample_first_play'),{once:true});
  function countEnding(){
    if(!enabled||!recent(challengeAt,campaignWindow))return;
    if(!endingCounted){track('x_ending_changed');endingCounted=true}
  }
  document.addEventListener('phone_ending_applied',countEnding);
  for(const event of ['animation_preview','editor_first_play','video_export_ready']){
    document.addEventListener(event,e=>{
      track(event);
      if(e?.detail===true&&recent(challengeAt,campaignWindow)){
        countEnding();
        if(event==='video_export_ready')track('x_export_ready');
      }
      if(event==='video_export_ready'&&video&&recent(video.start,campaignWindow))trackVideo('ready');
    });
  }
}
