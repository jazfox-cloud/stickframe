// Basic consent mode. Never forward editor state, location.search, download names or form values.
const id='G-XSN4S4GN5M',origin='https://stickmankit.com',key='sk-analytics-v1';
const paths=['/','/templates/','/stick-figure-explainer-video/','/stick-figure-animation-for-youtube-shorts/','/how-to-make-stick-figure-animation/','/privacy/','/about/','/terms/','/contact/'];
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
  const sources=new Map([['/','maker'],['/templates/','gallery'],['/how-to-make-stick-figure-animation/','guide'],
    ['/stick-figure-explainer-video/','lesson'],['/stick-figure-animation-for-youtube-shorts/','short']]);
  const handoff='sk-next-template',shortsHandoff='sk-next-shorts';
  const navigationLimit=60_000,shortsWindow=30*60_000;
  let entry={},shortsAt=0;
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
  function shortsArrival(){
    const query=new URLSearchParams(location.search);
    const one=k=>query.getAll('utm_'+k).length===1?query.get('utm_'+k):null;
    const content=one('content');
    const numbered=/^\d{2}_([a-z-]+)$/.exec(content);
    const tagged=one('source')==='youtube'&&one('medium')==='organic_social'&&
      one('campaign')==='stickmankit_shorts'&&(content==='channel_profile'||(numbered&&ids.has(numbered[1])));
    let pending;
    try{
      pending=sessionStorage.getItem(shortsHandoff);
      forget(shortsHandoff);
    }catch{}
    if(tagged){
      shortsAt=Date.now();
      return true;
    }
    if(pending)try{
      const [start,to,click]=JSON.parse(pending);
      if(to===path+location.search&&recent(click,navigationLimit)&&recent(start,shortsWindow))shortsAt=start;
    }catch{}
    return false;
  }
  function consume(){
    try{
      const value=sessionStorage.getItem(handoff);
      forget(handoff);
      if(!value||path!=='/')return;
      const [from,id,at]=JSON.parse(value);
      if(sources.has(from)&&id&&template(path+location.search)===id&&recent(at,navigationLimit))
        entry={entry_page:sources.get(from),item_id:id};
    }catch{}
  }
  function track(name,params={}){
    if(enabled)gtag('event',name,{...page,...entry,...params,send_to:id});
  }
  function enable(){
    if(enabled)return;
    enabled=true;window['ga-disable-'+id]=false;
    gtag('consent','update',{...ads,analytics_storage:'granted'});
    if(loaded)return;
    loaded=true;
    // The tag can start a page view before processing its per-stream config.
    const settings={...page,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,cookie_domain:'none'};
    gtag('set',settings);
    gtag('js',new Date());
    gtag('config',id,settings);
    track('page_view');
    if(shortsArrival())track('yt_shorts_visit');
    const tag=document.createElement('script');
    tag.async=true;tag.referrerPolicy='no-referrer';
    tag.src='https://www.googletagmanager.com/gtag/js?id='+id;
    document.head.appendChild(tag);
  }
  function disable(){
    forget(handoff);forget(shortsHandoff);entry={};shortsAt=0;
    window['ga-disable-'+id]=true;
    if(enabled)gtag('consent','update',{...ads,analytics_storage:'denied'});
    enabled=false;
    for(const name of ['_ga','_ga_'+id.slice(2)]){
      for(const scope of ['', '; Domain=stickmankit.com'])
        document.cookie=name+'=; Max-Age=0; Path=/; Secure; SameSite=Lax'+scope;
    }
  }
  function choose(state,save){
    if(save)try{localStorage.setItem(key,state)}catch{}
    if(state==='allow')enable();else disable();
    prompt.hidden=true;
    manage.textContent='Analytics choices';
    if(save)document.getElementById('choiceResult').textContent=enabled?'Analytics on':'Analytics off';
  }
  manage.hidden=false;
  manage.onclick=()=>{
    prompt.hidden=false;
    document.getElementById('decline').focus();
  };
  document.getElementById('decline').onclick=()=>choose('deny',true);
  document.getElementById('accept').onclick=()=>choose('allow',true);
  let saved;
  try{saved=localStorage.getItem(key)}catch{}
  if(saved==='allow')consume();
  if(['allow','deny'].includes(saved))choose(saved,false);else prompt.hidden=false;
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
    if(sameTab&&recent(shortsAt,shortsWindow)&&(selected||paths.includes(href))){
      const to=selected?'/?template='+selected:href;
      try{sessionStorage.setItem(shortsHandoff,JSON.stringify([shortsAt,to,Date.now()]))}catch{}
    }
    if(selected&&sources.has(path)){
      if(sameTab){
        try{sessionStorage.setItem(handoff,JSON.stringify([path,selected,Date.now()]))}catch{}
      }
      track('select_content',{content_type:'template',item_id:selected,entry_page:sources.get(path),transport_type:'beacon'});
    }
    const sample=/^\/(phone|growth|key)\.mp4$/.exec(href);
    if(sample&&a.hasAttribute('download'))track('sample_download_click',{item_id:sample[1]});
  });
  document.querySelector('video')?.addEventListener?.('playing',()=>track('sample_first_play'),{once:true});
  for(const event of ['animation_preview','editor_first_play','video_export_ready']){
    document.addEventListener(event,()=>{
      track(event);
      if(event==='video_export_ready'&&recent(shortsAt,shortsWindow))track('yt_shorts_export_ready');
    });
  }
}
