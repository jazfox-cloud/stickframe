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
  const handoff='sk-next-template';
  let entry={};
  function template(href){
    const id=/^\/\?template=([a-z-]+)(?:#portrait)?$/.exec(href)?.[1];
    return ids.has(id)?id:null;
  }
  function forget(){
    try{sessionStorage.removeItem(handoff)}catch{}
  }
  function consume(){
    try{
      const value=sessionStorage.getItem(handoff);
      forget();
      if(!value||path!=='/')return;
      const [from,id,at]=JSON.parse(value);
      const age=Date.now()-at;
      if(sources.has(from)&&id&&template(path+location.search)===id&&age>=0&&age<60000)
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
    const tag=document.createElement('script');
    tag.async=true;tag.referrerPolicy='no-referrer';
    tag.src='https://www.googletagmanager.com/gtag/js?id='+id;
    document.head.appendChild(tag);
  }
  function disable(){
    forget();entry={};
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
    if(selected&&sources.has(path)){
      if(!e.metaKey&&!e.ctrlKey&&!e.shiftKey&&!e.altKey&&!a.target){
        try{sessionStorage.setItem(handoff,JSON.stringify([path,selected,Date.now()]))}catch{}
      }
      track('select_content',{content_type:'template',item_id:selected,entry_page:sources.get(path),transport_type:'beacon'});
    }
    const sample=/^\/(phone|growth|key)\.mp4$/.exec(href);
    if(sample&&a.hasAttribute('download'))track('sample_download_click',{item_id:sample[1]});
  });
  document.querySelector('video')?.addEventListener?.('playing',()=>track('sample_first_play'),{once:true});
  for(const event of ['animation_preview','editor_first_play','video_export_ready']){
    document.addEventListener(event,()=>track(event));
  }
}
