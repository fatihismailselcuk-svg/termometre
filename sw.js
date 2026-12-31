'use strict';
const CACHE_PREFIX='ev-isitma-shell-';
const CACHE_NAME=CACHE_PREFIX+'v0.8';
const ROOT=new URL('./',self.registration.scope);
const files=['./','./index.html','./manifest.webmanifest','./app.js?v=0.8',
 './mqtt-wss.js?v=0.8','./history.js?v=0.8','./pwa.js?v=0.8',
 './icons/icon-192.png','./icons/icon-512.png','./icons/icon-maskable-512.png',
 './icons/apple-touch-icon.png','./icons/favicon-32.png'];
const urls=files.map(path=>new URL(path,ROOT).href);
const publicAssets=new Set(urls);
self.addEventListener('install',event=>{
 event.waitUntil((async()=>{
  const cache=await caches.open(CACHE_NAME);
  await cache.addAll(urls.map(url=>new Request(url,{cache:'reload'})));
  await self.skipWaiting();
 })());
});
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  for(const key of await caches.keys()){
   if(key.startsWith(CACHE_PREFIX)&&key!==CACHE_NAME)await caches.delete(key);
  }
  await self.clients.claim();
 })());
});
self.addEventListener('fetch',event=>{
 // Only the public, static app shell. Never cache broker, API, telemetry,
 // passwords, WOL requests or any same-origin URL outside this allowlist.
 const req=event.request;
 if(req.method!=='GET'||!req.url.startsWith(ROOT.href)||!publicAssets.has(req.url))return;
 event.respondWith((async()=>{
  const cache=await caches.open(CACHE_NAME);
  // Fetch fresh deployed code when online; previous public shell is an
  // offline fallback, not a source of live sensor readings.
  try{
   const response=await fetch(req,{cache:'no-cache'});
   if(response.ok&&response.type!=='opaque')await cache.put(req,response.clone());
   return response;
  }catch(err){
   const cached=await cache.match(req);
   if(cached)return cached;
   throw err;
  }
 })());
});
