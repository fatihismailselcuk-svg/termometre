const assert=require('node:assert/strict'),{webcrypto}=require('node:crypto');
const {parseRow,seriesFor,View,REQUEST,RESPONSE}=require('../history.js');
const rows=[
 parseRow('1,1798719200,1,10,24.35,28.60,-51,1'),
 parseRow('2,1798719260,1,12,24.40,28.40,-53,1'),
 parseRow('3,1798719290,1,1,0,0,-52,0'), // reset, invalid temp but RSSI valid
 parseRow('4,1798719320,1,2,24.50,29.00,-54,1'),
 parseRow('5,0,2,2,-327.68,655.35,-127,0'),
];
assert(rows.every(Boolean));
assert.equal(parseRow('1,1798719200,5,10,24.35,28.60,-51,1'),null);
assert.equal(seriesFor(rows,'temp',900)[0].length,3);
assert.equal(seriesFor(rows,'rh',900)[0].length,3);
assert.equal(seriesFor(rows,'rssi',900)[0].length,4);
assert.equal(seriesFor(rows,'rssi',0)[1].length,0);
assert(seriesFor(rows,'loss',900)[0].some(x=>x[1]>0));
const single=seriesFor(rows.slice(0,2),'loss',900)[0];assert.equal(single[0][1],50);
const nodes=new Map();const ctx=new Proxy({}, {get:(obj,k)=>obj[k]||(()=>{}),set:(obj,k,v)=>(obj[k]=v,true)});
const element=id=>{if(!nodes.has(id))nodes.set(id,{value:id==='historyRange'?'900':id==='historyMetric'?'temp':'',checked:true,disabled:false,hidden:false,style:{},clientWidth:320,getContext:()=>ctx});return nodes.get(id);};
global.document={getElementById:element};global.addEventListener=()=>{};
Object.defineProperty(global,'crypto',{value:webcrypto,configurable:true});
let opened=false,ready=true,published=[],subscribed=[],client={publish(topic,payload){published.push({topic,payload});return Promise.resolve();},subscribe(topics,cb){subscribed.push(topics);cb(true);}};
const v=new View({ready:()=>ready,client:()=>client,deadline:()=>Date.now()+900000,open:()=>{opened=true;},close:()=>{opened=false;}});
element('historyLauncher').onclick();assert(opened);assert.equal(element('historyMetric').value,'temp');
element('historyFetch').onclick();assert.equal(published[0].topic,REQUEST);assert.equal(subscribed[0][0],RESPONSE);
const req=v.req;const t=req.now-30;
const line='1,'+t+',1,10,24.35,28.60,-51,1\n';
v.handle('h1|other|D|0\n'+line,{});assert.equal(v.req.rows.length,0);
v.handle('h1|'+req.id+'|D|0\n'+line,{retain:true});assert.equal(v.req.rows.length,0);
v.handle('h1|'+req.id+'|D|0\n'+line,{});assert.equal(v.req.rows.length,1);
v.handle('h1|'+req.id+'|E|1|1|0|0',{});assert.equal(v.rows.length,1);assert.equal(v.req,null);assert(!element('historyDownload').disabled);
const n=published.length;for(const m of ['rh','loss','rssi','temp']){element('historyMetric').value=m;element('historyMetric').onchange();}
assert.equal(published.length,n);
element('historyRange').value='28800';element('historyRange').onchange();assert.equal(v.rows.length,0);
element('historyFetch').onclick();assert.equal(subscribed.length,1);
const second=v.req;assert.equal(second.span,28800);assert(published.at(-1).payload.includes(':28800:'));v.handle('h1|'+second.id+'|D|1\n'+line,{});assert.equal(v.req,null);assert.match(element('historyStatus').textContent,/eksik/);
assert(published.at(-1).payload.endsWith(':cancel'));
element('historyFetch').onclick();element('closeHistory').onclick();assert(!opened);assert(published.at(-1).payload.endsWith(':cancel'));
v.reset();assert.equal(v.rows.length,0);assert(element('historyDownload').disabled);
console.log('PASS: history time range, temperature default, all four selectable metrics without re-request, sequence-gap loss estimate/reset, chunk ordering and count, retained/other ID ignored, cancel and session reset');
