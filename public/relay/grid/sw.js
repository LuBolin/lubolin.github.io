'use strict';
// The app can still open on Wi-Fi without internet after a successful install.
// Cache only fixed, public assets. Never store a navigation URL or agent data.
const cacheName='relay-grid-static-v7';
const home=new URL('./',self.location).href;
const files=['?v=6','grid.css?v=7','device.js?v=4','effects.js?v=7','seen.js?v=7','grid.js?v=7','manifest.webmanifest',
  'relay-180.png','relay-192.png','relay-512.png'].map(path=>new URL(path,home).href);
self.addEventListener('install',event=>{
  event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(files)));
});
self.addEventListener('activate',event=>{
  event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('relay-grid-static-')&&k!==cacheName).map(k=>caches.delete(k)))));
});
self.addEventListener('fetch',event=>{
  const req=event.request;
  if(req.method!=='GET')return;
  const url=new URL(req.url);
  const page=req.mode==='navigate' && url.origin+url.pathname===home;
  if(!page&&!files.includes(url.href))return;
  event.respondWith((async()=>{
    const cached=await (await caches.open(cacheName)).match(page?files[0]:url.href);
    if(!page && cached)return cached;
    try{
      const live=await fetch(req,{signal:AbortSignal.timeout(3500)});
      if(live.ok||!cached)return live;
    }catch(e){if(!cached)throw e}
    return cached;
  })());
});
