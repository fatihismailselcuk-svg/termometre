const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto').webcrypto;
const KEY='termometre_mqtt_password_v1', password='test-password';
const source=fs.readFileSync('app.js','utf8').replace('initRooms();render();setInterval(render,1000);','render=()=>{};');
const html=fs.readFileSync('index.html','utf8');
assert.match(html,/<div id="app" hidden>/);
assert.match(html,/<input id="loginPassword" type="password"/);
assert.doesNotMatch(html,/<input id="username"/);
function boot(saved=new Map(),blocked=false){
 const nodes=new Map(),clients=[],listeners={};
 const get=id=>{if(!nodes.has(id))nodes.set(id,{hidden:id==='app',value:'',textContent:'',classList:{toggle(){},add(){},remove(){}},addEventListener(){}});return nodes.get(id);};
 class Client{
  constructor(options){Object.assign(this,options);this.running=false;clients.push(this);}
  start(){this.running=true;}
  stop(){this.running=false;}
  subscribe(topics,callback){this.topics=topics;this.suback=callback;}
 }
 const storage={getItem(k){if(blocked)throw Error('denied');return saved.get(k)||null;},setItem(k,v){if(blocked)throw Error('denied');saved.set(k,v);},removeItem(k){if(blocked)throw Error('denied');saved.delete(k);}};
 const ctx={console,crypto,localStorage:storage,MqttWssClient:Client,document:{getElementById:get,addEventListener(){},body:{style:{}}},window:{addEventListener(name,fn){listeners[name]=fn;}},setTimeout(){return 1;},clearTimeout(){},setInterval(){},requestAnimationFrame(){}};
 vm.createContext(ctx);vm.runInContext(source,ctx);
 return {get,clients,saved,listeners,submit(p){get('loginPassword').value=p;get('loginForm').onsubmit({preventDefault(){}});},accept(){const c=clients.at(-1);c.onConnect();assert.equal(c.topics.join(','),'ev/termometre/cc1101/status,ev/termometre/gateway/status');c.suback(true);}};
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
assert.equal(reload.clients.length,1);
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
const rejected=boot(new Map([[KEY,password]]));
rejected.clients[0].onError('MQTT giriş başarısız: Kullanıcı adı veya şifre hatalı.');
assert.equal(rejected.saved.has(KEY),false);
assert.equal(rejected.get('passwordRow').hidden,false);
const offline=boot(new Map([[KEY,password]]));
offline.clients[0].onError('MQTT sunucusuna WSS bağlantısı kurulamadı.');
assert.equal(offline.saved.get(KEY),password);
assert.equal(offline.get('loginSubmit').disabled,false);
const blocked=boot(new Map(),true);blocked.submit(password);blocked.accept();
assert.equal(blocked.get('app').hidden,false);
assert.equal(blocked.saved.has(KEY),false);
console.log('PASS: password only, failed authentication/ACL, remembered login, disconnect, forget, expired password, offline retry, blocked storage');
