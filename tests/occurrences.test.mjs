import test from 'node:test';
import assert from 'node:assert/strict';
import {
 META_KEY, migrateState, instanceKey, recordKey, occurrence, occurrencesForDate, periodOccurrences,
 scheduledOn, applyOccurrence, overdueOccurrences, completionHistory, summarizeLoad, prepareTaskEdit,
 weekStart, monthStart, monthEnd
} from '../public/occurrences.mjs';

const TODAY='2026-12-16', TOMORROW='2026-12-17';
const daily={id:'G1',title:'Örnek görev',category:'Ev',frequency:'Günlük',owner:'Kişi1',minutes:30,active:true};
const weekly={...daily,id:'G2',frequency:'Haftalık',day:3};
const twice={...daily,id:'G3',frequency:'Haftada 2',day:3,day2:5};
const monthly={...daily,id:'G4',frequency:'Aylık',monthDay:31};
const fixture=(tasks=[daily],done={})=>({tasks:structuredClone(tasks),done:structuredClone(done),reviews:[{id:'r1',change:'Bir karar'}],capacity:{Kişi1:10,Kişi2:12},people:{Kişi1:'Bir',Kişi2:'İki'}});
const complete=(s,id,date,opts={})=>applyOccurrence(s,id,date,{action:'complete',completedBy:'Kişi2',completedDate:TODAY,actualMinutes:20,recordedAt:'2026-12-16T10:00:00Z',...opts},TODAY);

