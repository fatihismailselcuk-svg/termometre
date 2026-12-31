'use strict';
(function(root){
 const REQUEST='ev/termometre/history/request', RESPONSE='ev/termometre/history/response';
 const COLORS=['#2176b8','#d57b22','#25815a','#8558b1'];
 const LABELS={temp:'Sıcaklık (°C)',rh:'Nem (%)',loss:'Tahmini paket kaybı (%)',rssi:'RSSI (dBm)'};
 const MAX_ROWS=12288, MAX_PARTS=1500;
 const $=id=>document.getElementById(id);
 function parseRow(line){
  const f=line.split(',');
  if(f.length!==8||!f.every(x=>/^-?\d+(?:\.\d+)?$/.test(x)))return null;
  const [ordinal,ts,id,seq,temp,rh,rssi,valid]=f.map(Number);
  if(![ordinal,ts,id,seq,rssi,valid].every(Number.isInteger)||ordinal<1||ordinal>4294967295||ts<0||ts>4294967295||id<1||id>4||seq<0||seq>4294967295||temp<-327.68||temp>327.67||rh<0||rh>655.35||rssi<-127||rssi>20||(valid!==0&&valid!==1)||(valid&&(temp<-45||temp>130||rh>100)))return null;
  return {ordinal,ts,id,seq,temp,rh,rssi,valid:!!valid};
 }
 function seriesFor(rows,metric,span){
  const series=[[],[],[],[]], prev=[null,null,null,null], buckets=[new Map(),new Map(),new Map(),new Map()];
  // Sequence-derived loss only: reset, duplicate, backward time and implausible gaps excluded.
  const width=(span===0?900:300);
  for(const r of rows){
   if(!r.ts)continue;
   const i=r.id-1;
   if(metric!=='loss'){
    if(metric==='rssi'||r.valid)series[i].push([r.ts,r[metric]]);
    continue;
   }
   const old=prev[i];prev[i]=r;
   if(!old||r.seq<=old.seq||r.ts<=old.ts)continue;
   const dt=r.ts-old.ts,delta=r.seq-old.seq;
   if(delta>Math.max(2,Math.ceil(dt/30)+2))continue;
   const t=Math.floor(r.ts/width)*width, b=buckets[i].get(t)||{lost:0,total:0,last:r.ts};
   b.lost+=delta-1;b.total+=delta;b.last=r.ts;buckets[i].set(t,b);
  }
  if(metric==='loss')buckets.forEach((m,i)=>{for(const b of m.values())if(b.total)series[i].push([b.last,100*b.lost/b.total]);});
  return series.map(a=>a.sort((x,y)=>x[0]-y[0]));
 }
 function draw(canvas,rows,metric,span,enabled,stamp){
  const w=Math.max(260,canvas.clientWidth||340),h=270,ratio=Math.min(2,root.devicePixelRatio||1);
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);canvas.style.height=h+'px';
  const c=canvas.getContext('2d');if(!c)return;
  c.scale(ratio,ratio);c.clearRect(0,0,w,h);c.font='11px system-ui';
  const ss=seriesFor(rows,metric,span), active=ss.filter((_,i)=>enabled[i]).flat();
  if(!active.length){c.fillStyle='#718399';c.textAlign='center';c.fillText('Seçilen ölçüt için kayıt yok',w/2,h/2);return;}
  let x0=span?stamp-span:active[0][0],x1=span?stamp:active[0][0],y0=Infinity,y1=-Infinity;
  for(const point of active){if(!span){x0=Math.min(x0,point[0]);x1=Math.max(x1,point[0]);}y0=Math.min(y0,point[1]);y1=Math.max(y1,point[1]);}
  if(x1<=x0){x0-=30;x1+=30;}
  if(metric==='loss'){y0=0;y1=Math.min(100,Math.max(5,Math.ceil(y1/5)*5));}
  else {const pad=Math.max(metric==='temp'?.3:1,(y1-y0)*.12);y0-=pad;y1+=pad;}
  const left=48,right=w-13,top=14,bottom=h-34;
  const X=t=>left+(t-x0)/(x1-x0)*(right-left),Y=y=>bottom-(y-y0)/(y1-y0)*(bottom-top);
  c.strokeStyle='#dae5ed';c.fillStyle='#60788d';c.textAlign='right';
  for(let j=0;j<=4;j++){const val=y0+(y1-y0)*j/4,y=Y(val);c.beginPath();c.moveTo(left,y);c.lineTo(right,y);c.stroke();c.fillText(val.toFixed(metric==='temp'?1:0),left-6,y+4);}
  const fmt=new Intl.DateTimeFormat('tr-TR',{timeZone:'Europe/Istanbul',...(x1-x0>86400?{day:'2-digit',month:'2-digit',hour:'2-digit'}:{hour:'2-digit',minute:'2-digit'})});
  c.textAlign='center';for(let j=0;j<=3;j++){const t=x0+(x1-x0)*j/3;c.fillText(fmt.format(new Date(t*1000)),X(t),bottom+18);}
  c.save();c.beginPath();c.rect(left,top,right-left,bottom-top);c.clip();
  ss.forEach((a,i)=>{if(!enabled[i]||!a.length)return;c.strokeStyle=COLORS[i];c.fillStyle=COLORS[i];c.lineWidth=1.5;c.beginPath();let last=null;
   for(const pt of a){const x=X(pt[0]),y=Y(pt[1]);if(!last||pt[0]-last[0]>(metric==='loss'?(span?600:1800):120))c.moveTo(x,y);else c.lineTo(x,y);last=pt;}
   c.stroke();if(a.length<140){for(const pt of a){c.beginPath();c.arc(X(pt[0]),Y(pt[1]),2.1,0,Math.PI*2);c.fill();}}
  });c.restore();
 }
 class View{
  constructor(api){
   this.api=api;this.req=null;this.rows=[];this.fetchTimer=null;this.active=false;this.subscribedClient=null;this.stamp=0;this.span=900;
   $('historyLauncher').onclick=()=>{this.active=true;this.api.open();$('historyMetric').value='temp';this.render();};
   $('closeHistory').onclick=()=>this.close();$('historyOverlay').onclick=e=>{if(e.target===$('historyOverlay'))this.close();};
   $('historyFetch').onclick=()=>this.fetch();$('historyMetric').onchange=()=>this.render();
   $('historyRange').onchange=()=>{if(this.req)this.cancel(true);this.rows=[];$('historyDownload').disabled=true;this.status('Seçilen dönem için Getir düğmesine basın.');this.render();};
   for(let i=1;i<=4;i++)$('histId'+i).onchange=()=>this.render();
   $('historyDownload').onclick=()=>this.download();
   root.addEventListener('resize',()=>{if(this.active)this.render();});
  }
  setReady(ready){$('historyLauncher').disabled=!ready;}
  status(t){$('historyStatus').textContent=t;}
  cancel(send=false){
   const r=this.req;this.req=null;clearTimeout(this.fetchTimer);this.fetchTimer=null;
   $('historyFetch').disabled=false;
   if(send&&r&&this.api.ready()&&r.client===this.api.client())r.client.publish(REQUEST,'h1:'+r.id+':cancel').catch(()=>{});
  }
  reset(){this.cancel(false);this.rows=[];this.subscribedClient=null;this.active=false;this.api.close();$('historyDownload').disabled=true;this.status('Aralığı seçip Getir düğmesine basın.');}
  close(){this.cancel(true);this.active=false;this.api.close();}
  fetch(){
   if(!this.api.ready()){this.status('MQTT bağlantısı bekleniyor.');return;}
   this.cancel(true);
   const client=this.api.client(),span=Number($('historyRange').value),now=Math.floor(Date.now()/1000),end=Math.floor(this.api.deadline()/1000);
   if(![0,900,3600,10800,28800].includes(span)||end<=now){this.status('İzleme oturumu sona erdi.');return;}
   const id=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join('');
   const r={id,client,span,now,end,next:0,rows:[],ordinal:0};
   this.req=r;$('historyFetch').disabled=true;this.status('Geçmiş veriler isteniyor…');
   const failed=msg=>{if(this.req!==r)return;this.cancel(false);this.status(msg);};
   this.fetchTimer=setTimeout(()=>failed('Geçmiş veri yanıtı alınamadı veya aktarım zaman aşımına uğradı. Tekrar deneyin.'),Math.min(125000,(end-now)*1000));
   const publish=()=>{if(this.req===r&&this.api.ready())client.publish(REQUEST,'h1:'+id+':'+span+':'+now+':'+end).catch(()=>failed('Geçmiş veri isteği gönderilemedi.'));};
   if(this.subscribedClient===client)publish();
   else try{client.subscribe([RESPONSE],ok=>{if(this.req!==r)return;if(ok){this.subscribedClient=client;publish();}else failed('Geçmiş veriler için EMQX abonelik izni gerekli.');});}
   catch{failed('Geçmiş veri aboneliği kurulamadı.');}
  }
  handle(payload,meta){
   const r=this.req;if(!r||meta?.retain||typeof payload!=='string'||payload.length>900)return;
   const nl=payload.indexOf('\n'),head=(nl<0?payload:payload.slice(0,nl)).split('|');
   if(head[0]!=='h1'||head[1]!==r.id)return;
   const failure=msg=>{this.cancel(true);this.status(msg);};
   if(head[2]==='D'){
    if(head.length!==4||!/^\d+$/.test(head[3])||Number(head[3])!==r.next||r.next>=MAX_PARTS||nl<0)return failure('Aktarımda eksik parça var. Tekrar Getir düğmesine basın.');
    const lines=payload.slice(nl+1).trimEnd().split('\n');
    for(const line of lines){const row=parseRow(line);if(!row||row.ordinal<=r.ordinal||r.rows.length>=MAX_ROWS||row.ts>r.now+5||(r.span&&(!row.ts||row.ts<r.now-r.span)))return failure('Geçersiz arşiv verisi.');r.rows.push(row);r.ordinal=row.ordinal;}
    r.next++;this.status(r.rows.length.toLocaleString('tr-TR')+' kayıt alındı…');return;
   }
   if(head[2]==='X'){return failure('Geçmiş aktarımı tamamlanamadı: '+String(head[3]||'hata'));}
   if(head[2]!=='E'||head.length!==7||!head.slice(3).every(x=>/^\d+$/.test(x))||nl>=0)return failure('Arşiv yanıtı geçersiz.');
   const [parts,count,unknown,truncated]=head.slice(3).map(Number);
   if(parts!==r.next||count!==r.rows.length||unknown>MAX_ROWS||truncated>1)return failure('Aktarım eksik; tekrar deneyin.');
   this.rows=r.rows;this.span=r.span;this.stamp=r.now;this.cancel(false);$('historyDownload').disabled=!this.rows.length;
   this.status(count.toLocaleString('tr-TR')+' kayıt · '+({0:'Tümü',900:'15 dk',3600:'60 dk',10800:'3 saat',28800:'8 saat'}[this.span])+(unknown?' · '+unknown+' saat bilgisi olmayan kayıt '+(this.span?'atlandı':'grafiğe alınmadı'):'')+(truncated?' · Aralık sınıra takıldı, Tümü ile deneyin.':''));
   this.render();
  }
  render(){
   if(!this.active)return;
   const metric=$('historyMetric').value||'temp';
   const enabled=[1,2,3,4].map(i=>$('histId'+i).checked);
   $('historyMetricLabel').textContent=LABELS[metric];
   $('historyLossNote').hidden=metric!=='loss';
   draw($('historyChart'),this.rows,metric,this.span,enabled,this.stamp);
  }
  download(){
   if(!this.rows.length)return;const csv='ordinal,utc_epoch,sensor_id,sequence,temp_c,humidity_percent,rssi_dbm,valid\n'+this.rows.map(r=>[r.ordinal,r.ts,r.id,r.seq,r.temp,r.rh,r.rssi,r.valid?1:0].join(',')).join('\n');
   const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='termometre_gecmis.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
 }
 if(typeof module!=='undefined')module.exports={parseRow,seriesFor,View,REQUEST,RESPONSE};
 else root.ThermoHistoryView=View;
})(typeof window!=='undefined'?window:globalThis);
