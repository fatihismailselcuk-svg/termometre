const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto').webcrypto;
const KEY='termometre_mqtt_password_v1', password='test-password';
const source=fs.readFileSync('app.js','utf8').replace('initRooms();initThermometers();render();setInterval(render,1000);','render=()=>{};');
const html=fs.readFileSync('index.html','utf8');
assert.match(html,/<div id="app" hidden>/);
assert.match(html,/<input id="loginPassword" type="password"/);
assert.doesNotMatch(html,/<input id="username"/);
function boot(saved=new Map(),blocked=false){
 const nodes=new Map(),clients=[],listeners={},docListeners={},intervals=[],timers=new Map();let nextTimer=0,time=0,closed=0;
 class FakeDate extends Date{static now(){return 1798720000000+time;}}
 function advance(ms){const end=time+ms;for(;;){const next=[...timers.entries()].filter(([_,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;const [id,v]=next;time=v.at;timers.delete(id);v.fn();}time=end;}
 const get=id=>{if(!nodes.has(id))nodes.set(id,{hidden:id==='app',value:'',textContent:'',classList:{toggle(){},add(){},remove(){}},addEventListener(){}});return nodes.get(id);};
 class Client{
  constructor(options){Object.assign(this,options);this.running=false;clients.push(this);}
  start(){this.running=true;}
  stop(){this.running=false;}
  publish(topic,payload){(this.publications??=[]).push({topic,payload});return Promise.resolve();}
  subscribe(topics,callback){this.topics=topics;this.suback=callback;}
 }
 const storage={getItem(k){if(blocked)throw Error('denied');return saved.get(k)||null;},setItem(k,v){if(blocked)throw Error('denied');saved.set(k,v);},removeItem(k){if(blocked)throw Error('denied');saved.delete(k);}};
 const ctx={console,crypto,Date:FakeDate,localStorage:storage,MqttWssClient:Client,document:{getElementById:get,hidden:false,addEventListener(name,fn){docListeners[name]=fn;},body:{style:{}}},window:{close(){closed++;},addEventListener(name,fn){listeners[name]=fn;}},setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,at:time+ms});return id;},clearTimeout(id){timers.delete(id);},setInterval(fn,ms){intervals.push({fn,ms});},requestAnimationFrame(){}};
 vm.createContext(ctx);vm.runInContext(source,ctx);
 return {get,clients,saved,listeners,advance,intervals,get closed(){return closed;},visible(v){ctx.document.hidden=!v;docListeners.visibilitychange();},submit(p){get('loginPassword').value=p;get('loginForm').onsubmit({preventDefault(){}});},accept(){const c=clients.at(-1);c.onConnect();assert.equal(c.topics.join(','),'ev/termometre/cc1101/status,ev/termometre/gateway/status');c.suback(true);}};
}
const first=boot();
assert.equal(first.get('app').hidden,true);
assert.equal(first.clients.length,0);
first.submit(password);
assert.equal(first.clients[0].username,'termometre_aile');
assert.equal(first.saved.has(KEY),false);
first.clients[0].onError('MQTT giriş başarısız: Kullanıcı adı veya şifre hatalı.');
assert.equal(first.get('app').hidden,true);
assert.equal(first.saved.has(KEY),false);
first.submit(password);
first.clients.at(-1).onConnect();
assert.equal(first.get('app').hidden,true);
assert.equal(first.saved.has(KEY),false);
first.clients.at(-1).suback(false);
assert.equal(first.get('app').hidden,true);
assert.equal(first.saved.has(KEY),false);
first.submit(password);first.accept();
assert.equal(first.get('app').hidden,false);
assert.equal(first.get('loginGate').hidden,true);
assert.equal(first.saved.get(KEY),password);
const reload=boot(first.saved);
assert.equal(reload.clients.length,0);
assert.equal(reload.get('forgetPassword').disabled,false);
assert.equal(reload.get('forgetPassword').hidden,false);
reload.advance(2999);assert.equal(reload.clients.length,0);
reload.advance(1);assert.equal(reload.clients.length,1);
assert.equal(reload.clients[0].password,password);
assert.equal(reload.get('app').hidden,true);
reload.accept();
assert.equal(reload.get('app').hidden,false);
reload.get('disconnect').onclick();
assert.equal(reload.get('app').hidden,true);
assert.equal(reload.saved.get(KEY),password);
assert.equal(reload.get('passwordRow').hidden,true);
reload.submit('');reload.accept();
reload.get('forgetInApp').onclick();
assert.equal(reload.get('app').hidden,true);
assert.equal(reload.saved.has(KEY),false);
assert.equal(reload.get('passwordRow').hidden,false);
const cancelled=boot(new Map([[KEY,password]]));
cancelled.advance(2000);cancelled.get('forgetPassword').onclick();cancelled.advance(4000);
assert.equal(cancelled.clients.length,0);assert.equal(cancelled.saved.has(KEY),false);
assert.equal(cancelled.get('passwordRow').hidden,false);
const immediate=boot(new Map([[KEY,password]]));immediate.advance(1000);immediate.submit('');immediate.advance(3000);assert.equal(immediate.clients.length,1);
const rejected=boot(new Map([[KEY,password]]));rejected.advance(3000);
rejected.clients[0].onError('MQTT giriş başarısız: Kullanıcı adı veya şifre hatalı.');
assert.equal(rejected.saved.has(KEY),false);
assert.equal(rejected.get('passwordRow').hidden,false);
const offline=boot(new Map([[KEY,password]]));offline.advance(3000);
offline.clients[0].onError('MQTT sunucusuna WSS bağlantısı kurulamadı.');
assert.equal(offline.saved.get(KEY),password);
assert.equal(offline.get('loginSubmit').disabled,false);
const blocked=boot(new Map(),true);blocked.submit(password);blocked.accept();
assert.equal(blocked.get('app').hidden,false);
assert.equal(blocked.saved.has(KEY),false);
console.log('PASS: password only, failed authentication/ACL, delayed remembered login, cancel by forgetting, immediate connect, disconnect, expired password, offline retry, blocked storage');

