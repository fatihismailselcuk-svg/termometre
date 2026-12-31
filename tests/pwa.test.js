const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const manifest=JSON.parse(fs.readFileSync('manifest.webmanifest','utf8'));
assert.equal(manifest.display,'standalone');assert.equal(manifest.scope,'./');assert.equal(manifest.start_url,'./');
function png(path,size){
 const b=fs.readFileSync(path);
 assert.equal(b.readUInt32BE(16),size);assert.equal(b.readUInt32BE(20),size);
 assert.equal(b[25],2); // opaque RGB
}
for(const icon of manifest.icons){png(icon.src,Number(icon.sizes.split('x')[0]));}
png('./icons/apple-touch-icon.png',180);png('./icons/favicon-32.png',32);
assert(manifest.icons.some(i=>i.purpose==='maskable'&&i.sizes==='512x512'));
const h=fs.readFileSync('index.html','utf8');
assert.match(h,/rel="manifest" href=".\/manifest.webmanifest"/);
assert.match(h,/rel="apple-touch-icon".*180x180/);
assert.match(h,/pwa\.js\?v=0\.8/);
const listeners={},base='https://example.github.io/termometre/';let registered=null;
vm.runInNewContext(fs.readFileSync('pwa.js','utf8'),{window:{isSecureContext:true,addEventListener:(event,fn)=>listeners[event]=fn},navigator:{serviceWorker:{register:(url,opts)=>{registered={url,scope:opts.scope};return Promise.resolve();}}},console});
listeners.load();assert.deepEqual(registered,{url:'./sw.js',scope:'./'});
const ev={},adds=[],puts=[],deleted=[];let network=true,skipped=false,claimed=false;
const response={ok:true,type:'basic',clone(){return this;}};
const cache={addAll:async reqs=>adds.push(...reqs.map(r=>r.url)),put:async(req,res)=>puts.push(req.url),match:async()=>response};
vm.runInNewContext(fs.readFileSync('sw.js','utf8'),{URL,Request,self:{registration:{scope:base},addEventListener:(name,fn)=>ev[name]=fn,skipWaiting:async()=>skipped=true,clients:{claim:async()=>claimed=true}},caches:{open:async()=>cache,keys:async()=>['ev-isitma-shell-v0.7','unrelated','ev-isitma-shell-v0.8'],delete:async k=>deleted.push(k)},fetch:async()=>{if(!network)throw Error('offline');return response;}});
(async()=>{
 let promise;ev.install({waitUntil:p=>promise=p});await promise;assert(skipped&&adds.includes(base+'app.js?v=0.8'));assert(adds.includes(base+'icons/icon-512.png'));
 ev.activate({waitUntil:p=>promise=p});await promise;assert(claimed);assert.deepEqual(deleted,['ev-isitma-shell-v0.7']);
 const request=url=>{let p;ev.fetch({request:{method:'GET',url},respondWith:r=>p=r});return p;};
 assert.equal(request('https://example.github.io/api'),undefined);
 assert.equal(request(base+'api/termometre'),undefined);
 assert.equal(request('https://broker.example.com/mqtt'),undefined);
 assert.equal(await request(base),response);assert.deepEqual(puts,[base]);
 network=false;assert.equal(await request(base),response);
 console.log('PASS PWA manifest, icons/dimensions, registration, public shell only, cache version cleanup and offline fallback');
})().catch(e=>{console.error(e);process.exitCode=1;});
