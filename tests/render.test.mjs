// Lightweight DOM/Firestore test doubles for markup and event wiring. No production credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import * as model from '../public/occurrences.mjs';

const source=readFileSync(new URL('../public/app.js',import.meta.url),'utf8').replace(/^import .*;$/gm,'');
const today=model.todayKey(),yesterday=model.shiftDay(today,-1),tomorrow=model.shiftDay(today,1);
const template={id:'Demo',title:'Test görevi',category:'Ev',owner:'Kişi1',frequency:'Günlük',active:true,minutes:30,day:1,day2:4,monthDay:1,mental:'Orta',criteria:'Test',suggestion:'Kişi1',backup:'',date:''};

function harness(){
  const handlers={},nodes=new Map(),alerts=[];
  function node(selector){
    if(!nodes.has(selector)) nodes.set(selector,{innerHTML:'',value:'',hidden:false,inert:false,open:false,textContent:'',
      addEventListener(){},focus(){},querySelector:node,showModal(){this.open=true},close(){this.open=false}});
    return nodes.get(selector);
  }
  let data={version:5,state:model.migrateState({tasks:[structuredClone(template)],done:{[model.instanceKey('Demo',model.shiftDay(today,-2))]:true},people:{Kişi1:'Birinci',Kişi2:'İkinci'},capacity:{Kişi1:'',Kişi2:''},reviews:[]},yesterday)};
  const listeners=[];
  const snapshot=()=>({exists:()=>true,data:()=>structuredClone(data),metadata:{hasPendingWrites:false,fromCache:false}});
  const document={querySelector:node,addEventListener:(name,fn)=>{handlers[name]=fn}};
  const ctx={...model,document,window:{SEED:[template]},structuredClone,TextEncoder,alert:s=>alerts.push(s),confirm:()=>true,console,Date,FormData:class{constructor(form){this.fields=form.fields||{}}get(k){return this.fields[k]??null}},
    firebaseConfig:{apiKey:'demo',projectId:'demo'},initializeApp:()=>({}),getAuth:()=>({}),getFirestore:()=>({}),doc:()=>({}),serverTimestamp:()=>new Date().toISOString(),
    onAuthStateChanged:(auth,cb)=>queueMicrotask(()=>cb({uid:'test-user',email:'tester@example.invalid'})),signOut:async()=>{},signInWithEmailAndPassword:async()=>{},sendPasswordResetEmail:async()=>{},
    runTransaction:async(db,cb)=>{let write;await cb({get:async()=>snapshot(),set:(_,value)=>{write=structuredClone(value)}});if(write){data=write;queueMicrotask(()=>listeners.forEach(l=>l(snapshot())))}},
    onSnapshot:(ref,opts,cb)=>{listeners.push(cb);queueMicrotask(()=>cb(snapshot()));return()=>{}},getDocFromServer:async()=>snapshot()
  };
  vm.runInNewContext(source,ctx);
  const tick=()=>new Promise(resolve=>setImmediate(resolve));
  const click=(dataset={},id='')=>handlers.click({target:{closest:()=>({dataset,id})}});
  const change=(id,value)=>handlers.change({target:{id,value,dataset:{}}});
  const form=()=>node('#instanceform');
  const submit=(fields,value)=>{form().fields=fields;form().onsubmit({preventDefault(){},target:form(),submitter:{value}})};
  return {node,click,change,submit,tick,alerts,get data(){return data}};
}
test('dashboard, date-specific transfer and completion, history, overdue, calendar and load render',async()=>{
 const h=harness();await h.tick();await h.tick();
 assert.match(h.node('#app').innerHTML,/Test görevi/);
 h.click({instance:'Demo',original:today,mode:'plan'});
 assert.match(h.node('#dlg').innerHTML,/Kalıcı sahip/);
 h.submit({plannedBy:'Kişi2',dueDate:today},'plan');await h.tick();
 assert.equal(h.data.state.tasks[0].owner,'Kişi1');
 assert.equal(model.occurrence(h.data.state,'Demo',today).plannedBy,'Kişi2');
 h.click({instance:'Demo',original:today,mode:'complete'});
 h.submit({plannedBy:'Kişi2',dueDate:today,completedBy:'Kişi2',completedDate:today,actualMinutes:'25'},'complete');await h.tick();
 assert.equal(model.occurrence(h.data.state,'Demo',today).completedBy,'Kişi2');
 assert.match(h.node('#app').innerHTML,/25 dk gerçekleşen/);
 h.click({nav:'history'});assert.match(h.node('#app').innerHTML,/2 tamamlanmış görev/);assert.match(h.node('#app').innerHTML,/Eski kayıt/);
 h.click({nav:'overdue'});assert.match(h.node('#app').innerHTML,/1 açık görev/);
 h.click({instance:'Demo',original:yesterday,mode:'plan'});h.submit({plannedBy:'Kişi1',dueDate:tomorrow},'plan');await h.tick();
 assert.match(h.node('#app').innerHTML,/0 açık görev/);
 h.click({nav:'calendar'});h.change('calendarDate',tomorrow);assert.equal((h.node('#app').innerHTML.match(/class="occ-card/g)||[]).length,2);
 h.click({calendarMode:'month'});h.click({calendarList:'period'});assert.match(h.node('#app').innerHTML,/month-grid/);
 h.click({nav:'load'});assert.match(h.node('#app').innerHTML,/25 dk/);
 h.click({nav:'settings'});assert.match(h.node('#app').innerHTML,/700 kB/);
 assert.equal(h.alerts.length,0);
});
