'use strict';
const $=id=>document.getElementById(id), NAMES=['EF','Oğlanlar','Kınalı'], DAYS=['Pzt','Sal','Çar','Per','Cum','Cmt','Paz'];
const BROKER='wss://mfc1e7d3.ala.us-east-1.emqxsl.com:8084/mqtt';
const USERNAME='termometre_aile', REMEMBER_PASSWORD_KEY='termometre_mqtt_password_v1';
const STATUS_TOPIC='ev/termometre/cc1101/status', GATEWAY_TOPIC='ev/termometre/gateway/status';
const REQUEST_TOPIC='ev/termometre/telemetry/request', REQUEST_MS=10000, SESSION_MS=15*60*1000;
const HISTORY_RESPONSE_TOPIC='ev/termometre/history/response';
let historyView=null;
const LIVE_MS=20000, SENSOR_STALE_MS=130000;
const THERMO_PACKET_MAX_MS=90000, THERMO_SENSOR_MAX_MS=95000;
let client=null, connected=false, subscribed=false, snapshot=null, gateway=null, thermoSnapshot=null, data=null, statusRxAt=0, chartRoom=-1;
const history=[[],[],[]]; const clockLabels=new Intl.DateTimeFormat('tr-TR',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit'});
const finite=x=>typeof x==='number'&&Number.isFinite(x);
const ageText=ms=>!finite(ms)||ms<0?'—':ms<60000?Math.floor(ms/1000)+' sn':Math.floor(ms/60000)+' dk '+Math.floor(ms%60000/1000)+' sn';
const hm=n=>String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
const trDate=()=>new Intl.DateTimeFormat('tr-TR',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false}).format(new Date());
function ageSince(ms){return finite(ms)&&ms>=0&&snapshot?ms+Math.max(0,Date.now()-snapshot.observed_at*1000):null;}
function sourceAge(x){return x&&finite(x.observed_at)?Date.now()-x.observed_at*1000:Infinity;}
function recent(x){const age=sourceAge(x);return age>=-5000&&age<=LIVE_MS&&Date.now()-x.rxAt<=LIVE_MS&&!x.retained;}
function verifiedConnection(){return connected&&subscribed&&recent(snapshot)&&snapshot.c3_reachable===true&&snapshot.status&&!(gateway&&gateway.online===false);}
function msg(t){$('mqttMessage').textContent=t;}
function indicator(id,label,kind=''){$(id).textContent=label;$(id).className=kind;}
function openOverlay(id){$(id).classList.add('show');document.body.style.overflow='hidden';}
function closeOverlay(id){$(id).classList.remove('show');document.body.style.overflow='';if(id==='chartOverlay')chartRoom=-1;}
function initRooms(){
 for(let i=0;i<3;i++){
  const room=document.createElement('section');room.className='card room neutral';
  room.innerHTML='<div class="inner"><div class="rhead"><div class="rtitle"></div><div><div class="state">—</div><div class="sline">—</div></div></div><div class="values"><div><button type="button" class="tempTap" title="MQTT oturum grafiği"><div class="small">Oda sıcaklığı</div><div class="val" data-val="temp">—</div><div class="readingAge" data-age="temp">Ölçüm bekleniyor</div></button></div><div><div class="small" data-label="target">Hedef sıcaklık</div><div class="val" data-val="target">—</div></div></div><div class="hint">Telemetri bekleniyor</div><div class="thermostatSource" data-ef-rx hidden></div><div class="controls"><div class="miniSeg"><button type="button" disabled>AUTO</button><button type="button" disabled>ON</button><button type="button" disabled>OFF</button></div><button class="settings" type="button" disabled>Program</button></div></div>';
  room.querySelector('.rtitle').textContent=NAMES[i];room.querySelector('.tempTap').disabled=true;
  room.querySelector('.tempTap').onclick=()=>{if(!verifiedConnection())return;chartRoom=i;$('chartTitle').textContent=NAMES[i];openOverlay('chartOverlay');requestAnimationFrame(()=>drawTemperature(history[i]));};
  room.querySelector('.settings').onclick=()=>{if(!verifiedConnection())return;renderSavedWeek($('weeklyOverview'),[i]);openOverlay('weeklyOverlay');};
  $('rooms').appendChild(room);
 }
}
// The BLE Gateway's IDs are independent of CC1101 room assignments.
function initThermometers(){
 for(let id=1;id<=4;id++){
  const tile=document.createElement('div');tile.className='thermoTile';tile.dataset.fresh='false';
  tile.innerHTML='<div class="thermoTileTitle"><span>ID '+id+'</span><span class="thermoTileState" data-thermo="state">Bekleniyor</span></div><div class="thermoTemp" data-thermo="temp">—</div><div class="thermoDetails"><div>Nem: <span data-thermo="rh">—</span></div><div>Pil: <span data-thermo="battery_v">—</span></div><div>RSSI: <span data-thermo="rssi">—</span></div><div title="Gateway açılışından itibaren toplam ölçüm kaybı">Paket kaybı: <span data-thermo="loss_pct">—</span></div></div><div class="readingAge" data-thermo="age">Ölçüm yok</div>';
  $('thermoSensors').appendChild(tile);
 }
}
function thermoPacketAge(){return thermoSnapshot?Date.now()-thermoSnapshot.ts*1000:Infinity;}
function thermoPacketCurrent(){
 const a=thermoPacketAge();
 return connected&&subscribed&&a>=-5000&&a<=THERMO_PACKET_MAX_MS&&Date.now()-thermoSnapshot.rxAt<=THERMO_PACKET_MAX_MS;
}
function validThermoPacket(x){
 if(typeof x.source_online!=='boolean'||!finite(x.ts)||!Number.isInteger(x.ts)||x.ts<=0||x.ts*1000>Date.now()+5000||!Array.isArray(x.sensors)||x.sensors.length!==4)return false;
 const ids=new Set();
 for(const s of x.sensors){
  if(!s||!Number.isInteger(s.id)||s.id<1||s.id>4||ids.has(s.id)||typeof s.seen!=='boolean'||typeof s.fresh!=='boolean'||!(s.age_s===null||(finite(s.age_s)&&s.age_s>=0)))return false;
  ids.add(s.id);
 }
 return true;
}
function renderThermometers(){
 const current=thermoPacketCurrent(),sourceOk=current&&thermoSnapshot.source_online===true,retained=sourceOk&&thermoSnapshot.retained;
 const label=!connected||!subscribed?'MQTT bağlı değil':!thermoSnapshot?'Veri bekleniyor':!current?'Veri eski':!sourceOk?'Gateway erişilemiyor':retained?'Son kayıt':'Gateway çevrimiçi';
 indicator('thermoSource',label,sourceOk&&!retained?'live':thermoSnapshot&&(!current||!sourceOk)?'warning':'');
 for(let id=1;id<=4;id++){
  const box=$('thermoSensors').children[id-1],q=k=>box.querySelector('[data-thermo="'+k+'"]'),s=thermoSnapshot?.sensors.find(v=>v.id===id);
  const age=sourceOk&&s?.seen===true&&finite(s.age_s)?s.age_s*1000+Math.max(0,thermoPacketAge()):null;
  const fresh=sourceOk&&s?.seen===true&&s.fresh===true&&finite(age)&&age<THERMO_SENSOR_MAX_MS;
  box.dataset.fresh=String(fresh&&!retained);
  q('state').textContent=!sourceOk?'—':!s?.seen?'Bekleniyor':!fresh?'Eski':retained?'Son kayıt':'Güncel';
  q('temp').textContent=fresh&&finite(s.temp)?s.temp.toFixed(2)+' °C':'—';
  q('rh').textContent=fresh&&finite(s.rh)?s.rh.toFixed(2)+' %':'—';
  q('battery_v').textContent=fresh&&finite(s.battery_v)?s.battery_v.toFixed(3)+' V':'—';
  q('rssi').textContent=fresh&&finite(s.rssi)?s.rssi.toFixed(0)+' dBm':'—';
  q('loss_pct').textContent=fresh&&finite(s.loss_pct)&&s.loss_pct>=0&&s.loss_pct<=100?s.loss_pct.toFixed(2)+' %':'—';
  q('age').textContent=finite(age)?'Ölçüm: '+ageText(age)+(fresh?'':' · ESKİ'):'Ölçüm yok';
  q('age').classList.toggle('stale',finite(age)&&!fresh);
 }
}
function dayNow(){return ({Mon:0,Tue:1,Wed:2,Thu:3,Fri:4,Sat:5,Sun:6})[new Intl.DateTimeFormat('en-US',{timeZone:'Europe/Istanbul',weekday:'short'}).format(new Date())]??0;}
function target(r){
 if(r.window&&finite(r.target))return ['Hedef sıcaklık',r.target.toFixed(1)+'°'];
 const p=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Istanbul',hour:'2-digit',minute:'2-digit',hour12:false}).formatToParts(new Date());
 const mins=60*Number(p.find(x=>x.type==='hour')?.value||0)+Number(p.find(x=>x.type==='minute')?.value||0);
 for(let off=0;off<7;off++){const list=(Array.isArray(r.week?.[(dayNow()+off)%7])?r.week[(dayNow()+off)%7]:[]).filter(s=>s&&s.on&&finite(s.target)&&s.start<s.end&&(off||s.end>mins)).sort((a,b)=>a.start-b.start);if(list.length)return ['Sonraki hedef',list[0].target.toFixed(1)+'°'];}
 return ['Hedef sıcaklık','—'];
}
function renderRooms(){
 const auto=data?.mode==='AUTO_RF';
 for(let i=0;i<3;i++){
  const box=$('rooms').children[i],r=data?.rooms?.[i],q=s=>box.querySelector(s);
  const age=r?ageSince(r.temp_age_ms):null, fresh=!!r&&r.sensor_ok===true&&finite(r.temp)&&finite(age)&&age<SENSOR_STALE_MS;
  const on=!r||!r.configured?null:auto?(typeof r.demand==='boolean'?r.demand:null):(r.tx_known===true&&typeof r.tx_on==='boolean'?r.tx_on:null);
  const sent=!!r&&auto&&r.tx_done===true&&r.configured;
  box.className='card room '+(on===null?'neutral':on?'warm':'cool')+(sent?' sent':'');
  q('.state').textContent=on===null?'—':on?'ON':'OFF';
  q('.sline').textContent=!r?'—':r.override?'MANUEL':sent?'TX tamam':auto?'RF bekliyor':'LEGACY';
  q('[data-val="temp"]').textContent=fresh?r.temp.toFixed(1)+'°':'—';
  q('[data-age="temp"]').textContent=age==null?'Ölçüm yok':'Ölçüm yaşı: '+ageText(age)+(age>=SENSOR_STALE_MS?' · ESKİ':'');
  q('[data-age="temp"]').classList.toggle('stale',finite(age)&&age>=SENSOR_STALE_MS);
  const [label,value]=r?target(r):['Hedef sıcaklık','—'];
  q('[data-label="target"]').textContent=label;q('[data-val="target"]').textContent=value;
  q('.hint').textContent=!r?'C3 telemetrisi bekleniyor':!r.configured?'RF profili bekleniyor':!fresh&&r.override===0?'Sensör bekleniyor':!auto?'Legacy modu':sent?'RF gönderildi · ACK yok':'RF gönderimi bekleniyor';
  q('.tempTap').disabled=!r;q('.settings').disabled=!r;
  box.querySelectorAll('.miniSeg button').forEach((b,j)=>b.classList.toggle('active',!!r&&j===r.override));
  const ef=q('[data-ef-rx]');ef.hidden=i!==0||!data;
  if(i===0&&data)ef.textContent='AA76 termostat vericisi: '+(data.aa76_rx_state||'UNKNOWN')+' · son RX '+ageText(ageSince(data.aa76_rx_age_ms))+' · Röle geri bildirimi değildir';
 }
}
function renderDiagnostics(){
 const d=(id,value,warning=false)=>{const e=$(id);e.textContent=value??'—';e.classList.toggle('warning',warning);};
 if(!data){document.querySelectorAll('.diagVal').forEach(e=>{e.textContent='—';e.classList.remove('warning');});return;}
 const backup=ageSince(data.ba03_standby_off_age_ms), response=data.ba03_standby_tx_offset_us, stop=data.last_auto_stop;
 d('dBa03Backup',(backup==null?'Henüz BA03 OFF alınmadı':'OFF · '+ageText(backup)+' önce')+' · OFF '+(data.ba03_standby_off_count??'—')+' · ON '+(data.ba03_standby_on_count??'—'),backup==null||backup>370000);
 d('dBa03Offset',(finite(response)?(response/1000).toFixed(2)+' ms gerçek STX':'Yanıt henüz ölçülmedi')+' · hedef 20 ms · kaçan '+(data.ba03_standby_sync_missed??'—')+' · başarılı '+(data.ba03_standby_sync_ok??'—'));
 d('dMeshAp',data.wifi_connected?(data.wifi_bssid||'—')+' · CH '+(data.wifi_channel??'—')+' · '+(data.wifi_rssi??'—')+' dBm':'Wi-Fi kopuk');
 d('dMeshChoice',(data.wifi_mesh_state||'—')+' · geçiş '+(data.wifi_mesh_roam_count??'—'));
 d('dStop',stop?.reason||data.auto_stop_reason||'—');d('dStopAge',ageText(stop?.sensor_age_ms));d('dStopCause',stop?.likely_cause_hint||'—');
 d('dHttp',ageText(ageSince(data.s3_http200_age_ms)));d('dValidHttp',ageText(ageSince(data.s3_valid_http_age_ms)));d('dLastPoll',ageText(ageSince(data.s3_last_poll_age_ms)));d('dSeq',ageText(ageSince(data.s3_new_seq_rx_age_ms)));d('dSample',ageText(ageSince(data.age_ms)));
 d('dPoll',(data.poll_ok??'—')+' başarılı / '+(data.poll_err??'—')+' hatalı');d('dCat',data.s3_last_poll_category||'—');d('dHttpErr',data.s3_last_http_error||'—');
}
function render(){
 if(!checkSession())return;
 historyView?.setReady(gateUnlocked&&connected&&subscribed);
 $('sessionRemaining').textContent=gateUnlocked&&sessionDeadline?ageText(Math.max(0,sessionDeadline-Date.now())):'—';
 $('clock').textContent='· '+trDate();
 const live=!!verifiedConnection(),thermoLive=thermoPacketCurrent()&&!thermoSnapshot.retained;
 const wolOnline=connected&&subscribed&&!(gateway&&gateway.online===false)&&(thermoLive||recent(gateway)||recent(snapshot));
 indicator('mqttState',connected?(subscribed?'Bağlı':'Abonelik bekleniyor'):'Bağlı değil',connected&&subscribed?'live':'');
 indicator('wolState',wolOnline?'Çevrimiçi':gateway?.online===false?'Çevrimdışı':'Doğrulanmadı',wolOnline?'live':gateway?.online===false?'warning':'');
 indicator('c3State',live?'Çevrimiçi':recent(snapshot)&&snapshot.c3_reachable===false?'Erişilemiyor':'Doğrulanmadı',live?'live':recent(snapshot)&&snapshot.c3_reachable===false?'warning':'');
 const newestAge=Math.min(sourceAge(snapshot),thermoPacketAge());
 indicator('telemetryAge',finite(newestAge)?ageText(Math.max(0,newestAge)):'—');
 const old=data;data=live?snapshot.status:null;statusRxAt=live?snapshot.observed_at*1000:0;
 $('legacyBtn').classList.toggle('active',data?.mode==='LEGACY');$('autoBtn').classList.toggle('active',data?.mode==='AUTO_RF');
 $('weeklyLauncher').disabled=!live;
 $('modeNote').textContent=!data?'Canlı C3 verisi yok · kontrol yerel cihazda':data.mode==='AUTO_RF'?'Otomatik · RF '+(data.auto_seq_active?'gönderimleri sürüyor':'izleniyor'):'Legacy · AA76 tekrar durumu izleniyor';
 if(!data&&old){closeOverlay('weeklyOverlay');closeOverlay('chartOverlay');}
 renderRooms();renderDiagnostics();renderThermometers();
}
function ingest(topic,payload,meta={}){
 let x;try{x=JSON.parse(payload);}catch{return;}
 if(!x||x.schema!==1)return;
 const rxAt=Date.now(),retained=!!meta.retain;
 if(topic===GATEWAY_TOPIC){
  if(Object.prototype.hasOwnProperty.call(x,'source_online')){
   if(!validThermoPacket(x)||thermoSnapshot&&x.ts<thermoSnapshot.ts)return;
   // Current WOL format supersedes legacy gateway status, including old LWT.
   if(thermoSnapshot&&x.ts===thermoSnapshot.ts&&!thermoSnapshot.retained&&retained)return;
   thermoSnapshot={...x,rxAt,retained};gateway=null;
   if(!retained)msg('Canlı WOL telemetrisi alınıyor.');
   render();return;
  }
  if(typeof x.online!=='boolean')return;
  // Offline LWT may have no timestamp. It is negative evidence only.
  if(x.online===true&&(!finite(x.observed_at)||x.observed_at*1000>Date.now()+5000))return;
  gateway={...x,rxAt,retained};if(x.online===false)thermoSnapshot=null;
 }else if(topic===STATUS_TOPIC){
  if(!finite(x.observed_at)||x.observed_at<=0||x.observed_at*1000>Date.now()+5000||typeof x.c3_reachable!=='boolean')return;
  if(x.c3_reachable&&(!x.status||!['LEGACY','AUTO_RF'].includes(x.status.mode)||typeof x.status.fw!=='string'||!Array.isArray(x.status.rooms)||x.status.rooms.length!==3))return;
  if(snapshot&&x.observed_at<snapshot.observed_at)return;
  snapshot={...x,rxAt,retained};if(verifiedConnection()){
   x.status.rooms.forEach((r,i)=>{if(r?.sensor_ok===true&&finite(r.temp)&&finite(r.temp_age_ms)&&ageSince(r.temp_age_ms)<SENSOR_STALE_MS){
    const t=Math.floor(x.observed_at-r.temp_age_ms/1000),h=history[i];if(!h.length||t>h[h.length-1][0])h.push([t,r.temp]);while(h.length&&h[0][0]<Date.now()/1000-7200)h.shift();
   }});
  }
 }
 render();if(chartRoom>=0&&verifiedConnection())drawTemperature(history[chartRoom]);
}
// The broker validates the password. Never embed the real password in GitHub Pages.
const AUTO_LOGIN_DELAY_MS=3000;
let gateUnlocked=false, loginTimer=null, autoLoginTimer=null;
let sessionDeadline=0, sessionTimer=null, sessionExpired=false;
function checkSession(){
 if(sessionExpired)return false;
 if(sessionDeadline&&Date.now()>=sessionDeadline){
  sessionExpired=true;
  disconnect('15 dakikalık izleme süresi doldu. Yeniden izlemek için sayfayı kapatıp açın veya yenileyin.');
  $('loginSubmit').disabled=true;$('loginPassword').disabled=true;$('forgetPassword').disabled=true;
  try{window.close();}catch{}
  return false;
 }
 return true;
}
function requestThermoTelemetry(){
 if(!checkSession()||!gateUnlocked||!connected||!subscribed||!client)return;
 const now=Math.floor(Date.now()/1000), end=Math.floor(sessionDeadline/1000);
 if(end<=now)return;
 const instance=client;
 instance.publish(REQUEST_TOPIC,'view-v1:'+(document.hidden?'B':'V')+':'+now+':'+end)
  .catch(()=>{if(client===instance&&checkSession())msg('Telemetri isteği onaylanamadı; yeniden denenecek.');});
}
function readRememberedPassword(){try{return localStorage.getItem(REMEMBER_PASSWORD_KEY)||'';}catch{return '';}}
function rememberPassword(password){try{localStorage.setItem(REMEMBER_PASSWORD_KEY,password);return readRememberedPassword()===password;}catch{return false;}}
function forgetRememberedPassword(){try{localStorage.removeItem(REMEMBER_PASSWORD_KEY);return !readRememberedPassword();}catch{return false;}}
function gateMessage(text,error=false){$('loginMessage').textContent=text;$('loginMessage').classList.toggle('error',error);}
function refreshGate(busy=false){
 if(sessionExpired)return;
 const remembered=!!readRememberedPassword();
 $('passwordRow').hidden=remembered;
 $('loginPassword').required=!remembered;
 $('loginPassword').disabled=busy;
 $('loginSubmit').disabled=busy;
 $('loginSubmit').textContent=busy?'Bağlanıyor…':remembered?'Bağlan':'Giriş Yap';
 $('forgetPassword').hidden=!remembered;
 $('forgetPassword').disabled=busy;
}
function showGate(text='',error=false){
 gateUnlocked=false;$('app').hidden=true;$('loginGate').hidden=false;
 $('loginPassword').value='';refreshGate();gateMessage(text,error);
}
function showApp(){
 sessionDeadline=Date.now()+SESSION_MS;
 clearTimeout(sessionTimer);sessionTimer=setTimeout(checkSession,SESSION_MS);
 gateUnlocked=true;$('loginGate').hidden=true;$('app').hidden=false;
 $('loginPassword').value='';gateMessage('');$('mqttSettings').open=false;
}
function cancelAutoLogin(){clearTimeout(autoLoginTimer);autoLoginTimer=null;}
function scheduleRememberedLogin(){
 if(sessionExpired||client||autoLoginTimer!==null||!readRememberedPassword())return;
 refreshGate();gateMessage('Kayıtlı şifre ile 3 saniye sonra bağlanılıyor…');
 autoLoginTimer=setTimeout(()=>{autoLoginTimer=null;const password=readRememberedPassword();if(password)connectPassword(password);else showGate('Kayıtlı şifre silindi.');},AUTO_LOGIN_DELAY_MS);
}
function resetConnection(){
 cancelAutoLogin();clearTimeout(loginTimer);loginTimer=null;clearTimeout(sessionTimer);sessionTimer=null;sessionDeadline=0;
 historyView?.reset();
 const old=client;client=null;old?.stop();connected=false;subscribed=false;snapshot=null;gateway=null;thermoSnapshot=null;
 history.forEach(h=>h.length=0);
 closeOverlay('weeklyOverlay');closeOverlay('chartOverlay');render();
}
function disconnect(text='MQTT bağlantısı kapalı.',error=false){
 resetConnection();msg(text);showGate(text,error);
}
function forgetAndLock(){
 const removed=forgetRememberedPassword();disconnect(removed?'Kayıtlı şifre silindi.':'Şifre silinemedi. Tarayıcıdan site verilerini temizleyin.',!removed);
}
function connectPassword(password){
 if(sessionExpired||client||!password)return;
 cancelAutoLogin();
 refreshGate(true);gateMessage('Güvenli MQTT bağlantısı kuruluyor…');
 try{
 const instance=new MqttWssClient({url:BROKER,username:USERNAME,password,clientId:'thermo-web-'+Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join(''),
  onConnect(){
   if(client!==instance||!checkSession())return;
   historyView?.reset();
   connected=true;subscribed=false;snapshot=null;gateway=null;thermoSnapshot=null;
   instance.subscribe([STATUS_TOPIC,GATEWAY_TOPIC],ok=>{
    if(client!==instance||!checkSession())return;
    if(!ok){disconnect('MQTT konu aboneliği reddedildi. Hesap izinlerini kontrol edin.',true);return;}
    clearTimeout(loginTimer);loginTimer=null;
    subscribed=true;
    if(!gateUnlocked){const saved=rememberPassword(password);showApp();msg(saved?'Bağlandı. Canlı WOL telemetrisi bekleniyor.':'Bağlandı. Tarayıcı şifreyi kaydedemedi.');}
    else msg('Bağlandı. Canlı WOL telemetrisi bekleniyor.');
    requestThermoTelemetry();render();
   });
   render();
  },
  onDisconnect(reason){
   if(client!==instance)return;
   historyView?.reset();
   connected=false;subscribed=false;snapshot=null;gateway=null;thermoSnapshot=null;
   if(!gateUnlocked||!instance.running){disconnect(reason,true);return;}
   msg(reason);render();
  },
  onError(reason){
   if(client!==instance)return;
   if(reason.includes('Kullanıcı adı veya şifre hatalı')||reason.includes('Yetkisiz bağlantı')){
    if(readRememberedPassword()===password)forgetRememberedPassword();
    disconnect('Şifre hatalı veya MQTT hesabı yetkisiz.',true);
   }else if(!gateUnlocked){disconnect(reason,true);}
   else msg(reason);
  },
  onMessage(topic,payload,meta){if(client===instance&&gateUnlocked&&subscribed&&checkSession()){if(topic===HISTORY_RESPONSE_TOPIC)historyView?.handle(payload,meta);else ingest(topic,payload,meta);}}
 });
 client=instance;loginTimer=setTimeout(()=>{if(client===instance&&!gateUnlocked)disconnect('MQTT giriş veya abonelik zaman aşımı. Tekrar deneyin.',true);},25000);
 instance.start();
 }catch(e){disconnect('MQTT bağlantısı başlatılamadı.',true);}
}
$('loginForm').onsubmit=e=>{e.preventDefault();connectPassword(readRememberedPassword()||$('loginPassword').value);};
$('disconnect').onclick=()=>disconnect();
$('forgetPassword').onclick=forgetAndLock;
$('forgetInApp').onclick=forgetAndLock;
window.addEventListener('storage',e=>{if(sessionExpired)return;if(e.key===REMEMBER_PASSWORD_KEY||e.key===null){
 if(!readRememberedPassword()&&(gateUnlocked||autoLoginTimer!==null))disconnect('Kayıtlı şifre silindi.');
 else if(!client)refreshGate();
}});
$('weeklyLauncher').onclick=()=>{if(!verifiedConnection())return;renderSavedWeek($('weeklyOverview'),[0,1,2]);openOverlay('weeklyOverlay');};
$('closeWeekly').onclick=()=>closeOverlay('weeklyOverlay');$('closeChart').onclick=()=>closeOverlay('chartOverlay');
for(const id of ['weeklyOverlay','chartOverlay'])$(id).onclick=e=>{if(e.target===$(id))closeOverlay(id);};
window.addEventListener('offline',()=>{if(!checkSession())return;if(!gateUnlocked){disconnect('Tarayıcı çevrimdışı.',true);return;}historyView?.reset();client?.stop();connected=false;subscribed=false;snapshot=null;gateway=null;thermoSnapshot=null;msg('Tarayıcı çevrimdışı.');render();});
window.addEventListener('online',()=>{if(!checkSession())return;if(client&&!client.running){msg('MQTT yeniden bağlanıyor…');client.start();}else if(!client&&readRememberedPassword())scheduleRememberedLogin();});
document.addEventListener('visibilitychange',()=>{if(checkSession()){requestThermoTelemetry();if(!document.hidden)render();}});
window.addEventListener('pageshow',()=>{if(checkSession())requestThermoTelemetry();});
if(typeof ThermoHistoryView==='function')historyView=new ThermoHistoryView({
 client:()=>client,ready:()=>gateUnlocked&&connected&&subscribed&&checkSession(),
 deadline:()=>sessionDeadline,open:()=>openOverlay('historyOverlay'),close:()=>closeOverlay('historyOverlay')
});
initRooms();initThermometers();render();setInterval(render,1000);
setInterval(requestThermoTelemetry,REQUEST_MS);
refreshGate();scheduleRememberedLogin();
function renderSavedWeek(container,indices){
 container.textContent='';
 if(!data?.rooms){let p=document.createElement('p');p.className='weeklyEmpty';p.textContent='C3 programı henüz okunamadı.';container.appendChild(p);return}
 for(const ri of indices){
  const r=data.rooms[ri],block=document.createElement('section');block.className='weeklyRoom';
  const h=document.createElement('h3');h.className='weeklyRoomTitle';h.textContent=NAMES[ri];block.appendChild(h);
  const rows=document.createElement('div');rows.className='weeklyRows';
  for(let d=0;d<7;d++){
   const row=document.createElement('div');row.className='weeklyDay';
   const day=document.createElement('span');day.className='weeklyDayName';day.textContent=DAYS[d];row.appendChild(day);
   const slots=document.createElement('div');slots.className='weeklySlots';
   const program=Array.isArray(r?.week?.[d])?r.week[d]:[];
   for(let si=0;si<2;si++){
    const p=program[si],tag=document.createElement('span');
    const valid=p&&Number.isFinite(Number(p.start))&&Number.isFinite(Number(p.end))&&Number.isFinite(Number(p.target));
    const active=valid&&!!p.on&&Number(p.end)>Number(p.start);
    tag.className='weeklyTag'+(active?'':' disabled');
    tag.textContent=!valid?'—':(active?'':'Kapalı · ')+hm(Number(p.start))+'–'+hm(Number(p.end))+' · '+Number(p.target).toFixed(1)+'°';
    slots.appendChild(tag);
   }
   row.appendChild(slots);rows.appendChild(row);
  }
  block.appendChild(rows);container.appendChild(block);
 }
}

