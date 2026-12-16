import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";
import { getFirestore, doc, runTransaction, onSnapshot, getDocFromServer, serverTimestamp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";
import { META_KEY, PEOPLE, todayKey, parseDay, validDay, shiftDay, weekStart, monthStart, monthEnd, dateRange, migrateState, trackingStart, occurrence, occurrencesForDate, periodOccurrences, applyOccurrence, overdueOccurrences, completionHistory, summarizeLoad, prepareTaskEdit } from "./occurrences.mjs";

(()=>{
const icons={today:'<path d="M3 10 12 3l9 7v10H3z"/><path d="M9 20v-7h6v7"/>',tasks:'<path d="M4 6h2m4 0h10M4 12h2m4 0h10M4 18h2m4 0h10"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18"/>',load:'<path d="M4 19V9m7 10V5m7 14v-7M2 21h20"/>',review:'<path d="M20 11a8 8 0 0 1-8 8H4l2-4a8 8 0 1 1 14-4Z"/>',settings:'<circle cx="12" cy="12" r="3"/><path d="m12 2 2 3 4 1 1 4 3 2-3 2-1 4-4 1-2 3-2-3-4-1-1-4-3-2 3-2 1-4 4-1z"/>'}
icons.overdue='<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>';
icons.history='<path d="M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5"/><path d="M12 7v5l4 2"/>';
const navItems=[['today','Bugün'],['tasks','Sorumluluklar'],['calendar','Takvim'],['overdue','Gecikenler'],['history','Geçmiş'],['load','İş yükü'],['review','Haftalık görüşme'],['settings','Ayarlar']]
const fresh=()=>({tasks:structuredClone(window.SEED).map(t=>({...t,active:false,day:1,day2:4,monthDay:1,date:'',owner:'Belirlenecek'})),done:{},reviews:[],capacity:{Kişi1:'',Kişi2:''},people:{Kişi1:'Kişi 1',Kişi2:'Kişi 2'}})
let state=fresh(), revision=0, currentUser=null, unsubscribe=null, session=0, saving=false, queued=null, initialized=false;
const gate=document.querySelector('#authGate'),layout=document.querySelector('#layout'),syncbar=document.querySelector('#syncbar'),syncstatus=document.querySelector('#syncstatus'),authMessage=document.querySelector('#authMessage'),loginform=document.querySelector('#loginform'),gateLogout=document.querySelector('#gateLogout');
let auth, db, ref;
const status=s=>syncstatus.textContent=s;
const gateState=(message,form=false,loggedIn=false)=>{gate.hidden=false;layout.hidden=true;syncbar.hidden=true;loginform.hidden=!form;gateLogout.hidden=!loggedIn;authMessage.textContent=message};
function acceptRemote(data) {
 if(!data||!Number.isInteger(data.version)||!Array.isArray(data.state?.tasks))throw Error('Geçersiz veri biçimi');
 state=migrateState(structuredClone(data.state));state.people??={Kişi1:'Kişi 1',Kişi2:'Kişi 2'};revision=data.version;
 if(dlg.open){dlg.close();alert('Ortak kayıt diğer cihazda değişti. Kaydedilmemiş düzenleme kapatıldı; lütfen yeniden açın.')}
 gate.hidden=true;layout.hidden=false;syncbar.hidden=false;initialized=true;
 status('Bulut ile eşitlendi · '+(currentUser?.email||''));render();
}
async function save(){
 if(!currentUser||!initialized||saving)return;
 const generation=session, uid=currentUser.uid, expected=revision, draft=migrateState(structuredClone(state));
 saving=true;layout.inert=true;status('Kaydediliyor…');
 let failed=false, newest=null;
 try {
   if(new TextEncoder().encode(JSON.stringify(draft)).byteLength>700000)throw Error('Kayıt alanı dolmak üzere. Önce yedek alın ve geçmişi arşivleyin.');
   await runTransaction(db,async tx=>{
     const snap=await tx.get(ref);
     if(!snap.exists()||snap.data().version!==expected)throw Error('CONFLICT');
     tx.set(ref,{version:expected+1,state:draft,updatedAt:serverTimestamp(),updatedBy:uid});
   });
   if(generation!==session)return;
   revision=expected+1;status('Bulut ile eşitlendi · '+currentUser.email);
 }catch(err){
   if(generation!==session)return;
   failed=true;
   try{const snapshot=await getDocFromServer(ref);if(snapshot.exists())newest=snapshot.data()}catch{}
   alert(err.message==='CONFLICT'?'Diğer cihazda kayıt değişti. Bu düzenleme kaydedilmedi; güncel veriyi açıp yeniden deneyin.':err.message?.startsWith('Kayıt alanı')?err.message+' Bu düzenleme kaydedilmedi.':'Kayıt yapılamadı. Bağlantıyı veya izinleri kontrol edin. Düzenleme kaydedilmedi.');
 }finally{
   if(generation===session){
     saving=false;layout.inert=false;
     if(queued&&(!newest||queued.version>newest.version))newest=queued;queued=null;
     if(newest&&(failed||newest.version>revision))acceptRemote(newest);
     else if(failed){initialized=false;gateState('Kayıt doğrulanamadı. Lütfen çıkış yapıp tekrar giriş yapın.',false,true);}
   }
 }
}
function startCloud(){
 if(!firebaseConfig.apiKey||firebaseConfig.apiKey.startsWith('REPLACE_')||!firebaseConfig.projectId){gateState('Kurulum gerekli: public/firebase-config.js dosyasını doldurun.');return;}
 try{
  const firebaseApp=initializeApp(firebaseConfig);auth=getAuth(firebaseApp);db=getFirestore(firebaseApp);ref=doc(db,'households','biz22');
  loginform.addEventListener('submit',async e=>{
    e.preventDefault();const submit=e.target.querySelector('button[type=submit]');submit.disabled=true;authMessage.textContent='Giriş yapılıyor…';
    try{await signInWithEmailAndPassword(auth,document.querySelector('#email').value.trim(),document.querySelector('#password').value);document.querySelector('#password').value='';}
    catch{authMessage.textContent='Giriş başarısız. E-posta, parola veya bağlantıyı kontrol edin.';}finally{submit.disabled=false}
  });
  document.querySelector('#resetPassword').onclick=async()=>{const email=document.querySelector('#email').value.trim();if(!email){authMessage.textContent='Önce e-posta adresinizi yazın.';return;}try{await sendPasswordResetEmail(auth,email);authMessage.textContent='Hesap uygunsa parola sıfırlama bağlantısı gönderildi.';}catch{authMessage.textContent='İstek tamamlanamadı. E-posta adresini ve bağlantıyı kontrol edin.';}};
  const logout=async()=>{if(saving)return;try{await signOut(auth)}catch{alert('Çıkış yapılamadı. Tekrar deneyin.')}};
  document.querySelector('#logout').onclick=logout;gateLogout.onclick=logout;
  onAuthStateChanged(auth,async user=>{
    const generation=++session;unsubscribe?.();unsubscribe=null;currentUser=user;initialized=false;saving=false;queued=null;revision=0;state=fresh();layout.inert=false;app.innerHTML='';nav.innerHTML='';if(dlg.open)dlg.close();view='today';filter='Tümü';search='';cat='Tümü';scope='Tümü';selected=dateKey(now());
    if(!user){gateState('E-posta ve parolanızla giriş yapın.',true);return;}
    gateState('Ortak kayıt güvenli biçimde yükleniyor…',false,true);
    try{
      await runTransaction(db,async tx=>{
        const snap=await tx.get(ref);
        if(!snap.exists())tx.set(ref,{version:1,state:migrateState(fresh()),updatedAt:serverTimestamp(),updatedBy:user.uid});
        else {
          const data=snap.data();
          if(!validDay(data.state?.done?.[META_KEY]?.trackingFrom)) {
            const upgraded=migrateState(structuredClone(data.state));
            if(new TextEncoder().encode(JSON.stringify(upgraded)).byteLength>700000)throw Error('Önce veriyi yedekleyip arşivleyin.');
            tx.set(ref,{version:data.version+1,state:upgraded,updatedAt:serverTimestamp(),updatedBy:user.uid});
          }
        }
      });
      if(generation!==session)return;
      unsubscribe=onSnapshot(ref,{includeMetadataChanges:true},snap=>{
        if(generation!==session||snap.metadata.hasPendingWrites||snap.metadata.fromCache)return;
        if(!snap.exists()){initialized=false;gateState('Ortak kayıt bulunamadı. Tekrar giriş yapın.',false,true);return}
        const data=snap.data();
        if(saving){if(!queued||data.version>queued.version)queued=data;return}
        if(!initialized||data.version>revision)acceptRemote(data);
      },()=>{if(generation===session){initialized=false;gateState('Bu hesaba erişim izni verilmemiş veya bağlantı kurulamadı.',false,true);}});
    }catch{if(generation===session)gateState('Bu hesaba erişim izni verilmemiş veya bağlantı kurulamadı. UID ve Firestore kurallarını kontrol edin.',false,true);}
  });
 }catch{gateState('Firebase yapılandırması okunamadı. Kurulum rehberini kontrol edin.')}
}
const now=()=>new Date(),dateKey=todayKey,parseDate=parseDay,dateText=d=>d.toLocaleDateString('tr-TR',{weekday:'long',day:'numeric',month:'long'}), fullDate=s=>validDay(s)?parseDate(s).toLocaleDateString('tr-TR',{day:'numeric',month:'short',year:'numeric'}):'Bilinmiyor';
let view='today',filter='Tümü',cat='Tümü',search='',scope='Tümü',selected=dateKey(now()),calendarMode='week',calendarList='day',calendarFreq='Tümü',historyFilter='Tümü',historyLimit=50,loadMode='week',loadDate=dateKey(now());
const owners=['Belirlenecek','Kişi1','Kişi2','Ortak','Dönüşümlü'],freqs=['Günlük','Haftada 2','Haftalık','Aylık','İhtiyaç halinde','Tek sefer'],freqN={'Günlük':7,'Haftada 2':2,'Haftalık':1,'Aylık':12/52,'İhtiyaç halinde':0,'Tek sefer':0},days=['Paz','Pzt','Sal','Çar','Per','Cum','Cmt']
const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const label=s=>state.people?.[s]||s;
const choice=(arr,v)=>arr.map(s=>'<option '+(s===v?'selected':'')+' value="'+E(s)+'">'+E(label(s))+'</option>').join('')
const active=()=>state.tasks.filter(t=>t.active);const getTask=id=>state.tasks.find(t=>t.id===id);const fmt=n=>n.toLocaleString('tr-TR',{maximumFractionDigits:1});
const forDate=d=>occurrencesForDate(state,d);
const today=()=>dateKey(now());
const who=v=>v?label(v):'Bilinmiyor';
const periodBounds=(mode,d)=>mode==='month'?[monthStart(d),monthEnd(d)]:[weekStart(d),shiftDay(weekStart(d),6)];
const matched=o=>filter==='Tümü'||o.plannedBy===filter;
const frequencyMatched=o=>calendarFreq==='Tümü'||o.frequency===calendarFreq;
const statusText=o=>o.done?'Tamamlandı':o.dueDate<today()?'Gecikti':o.dueDate!==o.scheduledDate?'Ertelendi':'Bekliyor';
function instanceButton(o,txt,cls='secondary small',mode='plan'){return '<button class="'+cls+'" data-instance="'+E(o.id)+'" data-original="'+E(o.scheduledDate)+'" data-mode="'+mode+'">'+txt+'</button>'}
const app=document.querySelector('#app'),nav=document.querySelector('#nav'),dlg=document.querySelector('#dlg')
function openView(v){view=v;filter='Tümü';search='';cat='Tümü';scope='Tümü';if(v==='history')historyLimit=50;render()}
function top(title,sub){return '<div class="top"><div><h1 class="title">'+E(title)+'</h1><p class="sub">'+E(sub)+'</p></div><span class="date">'+E(dateText(now()))+'</span></div>'}
function card(o,{showDate=false}={}){
  const st=statusText(o), cls=o.done?'done':o.dueDate<today()?'overdue':'';
  return '<article class="occ-card '+cls+'"><div class="occ-top"><div><h3>'+E(o.title)+'</h3><div class="meta"><span>'+E(o.category)+' · '+E(o.frequency)+' · '+fmt(o.plannedMinutes)+' dk plan</span></div></div><span class="chip '+(o.done?'done':o.dueDate<today()?'draft':'')+'">'+st+'</span></div>'+
  (showDate||o.dueDate!==o.scheduledDate?'<p class="occ-date">Planlanan: '+E(fullDate(o.scheduledDate))+(o.dueDate!==o.scheduledDate?' → '+E(fullDate(o.dueDate)):'')+'</p>':'')+
  '<div class="occ-people"><div><small>Kalıcı sahip</small><strong>'+E(who(o.owner))+'</strong></div><div><small>Bu tarih için</small><strong>'+E(who(o.plannedBy))+'</strong></div>'+(o.done?'<div><small>Tamamlayan</small><strong>'+E(who(o.completedBy))+'</strong></div>':'')+'</div>'+
  (o.done?'<p class="occ-date">'+(o.completedDate?'Gerçekleşti: '+E(fullDate(o.completedDate)):'Eski kayıt · gerçekleşme tarihi bilinmiyor')+' · '+(o.actualMinutes===null?'Süre girilmedi':fmt(o.actualMinutes)+' dk gerçekleşen')+'</p>':'')+
  '<div class="occ-actions">'+instanceButton(o,o.done?'Kaydı düzenle':'Bu tarihi düzenle')+(o.done?'':instanceButton(o,'Tamamla','small','complete'))+'</div></article>';
}
function banner(){return '<section class="banner"><div><h2>Ortak hayat, birlikte seçtiğimiz işler.</h2><p>İlk hafta tüm 121 görevi üstlenmeye çalışmayın. Envanterden öncelikli rutinleri seçip gerçek sorumluları birlikte belirleyin.</p><button data-nav="tasks">Sorumlulukları belirle</button></div><svg viewBox="0 0 160 130" fill="none" aria-hidden="true"><path d="M17 66 80 15l63 51v50h-44V84H61v32H17z" stroke="#c6e2d0" stroke-width="2.5"/><path d="M29 45V25h24M119 24v20M71 51c4-8 12-7 15 0 4-7 13-8 16 0 4 8-4 15-16 24-12-9-20-16-15-24Z" stroke="#c6e2d0" stroke-width="2.5" stroke-linejoin="round"/><circle cx="36" cy="89" r="4" fill="#c6e2d0"/><circle cx="43" cy="83" r="4" fill="#c6e2d0"/><circle cx="50" cy="90" r="4" fill="#c6e2d0"/><path d="M35 98c0-6 14-6 15 0s-15 7-15 0" fill="#c6e2d0"/></svg></section>'}
function dashboard(){
  const all=forDate(today()),done=all.filter(o=>o.done).length, filtered=all.filter(matched),late=overdueOccurrences(state,today()).length;
  return top('Bugün','Günlük planınızı birlikte yönetin.')+banner()+
  '<div class="metrics"><div class="card metric"><small>Aktif sorumluluk</small><strong>'+active().length+'</strong><p>'+state.tasks.length+' görevlik envanter</p></div><div class="card metric"><small>Bugünkü plan</small><strong>'+all.length+'</strong><p>'+done+' tamamlandı</p><div class="progress"><span style="width:'+(all.length?done/all.length*100:0)+'%"></span></div></div><div class="card metric"><small>Geciken görev</small><strong>'+late+'</strong><p><button class="secondary small" data-nav="overdue">Gözden geçir</button></p></div></div>'+
  '<div class="two"><section class="card"><div class="table-head"><h2 class="section-title">Bugünkü görevler</h2><select id="ownerFilter" aria-label="Bu tarihte yapacak kişi">'+choice(['Tümü',...owners],filter)+'</select></div>'+(filtered.length?filtered.map(o=>card(o)).join(''):'<div class="empty">Bugün bu filtreye uygun görev yok.<br><button class="small secondary" data-nav="tasks">Sorumluluklara git</button></div>')+'</section>'+
  '<section class="card"><h2 class="section-title">Haftalık görüşme</h2><div class="agenda"><div><h3>Bir teşekkür</h3><p>Bu hafta birbirimizin hangi emeğini gördük?</p></div><div><h3>Yük ve dinlenme</h3><p>Hangi iş fazla geldi, neyi sadeleştirebiliriz?</p></div><div><h3>Somut karar</h3><p>En fazla üç değişiklik ve net bir sorumlu.</p></div></div><button class="secondary" data-nav="review">Görüşmeyi aç</button></section></div>';
}
function inventory(){let categories=['Tümü',...new Set(state.tasks.map(t=>t.category))];let tasks=state.tasks.filter(t=>(scope==='Tümü'||scope==='Aktif'&&t.active||scope==='Taslak'&&!t.active)&&(cat==='Tümü'||cat===t.category)&&(filter==='Tümü'||filter===t.owner)&&(!search||[t.title,t.category,t.criteria].join(' ').toLocaleLowerCase('tr').includes(search.toLocaleLowerCase('tr'))));return top('Sorumluluk envanteri','Önce ihtiyacı seçin, ardından onaylı sahip ve tekrar zamanını belirleyin.')+'<div class="table-head"><span class="pill">'+tasks.length+' görev · '+active().length+' aktif</span><button id="addtask">Yeni görev</button></div><div class="controls"><input id="search" placeholder="Görev ara" value="'+E(search)+'" aria-label="Görev ara"><select id="cat" aria-label="Alan">'+choice(categories,cat)+'</select><select id="ownerFilter" aria-label="Onaylı sahip">'+choice(['Tümü',...owners],filter)+'</select><select id="scope" aria-label="Durum">'+choice(['Tümü','Aktif','Taslak'],scope)+'</select></div><div class="inventory">'+(tasks.length?tasks.map(t=>'<article class="task"><div><h3>'+E(t.title)+'</h3><div class="meta"><span class="chip '+(!t.active?'draft':'')+'">'+(t.active?'Aktif':'Taslak')+'</span><span>'+E(t.category)+' · '+E(t.frequency)+' · '+E(t.minutes)+' dk</span></div><p>Öneri: '+E(label(t.suggestion))+' • Onaylı: '+E(label(t.owner))+' • Zihinsel yük: '+E(t.mental)+'</p><p>'+E(t.criteria)+'</p></div><button class="secondary small" data-edit="'+E(t.id)+'">Düzenle</button></article>').join(''):'<div class="card empty">Eşleşen görev bulunamadı.</div>')+'</div>'}
function calendar(){
  const [start,end]=periodBounds(calendarMode,selected), dates=dateRange(start,end);
  const allForPeriod=periodOccurrences(state,start,end).filter(frequencyMatched), dateBuckets=new Map();for(const o of allForPeriod){if(!dateBuckets.has(o.dueDate))dateBuckets.set(o.dueDate,[]);dateBuckets.get(o.dueDate).push(o)}
  const grouped=dates.map(d=>({d,items:dateBuckets.get(d)||[]}));
  const all=grouped.flatMap(x=>x.items),done=all.filter(o=>o.done).length;
  const visible=calendarList==='period'?grouped.filter(x=>x.items.length):grouped.filter(x=>x.d===selected);
  const blanks=calendarMode==='month'?(parseDate(start).getDay()+6)%7:0;
  return top('Ortak takvim','Takvimde tarih seçebilir veya dönem listesinden görevleri tamamlayabilirsiniz.')+
  '<section class="card"><div class="table-head"><div class="segment"><button data-calendar-mode="week" class="'+(calendarMode==='week'?'chosen':'secondary')+' small">Hafta</button><button data-calendar-mode="month" class="'+(calendarMode==='month'?'chosen':'secondary')+' small">Ay</button></div><input type="date" id="calendarDate" aria-label="Takvim tarihi" value="'+E(selected)+'"></div>'+
  '<div class="period-heading"><button class="secondary small" id="prevperiod" aria-label="Önceki dönem">‹</button><strong>'+E(fullDate(start))+' — '+E(fullDate(end))+'</strong><button class="secondary small" id="nextperiod" aria-label="Sonraki dönem">›</button></div>'+
  '<div class="calendar-weekdays">'+['Pzt','Sal','Çar','Per','Cum','Cmt','Paz'].map(day=>'<span>'+day+'</span>').join('')+'</div>'+
  '<div class="calendar '+(calendarMode==='month'?'month-grid':'')+'">'+Array.from({length:blanks},()=>'<div aria-hidden="true"></div>').join('')+grouped.map(({d,items})=>'<button class="calday '+(d===selected?'selected':'')+'" data-day="'+E(d)+'" aria-label="'+E(fullDate(d))+' '+items.length+' görev"><strong>'+parseDate(d).getDate()+'</strong><span>'+items.length+' görev</span><small>'+items.filter(o=>o.done).length+' tamam</small></button>').join('')+'</div>'+
  '<div class="table-head period-summary"><strong>'+done+' / '+all.length+' tamamlandı</strong><span class="muted">'+(all.length-done)+' bekliyor</span></div><div class="progress"><span style="width:'+(all.length?done/all.length*100:0)+'%"></span></div></section>'+
  '<section class="card" style="margin-top:16px"><div class="table-head"><div class="segment"><button class="'+(calendarList==='day'?'chosen':'secondary')+' small" data-calendar-list="day">Seçili gün</button><button class="'+(calendarList==='period'?'chosen':'secondary')+' small" data-calendar-list="period">Dönem listesi</button></div><select id="calendarFreq" aria-label="Tekrar sıklığı">'+choice(['Tümü',...freqs],calendarFreq)+'</select></div>'+
  (visible.some(x=>x.items.length)?visible.filter(x=>x.items.length).map(({d,items})=>'<h3 class="date-group">'+E(fullDate(d))+'</h3>'+items.map(o=>card(o)).join('')).join(''):'<div class="empty">Seçilen dönemde bu filtreye uygun görev yok.</div>')+'</section>';
}
function overdue(){
  const all=overdueOccurrences(state,today()),items=all.filter(matched);
  return top('Gecikenler','Bitmeyen işleri gözden geçirip gerekirse yeniden planlayın.')+
  '<section class="card"><div class="table-head"><h2 class="section-title">'+items.length+' açık görev</h2><select id="ownerFilter" aria-label="Planlanan kişi">'+choice(['Tümü',...owners],filter)+'</select></div>'+
  '<p class="muted">Otomatik gecikme takibi '+E(fullDate(trackingStart(state,today())))+' tarihinde başladı; en fazla son 90 günün planını ve daha eski, elle kaydedilmiş açık görevleri gösterir.</p>'+
  (items.length?items.map(o=>card(o,{showDate:true})).join(''):'<div class="empty">Bu görünümde gecikmiş görev yok.</div>')+'</section>';
}
function history(){
  const all=completionHistory(state),filtered=all.filter(o=>historyFilter==='Tümü'||(historyFilter==='Bilinmiyor'?!o.completedBy:o.completedBy===historyFilter));
  return top('Görev geçmişi','Yapılmış işlerin tamamlanma kayıtları.')+
  '<section class="card"><div class="table-head"><h2 class="section-title">'+filtered.length+' tamamlanmış görev</h2><select id="historyFilter" aria-label="Tamamlayan kişi">'+choice(['Tümü',...PEOPLE,'Bilinmiyor'],historyFilter)+'</select></div>'+
  '<p class="muted">Önceki sürümdeki kayıtlar korunur; bilinmeyen tamamlayan, gerçekleşme tarihi ve süre sonradan tahmin edilmez.</p>'+
  (filtered.length?filtered.slice(0,historyLimit).map(o=>card(o,{showDate:true})).join(''):'<div class="empty">Henüz bu filtreye ait tamamlanmış görev yok.</div>')+
  (filtered.length>historyLimit?'<div class="toolbar" style="margin-top:12px"><button id="historyMore" class="secondary">Daha fazla göster</button></div>':'')+'</section>';
}
function loadReport(){
  const [start,end]=periodBounds(loadMode,loadDate),data=summarizeLoad(state,start,end);
  const groups=['Kişi1','Kişi2','Ortak','Dönüşümlü','Belirlenecek'];
  const rows=groups.filter(p=>p==='Kişi1'||p==='Kişi2'||data.planned[p]||data.actual[p]);
  const maximum=Math.max(1,...rows.flatMap(p=>[data.planned[p],data.actual[p]]));
  return '<section class="card" style="margin-bottom:18px"><div class="table-head"><h2 class="section-title">Planlanan ve gerçekleşen</h2><div class="segment"><button data-load-mode="week" class="'+(loadMode==='week'?'chosen':'secondary')+' small">Hafta</button><button data-load-mode="month" class="'+(loadMode==='month'?'chosen':'secondary')+' small">Ay</button></div></div>'+
  '<div class="table-head"><span class="muted">'+E(fullDate(start))+' — '+E(fullDate(end))+'</span><input type="date" id="loadDate" aria-label="İş yükü dönemi" value="'+E(loadDate)+'"></div>'+
  '<div class="load-legend"><span><i class="plan-swatch"></i> Planlanan (dk)</span><span><i class="actual-swatch"></i> Gerçekleşen (dk)</span></div>'+
  rows.map(p=>'<div class="load-row"><strong>'+E(label(p))+'</strong><div><div class="load-track"><span class="plan-fill" style="width:'+(data.planned[p]/maximum*100)+'%"></span></div><small>'+fmt(data.planned[p])+' dk</small></div><div><div class="load-track"><span class="actual-fill" style="width:'+(data.actual[p]/maximum*100)+'%"></span></div><small>'+fmt(data.actual[p])+' dk</small></div></div>').join('')+
  '<p class="muted">Yalnızca girilmiş gerçek süreler gerçekleşen toplama katılır. Tamamlanan '+data.completedCount+' kayıttan '+data.unknownMinutes+' tanesinde süre bilinmiyor; '+data.unknownPerson+' tanesinde kişi bilinmiyor. Döneme planlanmış '+data.legacyOutside+' eski tamamlanma kaydının gerçek tarihi bilinmiyor, bu nedenle gerçekleşen süreye katılmıyor.</p><p class="muted">Planlar güncel görev şablonları ve kaydedilmiş tarih değişikliklerine göre hesaplanır. Ortak ve dönüşümlü işler ayrı gösterilir, kişilere tahmini dağıtılmaz.</p></section>';
}
function workload(){let n={Kişi1:0,Kişi2:0,Belirlenecek:0},special=0,mental={Kişi1:0,Kişi2:0,Belirlenecek:0,Ortak:0,Dönüşümlü:0};active().forEach(t=>{const h=+t.minutes*(freqN[t.frequency]||0)/60;if(!freqN[t.frequency])special++;if(t.owner==='Ortak'||t.owner==='Dönüşümlü'){n.Kişi1+=h/2;n.Kişi2+=h/2}else n[t.owner]+=h;if(t.mental==='Yüksek')mental[t.owner]++});let total=Object.values(n).reduce((a,b)=>a+b,0);return top('İş yükü','Süre tahminleri karşılaştırma içindir; kimin daha iyi eş olduğunu göstermez.')+loadReport()+'<h2 class="section-title">Kalıcı sorumlulukların haftalık tahmini</h2><div class="metrics"><div class="card metric"><small>Haftalık toplam</small><strong>'+fmt(total)+' sa</strong><p>Aktif rutinler</p></div><div class="card metric"><small>Atanmamış</small><strong>'+fmt(n.Belirlenecek)+' sa</strong><p>Onaylı sahip bekliyor</p></div><div class="card metric"><small>Tek sefer / ihtiyaç</small><strong>'+special+'</strong><p>Haftalık saate dahil değil</p></div></div><section class="card"><h2 class="section-title">Haftalık süre tahmini</h2>'+['Kişi1','Kişi2','Belirlenecek'].map(p=>'<div class="split"><strong>'+E(label(p))+'</strong><span>'+fmt(n[p])+' saat</span></div><div class="bar"><span style="width:'+(total?n[p]/total*100:0)+'%"></span></div>').join('')+'<p class="muted">Ortak ve dönüşümlü görevler yarı yarıya varsayılır. Gerçek dağılımı haftalık planla doğrulayın. Aylık tekrar = 12/52.</p></section><div class="two" style="margin-top:16px"><section class="card"><h2 class="section-title">Serbest kapasite</h2><p class="muted">Ücretli iş, ders, doktora, ulaşım ve korunmuş dinlenme sonrası kalan haftalık süre.</p><div class="form form-row">'+['Kişi1','Kişi2'].map(p=>'<label>'+E(label(p))+' (saat)<input type="number" min="0" step="0.5" data-capacity="'+p+'" value="'+E(state.capacity[p])+'"><span class="muted">'+(+state.capacity[p]>0?fmt(n[p]/state.capacity[p]*100)+'% tahmini kullanım':'Kapasite henüz girilmedi')+'</span></label>').join('')+'</div></section><section class="card"><h2 class="section-title">Yüksek zihinsel yük</h2>'+Object.entries(mental).map(([p,v])=>'<div class="split" style="padding:8px 0"><span>'+E(label(p))+'</span><strong>'+v+' görev</strong></div>').join('')+'<p class="muted">Bunlar yalnızca tartışma için kategorilerdir; puanlama yoktur.</p></section></div>'}
function review(){return top('Haftalık görüşme','30 dakika · karşılıklı saygı ve gönüllü paylaşım')+'<div class="two"><section class="card"><h2 class="section-title">Ortak karar kaydı</h2><p class="notice">Sağlık sonuçları, terapi seansı notları veya kişisel duygusal kayıtları buraya yazmayın. Yalnızca ikiniz de kabul ettiğiniz görev kararları.</p><form class="form" id="reviewform"><label>Hafta tarihi<input type="date" required name="date" value="'+dateKey(now())+'"></label><label>Bu hafta ne kolaylaştı?<textarea name="good" placeholder="Somut bir gözlem"></textarea></label><label>Neyi azaltacağız / değiştireceğiz?<textarea name="change" required placeholder="En fazla 1–3 ortak karar"></textarea></label><label>Sahip ve tarih<input name="who" required placeholder="Kim, ne zaman?"></label><button type="submit">Ortak kararı kaydet</button></form></section><section class="card"><h2 class="section-title">Önceki ortak kararlar</h2>'+(state.reviews.length?state.reviews.slice().reverse().map(r=>'<div class="agenda"><div><h3>'+E(r.date)+' · '+E(r.who)+'</h3><p>'+E(r.good)+'</p><p>'+E(r.change)+'</p><button class="secondary small" data-delreview="'+E(r.id)+'">Sil</button></div></div>').join(''):'<p class="muted">Henüz karar kaydı yok.</p>')+'</section></div>'}
function settings(){const byteSize=new TextEncoder().encode(JSON.stringify(state)).byteLength;return top('Ayarlar ve yedek','Veriler yalnızca yetkilendirilmiş hesapların erişebildiği ortak bulut kaydında saklanır.')+'<section class="card"><h2 class="section-title">Görünen isimler</h2><form class="form" id="peopleform"><label>Birinci kişi<input name="Kişi1" maxlength="40" required value="'+E(label('Kişi1'))+'"></label><label>İkinci kişi<input name="Kişi2" maxlength="40" required value="'+E(label('Kişi2'))+'"></label><button type="submit">İsimleri kaydet</button></form><p class="muted">Bu isimler görev etiketlerini değiştirir; hesap ve erişim izinlerini değiştirmez.</p></section><section class="card" style="margin-top:16px"><h2 class="section-title">Veri yönetimi</h2><p class="muted">Yedekler özel bilgi içerir; güvenli saklayın. Geri yükleme iki hesabın ortak kaydını değiştirir. Notion ve Excel otomatik eşitlenmez.</p><p class="muted">Yaklaşık ortak JSON boyutu: <strong>'+fmt(byteSize/1000)+' / 700 kB</strong>. Bu bir uygulama güvenlik payıdır; gerçek Firestore belge boyutu farklıdır.</p>'+(byteSize>500000?'<p class="notice">Kayıt alanı büyüyor. Yedek alın; geçmişi ayrı koleksiyonlara taşıyacak sürüme geçin. Kayıtlar otomatik silinmez.</p>':'')+'<div class="toolbar"><button id="export">JSON yedeğini indir</button><button id="import" class="secondary">Yedek yükle</button></div></section>'}
function render(){nav.innerHTML=navItems.map(([id,text])=>'<button class="'+(view===id?'active':'')+'" data-nav="'+id+'"><svg viewBox="0 0 24 24">'+icons[id]+'</svg>'+text+'</button>').join('');app.innerHTML=({today:dashboard,tasks:inventory,calendar,overdue,history,load:workload,review,settings}[view])()+'<footer class="footer">BİZ 2+2 · V1.1 · Yetkili hesapların ortak bulut alanı · Saygı ve gönüllü mutabakat</footer>'}
function edit(id){let t=id?getTask(id):{id:'U'+crypto.randomUUID(),title:'',category:'Diğer',frequency:'Haftalık',owner:'Belirlenecek',suggestion:'Belirlenecek',minutes:15,mental:'Orta',criteria:'',backup:'',active:false,day:1,day2:4,monthDay:1,date:''};dlg.innerHTML='<h2>'+(id?'Sorumluluğu düzenle':'Yeni sorumluluk')+'</h2><form class="form" id="editform"><label>Görev<input name="title" required maxlength="120" value="'+E(t.title)+'"></label><div class="form-row"><label>Alan<input name="category" required maxlength="60" value="'+E(t.category)+'"></label><label>Önerilen sahip<input readonly value="'+E(label(t.suggestion))+'"></label></div><div class="form-row"><label>Onaylı sahip<select name="owner">'+choice(owners,t.owner)+'</select></label><label>Yedek (isteğe bağlı)<input name="backup" value="'+E(t.backup)+'"></label></div><div class="form-row"><label>Tekrar<select name="frequency" id="freq">'+choice(freqs,t.frequency)+'</select></label><label>Dakika / tekrar<input name="minutes" type="number" min="0" max="1440" required value="'+E(t.minutes)+'"></label></div><div id="repeatFields"></div><label>Zihinsel yük<select name="mental">'+choice(['Düşük','Orta','Yüksek'],t.mental)+'</select></label><label>Bitiş kriteri<textarea name="criteria" required>'+E(t.criteria)+'</textarea></label><label class="checkline"><input type="checkbox" name="active" '+(t.active?'checked':'')+'> Birlikte onaylandı, planlamaya dahil et</label><div class="actions"><button type="button" class="secondary" id="cancel">Vazgeç</button><button type="submit">Kaydet</button></div></form>';const repeat=()=>{let f=dlg.querySelector('#freq').value;const opt=v=>days.map((d,i)=>'<option value="'+i+'" '+(+v===i?'selected':'')+'>'+d+'</option>').join('');dlg.querySelector('#repeatFields').innerHTML=f==='Haftalık'?'<label>Haftanın günü<select name="day">'+opt(t.day)+'</select></label>':f==='Haftada 2'?'<div class="form-row"><label>İlk gün<select name="day">'+opt(t.day)+'</select></label><label>İkinci gün<select name="day2">'+opt(t.day2)+'</select></label></div>':f==='Aylık'?'<label>Ayın günü<input name="monthDay" type="number" min="1" max="31" value="'+E(t.monthDay)+'"></label>':['Tek sefer','İhtiyaç halinde'].includes(f)?'<label>Planlanan tarih (isteğe bağlı)<input name="date" type="date" value="'+E(t.date)+'"></label>':''};repeat();dlg.querySelector('#freq').onchange=repeat;dlg.querySelector('#cancel').onclick=()=>dlg.close();dlg.querySelector('#editform').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);if(f.get('frequency')==='Haftada 2'&&f.get('day')===f.get('day2'))return alert('İki farklı gün seçin.');let next={...t,...Object.fromEntries(f),minutes:Number(f.get('minutes')),active:f.has('active')};if(next.active&&next.owner==='Belirlenecek'&&!confirm('Onaylı sahip henüz belirlenmedi. Yine de aktif etmek istiyor musun?'))return;prepareTaskEdit(id?t:null,next,today());if(id)state.tasks=state.tasks.map(x=>x.id===id?next:x);else state.tasks.unshift(next);save();dlg.close();render()};dlg.showModal()}
function editInstance(id,original,mode='plan'){
  const o=occurrence(state,id,original);if(!o)return alert('Görev bulunamadı.');
  const actual=o.actualMinutes??'', selectedPerson=o.completedBy||'', actualDate=o.completedDate||(o.done?'':today());
  dlg.innerHTML='<h2>'+E(o.title)+'</h2><p class="muted">Tek bir gerçekleşme kaydını düzenliyorsunuz. Kalıcı sahip ve tekrar düzeni değişmez.</p>'+
  '<div class="instance-summary"><span>Kalıcı sahip <strong>'+E(who(o.owner))+'</strong></span><span>İlk planlanan tarih <strong>'+E(fullDate(o.scheduledDate))+'</strong></span></div>'+
  '<form class="form" id="instanceform"><div class="form-row"><label>Bu tarih için yapacak kişi<select name="plannedBy">'+choice(owners,o.plannedBy)+'</select></label><label>Yapılacağı tarih<input type="date" name="dueDate" required value="'+E(o.dueDate)+'" '+(o.done?'disabled':'')+'></label></div>'+
  '<p class="muted">Tarihi değiştirirseniz yalnızca bu görev örneği taşınır. Aynı tarihte başka bir rutin örneği varsa ikisi ayrı görünür.</p>'+
  '<div class="completion-fields"><h3>Gerçekleşme bilgisi</h3><label>Gerçekte tamamlayan<select name="completedBy"><option value="">Kişiyi seçin</option>'+choice(PEOPLE,selectedPerson)+'</select></label>'+
  '<div class="form-row"><label>Gerçek tamamlanma tarihi<input type="date" name="completedDate" max="'+today()+'" value="'+E(actualDate)+'"></label><label>Gerçek süre (dk, isteğe bağlı)<input type="number" name="actualMinutes" min="0" max="1440" step="1" value="'+E(actual)+'" placeholder="Bilinmiyorsa boş bırak"></label></div></div>'+
  '<div class="actions instance-dialog-actions"><button type="button" class="secondary" id="instanceCancel">Vazgeç</button>'+(o.done?'<button type="button" class="secondary" id="instanceUndo">Tamamlamayı geri al</button>':'')+'<button type="submit" class="secondary" value="plan">Yalnızca planı kaydet</button><button type="submit" value="complete">'+(o.done?'Tamamlanma kaydını güncelle':'Tamamla')+'</button></div></form>';
  const form=dlg.querySelector('#instanceform');
  dlg.querySelector('#instanceCancel').onclick=()=>dlg.close();
  if(o.done)dlg.querySelector('#instanceUndo').onclick=()=>{if(confirm('Bu tarihin tamamlanma kaydını geri almak istiyor musunuz?')){applyOccurrence(state,id,original,{action:'undo'},today());save();dlg.close();render()}};
  form.onsubmit=e=>{
    e.preventDefault();if(saving)return;
    const f=new FormData(form),action=e.submitter?.value||'plan';
    try{
      applyOccurrence(state,id,original,{action,plannedBy:f.get('plannedBy'),dueDate:o.done?o.dueDate:f.get('dueDate'),completedBy:f.get('completedBy'),completedDate:f.get('completedDate'),actualMinutes:f.get('actualMinutes')},today());
      save();dlg.close();render();
    }catch(err){alert(err.message)}
  };
  dlg.showModal();if(mode==='complete')form.querySelector('[name="completedBy"]').focus();
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b||saving)return;
  if(b.dataset.nav)openView(b.dataset.nav);
  else if(b.dataset.edit)edit(b.dataset.edit);
  else if(b.dataset.instance)editInstance(b.dataset.instance,b.dataset.original,b.dataset.mode);
  else if(b.id==='addtask')edit();
  else if(b.dataset.day){selected=b.dataset.day;calendarList='day';render();}
  else if(b.dataset.calendarMode){calendarMode=b.dataset.calendarMode;render();}
  else if(b.dataset.calendarList){calendarList=b.dataset.calendarList;render();}
  else if(b.dataset.loadMode){loadMode=b.dataset.loadMode;render();}
  else if(b.id==='historyMore'){historyLimit+=50;render();}
  else if(['prevperiod','nextperiod'].includes(b.id)){
    const delta=b.id==='prevperiod'?-1:1;
    if(calendarMode==='week')selected=shiftDay(selected,delta*7);
    else {const d=parseDate(monthStart(selected));d.setMonth(d.getMonth()+delta);selected=dateKey(d)}
    render();
  }else if(b.id==='export'){
    const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='BIZ-2plus2-'+dateKey(now())+'.json';a.click();URL.revokeObjectURL(url);
  }else if(b.id==='import')document.querySelector('#importfile').click();
  else if(b.dataset.delreview&&confirm('Bu ortak karar silinsin mi?')){state.reviews=state.reviews.filter(r=>r.id!==b.dataset.delreview);save();render();}
});
document.addEventListener('change',e=>{
  const el=e.target;if(saving)return;
  if(el.id==='ownerFilter'){filter=el.value;render()}
  else if(el.id==='cat'){cat=el.value;render()}
  else if(el.id==='scope'){scope=el.value;render()}
  else if(el.id==='calendarFreq'){calendarFreq=el.value;render()}
  else if(el.id==='calendarDate'&&validDay(el.value)){selected=el.value;render()}
  else if(el.id==='loadDate'&&validDay(el.value)){loadDate=el.value;render()}
  else if(el.id==='historyFilter'){historyFilter=el.value;historyLimit=50;render()}
  else if(el.dataset.capacity){state.capacity[el.dataset.capacity]=el.value===''?'':Math.max(0,Number(el.value));save();render()}
});
document.addEventListener('input',e=>{if(e.target.id==='search'){let pos=e.target.selectionStart;search=e.target.value;render();let s=document.querySelector('#search');s.focus();s.setSelectionRange(pos,pos)}})
document.addEventListener('submit',e=>{if(e.target.id==='peopleform'){e.preventDefault();state.people=Object.fromEntries(new FormData(e.target));save();render()}else if(e.target.id==='reviewform'){e.preventDefault();state.reviews.push({id:crypto.randomUUID(),...Object.fromEntries(new FormData(e.target))});save();render()}})
document.querySelector('#importfile').onchange=async e=>{let f=e.target.files[0];if(!f)return;try{let x=JSON.parse(await f.text());if(x.capacity&&typeof x.capacity==='object'&&!('Kişi1' in x.capacity)){const keys=Object.keys(x.capacity);if(keys.length===2){const map={[keys[0]]:'Kişi1',[keys[1]]:'Kişi2'};x.people={Kişi1:keys[0],Kişi2:keys[1]};x.capacity={Kişi1:x.capacity[keys[0]],Kişi2:x.capacity[keys[1]]};x.tasks=x.tasks.map(t=>({...t,owner:map[t.owner]||t.owner,suggestion:map[t.suggestion]||t.suggestion}));}}x.people??={...state.people};if(!Array.isArray(x.tasks)||!x.done||typeof x.done!=='object'||Array.isArray(x.done)||!Array.isArray(x.reviews)||!x.capacity||x.tasks.some(t=>!t.id||typeof t.title!=='string'||!owners.includes(t.owner)||!freqs.includes(t.frequency)||!Number.isFinite(+t.minutes)))throw Error('Geçersiz yedek');if(confirm('İki hesabın mevcut ortak kayıtlarının yerine bu yedek yüklensin mi?')){state=migrateState(x);save();render()}}catch(e){alert('Yedek okunamadı: '+e.message)}finally{e.target.value=''}}
startCloud();
})();