const demand=boot();demand.submit(password);
const c=demand.clients[0];
assert.equal(c.publications,undefined);
demand.accept();
const initial=c.publications[0];assert.equal(initial.topic,'ev/termometre/telemetry/request');
assert.match(initial.payload,/^view-v1:V:1798720000:1798720900$/);
const pulse=demand.intervals.find(i=>i.ms===10000);assert(pulse);
demand.advance(10000);pulse.fn();
assert.equal(c.publications.at(-1).payload,'view-v1:V:1798720010:1798720900');
demand.visible(false);assert.equal(c.publications.at(-1).payload,'view-v1:B:1798720010:1798720900');assert(c.running);
demand.advance(500000);pulse.fn();assert.equal(c.publications.at(-1).payload,'view-v1:B:1798720510:1798720900');
c.onDisconnect('test');demand.accept();assert.equal(c.publications.at(-1).payload,'view-v1:B:1798720510:1798720900');
demand.visible(true);assert.equal(c.publications.at(-1).payload,'view-v1:V:1798720510:1798720900');
demand.advance(390000);assert.equal(demand.closed,1);assert.equal(c.running,false);assert(demand.get('app').hidden);
assert(demand.get('loginSubmit').disabled);assert.match(demand.get('loginMessage').textContent,/15 dakikalık/);
const count=c.publications.length;demand.visible(true);pulse.fn();demand.listeners.online();demand.submit(password);demand.advance(3000);
assert.equal(c.publications.length,count);assert.equal(demand.clients.length,1);
assert(demand.saved.has(KEY));
console.log('PASS: immediate request, 10s pulse, background continuity, reconnect preserves deadline, 15min close/lock, no auto restart');
