const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const h=fs.readFileSync(__dirname+'/../index.html','utf8'),j=fs.readFileSync(__dirname+'/../app.js','utf8');
class Element {
 constructor(){this.children=[];this.dataset={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.style={};this.elements=new Map();const set=new Set();this.classList={add:k=>set.add(k),remove:k=>set.delete(k),toggle:(k,v)=>v?set.add(k):set.delete(k),contains:k=>set.has(k)};}
 appendChild(a){this.children.push(a);}
 querySelector(s){if(!this.elements.has(s))this.elements.set(s,new Element());return this.elements.get(s);}
 querySelectorAll(s){return s==='.miniSeg button'?[0,1,2].map(i=>this.querySelector(s+i)):[];}
}
const ids=new Map();for(const m of h.matchAll(/\bid="([^"]+)"/g)){assert(!ids.has(m[1]),'duplicate ID '+m[1]);ids.set(m[1],new Element());}
const store=new Map(),document={getElementById:id=>ids.get(id),createElement:()=>new Element(),querySelectorAll:()=>[],addEventListener(){},body:{style:{}}};
const window={addEventListener(){}};
let offset=0;class FakeDate extends Date{constructor(...args){super(...(args.length?args:[FakeDate.now()]))}static now(){return Date.now()+offset}}
let mqtt;
class MockMqtt {constructor(o){Object.assign(this,o);mqtt=this;}start(){this.running=true;this.onConnect();}subscribe(topics,cb){this.topics=topics;cb(true);}stop(){this.running=false;}publish(topic,payload){assert.equal(topic,'ev/termometre/telemetry/request');assert.match(payload,/^view-v1:[VB]:[0-9]{10}:[0-9]{10}$/);return Promise.resolve();}}
const c=vm.createContext({document,window,Date:FakeDate,Intl,crypto:webcrypto,MqttWssClient:MockMqtt,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},setTimeout:()=>1,clearTimeout(){},setInterval(){},requestAnimationFrame(){},console});
vm.runInContext(j,c);
const get=id=>ids.get(id),tile=(i,k)=>get('thermoSensors').children[i-1].querySelector('[data-thermo="'+k+'"]').textContent;
assert.equal(get('thermoSensors').children.length,4);assert.equal(get('rooms').children.length,3);
get('loginPassword').value='mock';get('loginForm').onsubmit({preventDefault(){}});
assert.equal(get('app').hidden,false);assert.equal(JSON.stringify(mqtt.topics),'["ev/termometre/cc1101/status","ev/termometre/gateway/status"]');
const ts=Math.floor(Date.now()/1000),payload={schema:1,ts,source_online:true,sensors:[
{id:3,seen:true,fresh:true,temp:24.44,rh:29.57,battery_v:3.591,rssi:-45,age_s:5},
{id:1,seen:true,fresh:true,temp:25.35,rh:28.58,battery_v:3.598,rssi:-39,age_s:8,loss_pct:1.16},
{id:2,seen:true,fresh:true,temp:24.69,rh:28.29,battery_v:null,rssi:-43,age_s:26,loss_pct:0},
{id:4,seen:false,fresh:false,temp:null,rh:null,battery_v:null,rssi:null,age_s:null}]};
const send=(data,retain=false,topic='ev/termometre/gateway/status')=>mqtt.onMessage(topic,JSON.stringify(data),{retain});
send(payload,true);assert.equal(get('thermoSource').textContent,'Son kayıt');assert.equal(get('wolState').textContent,'Doğrulanmadı');assert.equal(tile(1,'temp'),'25.35 °C');assert.equal(tile(2,'battery_v'),'—');assert.equal(tile(4,'temp'),'—');
send(payload);assert.equal(get('thermoSource').textContent,'Gateway çevrimiçi');assert.equal(get('wolState').textContent,'Çevrimiçi');assert.equal(tile(3,'rh'),'29.57 %');assert.equal(tile(1,'loss_pct'),'1.16 %');assert.equal(tile(2,'loss_pct'),'0.00 %');assert.equal(tile(3,'loss_pct'),'—');assert.equal(tile(4,'loss_pct'),'—');assert.equal(tile(4,'state'),'Bekleniyor');assert(get('weeklyLauncher').disabled);
send({...payload,ts:ts-1,source_online:false});assert.equal(tile(1,'temp'),'25.35 °C');
send({...payload,sensors:[payload.sensors[0],...payload.sensors.slice(0,3)]});assert.equal(tile(1,'temp'),'25.35 °C');
offset=71000;vm.runInContext('render()',c);assert.equal(tile(2,'temp'),'—');assert.equal(tile(2,'loss_pct'),'—');assert.equal(tile(1,'temp'),'25.35 °C');
offset=91000;vm.runInContext('render()',c);assert.equal(get('thermoSource').textContent,'Veri eski');assert.equal(tile(1,'temp'),'—');assert.equal(tile(1,'loss_pct'),'—');
offset=0;send({...payload,source_online:false});assert.equal(get('thermoSource').textContent,'Gateway erişilemiyor');assert.equal(get('wolState').textContent,'Çevrimiçi');assert.equal(tile(1,'temp'),'—');
send(payload);
const cs={schema:1,observed_at:ts,c3_reachable:true,status:{mode:'LEGACY',fw:'v3.12',rooms:[0,1,2].map(i=>({configured:true,sensor_ok:true,temp:22+i,temp_age_ms:2000,tx_known:true,tx_on:false,override:0,week:[]}))}};
send(cs,false,'ev/termometre/cc1101/status');assert.equal(get('c3State').textContent,'Çevrimiçi');assert.equal(get('rooms').children[0].querySelector('[data-val="temp"]').textContent,'22.0°');assert.equal(get('weeklyLauncher').disabled,false);
mqtt.onDisconnect('test');assert.equal(tile(1,'temp'),'—');assert.equal(get('thermoSource').textContent,'MQTT bağlı değil');
assert.equal((j.match(/\.publish\s*\(/g)||[]).length,1);assert(j.includes('instance.publish(REQUEST_TOPIC,'));assert(h.includes('id="legacyBtn" disabled'));assert(h.includes('id="autoBtn" disabled'));
console.log('PASS: mock-DOM MQTT login, subscriptions, retained/fresh/stale/offline, ID mapping, invalid battery, out-of-order, CC1101 legacy compatibility, read-only, disconnect');