function drawTemperature(points){
 const canvas=$('tempChart'),bounds=canvas.getBoundingClientRect();
 const w=Math.max(260,Math.floor(bounds.width)),h=218,dpr=Math.min(2,window.devicePixelRatio||1);
 canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
 const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
 const left=44,right=w-10,top=14,bottom=h-29;
 const now=Math.floor(Date.now()/1000),start=now-7200;
 points=points.filter(p=>Array.isArray(p)&&p.length>=2&&Number.isFinite(Number(p[0]))&&Number.isFinite(Number(p[1]))&&p[0]>=start-120&&p[0]<=now+120).sort((a,b)=>a[0]-b[0]);
 if(!points.length){$('chartStatus').textContent='Bu oda için son 2 saatte kayıtlı sıcaklık ölçümü yok.';return}
 let lo=Math.min(...points.map(p=>p[1])),hi=Math.max(...points.map(p=>p[1]));
 let mid=(lo+hi)/2,span=Math.max(1.2,hi-lo+0.6);lo=mid-span/2;hi=mid+span/2;
 const x=t=>left+(Math.max(start,Math.min(now,t))-start)/7200*(right-left);
 const y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);
 ctx.font='11px -apple-system,system-ui,sans-serif';ctx.lineWidth=1;
 for(let j=0;j<=4;j++){
  let yy=top+(bottom-top)*j/4,v=hi-(hi-lo)*j/4;
  ctx.strokeStyle='#e5edf3';ctx.beginPath();ctx.moveTo(left,yy);ctx.lineTo(right,yy);ctx.stroke();
  ctx.fillStyle='#678098';ctx.textAlign='right';ctx.fillText(v.toFixed(1)+'°',left-7,yy+4);
 }
 ctx.strokeStyle='#cbd9e5';ctx.beginPath();ctx.moveTo(left,top);ctx.lineTo(left,bottom);ctx.lineTo(right,bottom);ctx.stroke();
 for(let i=0;i<=2;i++){
  const t=start+i*3600,xx=x(t);ctx.fillStyle='#70859b';ctx.textAlign=i===0?'left':i===2?'right':'center';
  ctx.fillText(clockLabels.format(new Date(t*1000)),xx,bottom+18);
 }
 ctx.strokeStyle='#ce6772';ctx.lineWidth=2.5;ctx.lineJoin='round';ctx.lineCap='round';ctx.beginPath();
 points.forEach((p,i)=>{const xx=x(p[0]),yy=y(p[1]);i?ctx.lineTo(xx,yy):ctx.moveTo(xx,yy)});ctx.stroke();
 const latest=points[points.length-1];ctx.fillStyle='#c65360';ctx.beginPath();ctx.arc(x(latest[0]),y(latest[1]),3.5,0,2*Math.PI);ctx.fill();
 $('chartStatus').textContent=points.length+' ölçüm · Son '+Number(latest[1]).toFixed(1)+' °C · MQTT oturumu';
}