test('migration preserves old flags, task definitions, decisions and names; idempotent',()=>{
 const s=fixture([daily],{'G1@2026-12-14':true});const prior=structuredClone(s);
 migrateState(s,TODAY); migrateState(s,TOMORROW);
 assert.deepEqual(s.tasks,prior.tasks);assert.deepEqual(s.reviews,prior.reviews);assert.deepEqual(s.people,prior.people);
 assert.equal(s.done['G1@2026-12-14'],true);assert.equal(s.done[META_KEY].trackingFrom,TODAY);
 const h=completionHistory(s)[0]; assert.equal(h.done,true);assert.equal(h.completedBy,null);assert.equal(h.completedDate,null);assert.equal(h.actualMinutes,null);
});
test('one-day delegation does not change permanent ownership or next daily instance',()=>{
 const s=migrateState(fixture(),TODAY);
 const o=applyOccurrence(s,'G1',TODAY,{action:'plan',plannedBy:'Kişi2'},TODAY);
 assert.equal(o.plannedBy,'Kişi2');assert.equal(o.owner,'Kişi1');assert.equal(s.tasks[0].owner,'Kişi1');
 assert.equal(occurrence(s,'G1',TOMORROW).plannedBy,'Kişi1');
 assert.equal(occurrence(s,'G1',TODAY).done,false);
 assert.equal(s.done[instanceKey('G1',TODAY)],undefined);
});
test('actual performer, date and time recorded independently from planned role',()=>{
 const s=migrateState(fixture(),TODAY);
 const o=complete(s,'G1',TODAY);
 assert.equal(o.done,true);assert.equal(o.plannedBy,'Kişi1');assert.equal(o.completedBy,'Kişi2');
 assert.equal(o.completedDate,TODAY);assert.equal(o.actualMinutes,20);assert.equal(s.done[instanceKey('G1',TODAY)],true);
 assert.equal(occurrence(s,'G1',TOMORROW).done,false);
});
test('weekly, twice-weekly and month-end schedules create distinct occurrences',()=>{
 const s=fixture([weekly,twice,monthly]);
 assert.deepEqual(occurrencesForDate(s,TODAY).map(x=>x.id),['G2','G3']);
 complete(s,'G3',TODAY);
 assert.equal(occurrence(s,'G3','2026-12-18').done,false);
 assert.equal(scheduledOn(monthly,'2026-02-28'),true);
 assert.equal(scheduledOn(monthly,'2026-02-27'),false);
 assert.equal(periodOccurrences(s,'2026-12-14','2026-12-20').length,3);
 assert.equal(monthStart(TODAY),'2026-12-01');assert.equal(monthEnd(TODAY),'2026-12-31');assert.equal(weekStart(TODAY),'2026-12-14');
});
test('postponement moves one occurrence and same-day collision keeps both instances',()=>{
 const s=migrateState(fixture(),TODAY);
 applyOccurrence(s,'G1',TODAY,{action:'plan',dueDate:TOMORROW,plannedBy:'Kişi2'},TODAY);
 assert.equal(occurrencesForDate(s,TODAY).length,0);
 const next=occurrencesForDate(s,TOMORROW);assert.equal(next.length,2);
 assert.notEqual(next[0].key,next[1].key);
 complete(s,'G1',TODAY);
 const items=occurrencesForDate(s,TOMORROW);
 assert.equal(items.filter(x=>x.done).length,1);
 assert.equal(items.find(x=>x.scheduledDate===TODAY).completedBy,'Kişi2');
});
test('completion may happen earlier or later; no future completion or invalid performer',()=>{
 const s=migrateState(fixture(),TODAY);
 assert.throws(()=>complete(s,'G1',TODAY,{completedDate:TOMORROW}),/tarihi/);
 assert.throws(()=>complete(s,'G1',TODAY,{completedBy:'someone'}),/kişiyi/);
 assert.throws(()=>complete(s,'G1',TODAY,{actualMinutes:-1}),/süre/);
 const o=complete(s,'G1',TOMORROW,{completedDate:TODAY,actualMinutes:''});
 assert.equal(o.completedDate,TODAY);assert.equal(o.actualMinutes,null);assert.equal(o.dueDate,TOMORROW);
});
test('undo preserves plan and original date but clears completion metadata',()=>{
 const s=migrateState(fixture(),TODAY);
 applyOccurrence(s,'G1',TODAY,{action:'plan',plannedBy:'Kişi2',dueDate:TOMORROW},TODAY);
 complete(s,'G1',TODAY);
 assert.throws(()=>applyOccurrence(s,'G1',TODAY,{action:'plan',dueDate:TODAY},TODAY),/geri alın/);
 const o=applyOccurrence(s,'G1',TODAY,{action:'undo'},TODAY);
 assert.equal(o.done,false);assert.equal(o.plannedBy,'Kişi2');assert.equal(o.dueDate,TOMORROW);assert.equal(o.completedBy,null);
 assert.equal(completionHistory(s).length,0);
});
test('overdue generation uses migration date, ignores completed and moved future items',()=>{
 const s=migrateState(fixture(), '2026-12-14');
 assert.deepEqual(overdueOccurrences(s,TODAY).map(o=>o.scheduledDate),['2026-12-14','2026-12-15']);
 complete(s,'G1','2026-12-14');
 applyOccurrence(s,'G1','2026-12-15',{action:'plan',dueDate:TOMORROW},TODAY);
 assert.equal(overdueOccurrences(s,TODAY).length,0);
});
test('history retains recorded snapshots after template owner, title and schedule change',()=>{
 const s=migrateState(fixture(),TODAY);complete(s,'G1',TODAY);
 s.tasks[0].owner='Kişi2';s.tasks[0].title='Yeni görev adı';s.tasks[0].active=false;
 const old=completionHistory(s)[0];assert.equal(old.owner,'Kişi1');assert.equal(old.title,'Örnek görev');assert.equal(old.completedBy,'Kişi2');
 assert.equal(occurrencesForDate(s,TODAY).length,1);
});
test('load uses changed planned owner and actual completion date; unknown duration excluded',()=>{
 const s=migrateState(fixture(),TODAY);
 applyOccurrence(s,'G1',TODAY,{action:'plan',plannedBy:'Kişi2',dueDate:TOMORROW},TODAY);
 complete(s,'G1',TODAY,{completedDate:TODAY,actualMinutes:25});
 const a=summarizeLoad(s,TODAY,TODAY);assert.equal(a.planned.Kişi1,0);assert.equal(a.actual.Kişi2,25);
 const b=summarizeLoad(s,TOMORROW,TOMORROW);assert.equal(b.planned.Kişi1,30);assert.equal(b.planned.Kişi2,30);assert.equal(b.actual.Kişi2,0);
 complete(s,'G1',TOMORROW,{actualMinutes:''});
 assert.equal(summarizeLoad(s,TODAY,TODAY).unknownMinutes,1);
});
test('new routine cannot retroactively generate overdue tasks before activation',()=>{
 const s=migrateState(fixture([{...daily,active:false}]),'2026-12-10');
 s.tasks[0]=prepareTaskEdit(s.tasks[0],{...daily,active:true},TODAY);
 assert.equal(s.tasks[0].scheduleFrom,TODAY);assert.equal(overdueOccurrences(s,TODAY).length,0);
});
test('old JSON can be copied round-trip without losing new occurrence records',()=>{
 const s=migrateState(fixture(),TODAY);complete(s,'G1',TODAY);
 const restored=JSON.parse(JSON.stringify(s));assert.equal(restored.done[recordKey('G1',TODAY)].completedBy,'Kişi2');
 assert.deepEqual(completionHistory(restored),completionHistory(s));
});
