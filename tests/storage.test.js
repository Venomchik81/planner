'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const source=fs.readFileSync('script.js','utf8');
class Element {
  constructor(focus){
    this.listeners={};this.attributes={};this.dataset={};this.style={};this.value='';
    this.hidden=false;this.open=false;this.children=[];this.isConnected=true;this.focus=()=>focus?.(this);
    this.classList={
      add:name=>this.classList.toggle(name,true),
      remove:name=>this.classList.toggle(name,false),
      toggle:(name,force)=>{
        const names=new Set((this.className??'').split(' ').filter(Boolean));
        if(force??!names.has(name))names.add(name);
        else names.delete(name);
        this.className=Array.from(names).join(' ');
      }
    };
  }
  addEventListener(type,fn){(this.listeners[type]??=[]).push(fn)}
  emit(type,extra={}){for(const fn of this.listeners[type]||[])fn({type,target:this,currentTarget:this,preventDefault(){},...extra})}
  setAttribute(name,value){this.attributes[name]=value}
  append(...elements){this.children.push(...elements)} replaceChildren(...elements){this.children=elements} after(){} setCustomValidity(){} reportValidity(){} reset(){} showModal(){this.open=true} close(){this.open=false}
  closest(selector){return selector==='.day[data-date]'&&this.dataset.date?this:null}
  setPointerCapture(id){this.pointerId=id}
  hasPointerCapture(id){return this.pointerId===id}
  releasePointerCapture(){this.pointerId=undefined}
  remove(){}
  get offsetWidth(){return 120}
  get offsetHeight(){return 30}
  querySelectorAll(selector){
    const elements=this.children.filter(child=>child instanceof Element);
    const matches=child=>selector==='[data-focus-key]'?child.dataset.focusKey:
      selector.startsWith('.')&&(child.className??'').split(' ').includes(selector.slice(1));
    return elements.flatMap(child=>[...(matches(child)?[child]:[]),...child.querySelectorAll(selector)]);
  }
  querySelector(selector){
    const [parent,descendant]=selector.split(' ');
    const first=this.querySelectorAll(parent)[0];
    return descendant?first?.querySelector(descendant):first;
  }
}
function clockAt(now){
  return class extends Date {
    constructor(...args){super(...(args.length?args:[now.getTime()]));}
  };
}
const defaultClock=clockAt(new Date(2026,0,1,12));
function browser(shared,{clock=defaultClock}={}){
  const elements=new Map(), listeners={}, intervals=[];
  const animationFrames=new Map();
  let nextFrame=0, hitElement=null, scroll=0;
  const createElement=()=>new Element(element=>{document.activeElement=element;});
  const get=id=>{if(!elements.has(id))elements.set(id,createElement());return elements.get(id)};
  const weekdays=Array.from({length:7},(_,index)=>Object.assign(createElement(),{value:String(index+1),checked:false}));
  const storage={getItem:k=>shared.data.has(k)?shared.data.get(k):null,setItem(k,v){if(shared.fail)throw Error('quota');shared.data.set(k,String(v));for(const tab of shared.tabs)if(tab.storage!==storage)tab.dispatch({key:k,storageArea:tab.storage})}};
  const document={getElementById:get,createElement,createTextNode:text=>({text}),addEventListener(){},querySelector:()=>createElement(),querySelectorAll:selector=>selector==='input[name="repeatDay"]'?weekdays:[],elementFromPoint:()=>hitElement};
  document.body=createElement();
  const window={
    addEventListener:(type,fn)=>{(listeners[type]??=[]).push(fn)},
    innerWidth:400,innerHeight:500,scrollBy:(_x,y)=>{scroll+=y;},
    requestAnimationFrame:callback=>{animationFrames.set(++nextFrame,callback);return nextFrame;},
    cancelAnimationFrame:id=>animationFrames.delete(id)
  };
  const context=vm.createContext({document,localStorage:storage,window,Date:clock,Intl,Math,JSON,Number,String,Object,Array,Set,Error,RegExp,console,setInterval:(callback,delay)=>intervals.push({callback,delay}),setTimeout:()=>0,clearTimeout(){},confirm:()=>true});
  const tab={storage,dispatch:e=>(listeners.storage||[]).forEach(fn=>fn(e)),run:code=>vm.runInContext(code,context),get,intervals,weekdays,activeElement:()=>document.activeElement,
    hit:element=>{hitElement=element;},scrolled:()=>scroll,
    runAnimationFrame(){const frames=Array.from(animationFrames.values());animationFrames.clear();for(const callback of frames)callback();}
  };
  shared.tabs.push(tab);vm.runInContext(source,context);return tab;
}
const legacy=[{id:'one',name:'Один',category:'work',date:'2027-01-04',time:'',note:'',repeat:'none',until:'',exceptions:{'2027-01-04':{done:true}}},{id:'two',name:'Будни',category:'personal',date:'2027-01-04',time:'09:00',note:'текст',repeat:'weekdays',until:'2027-01-08',exceptions:{'2027-01-08':{date:'2027-01-11',name:'Перенос'},'2027-01-06':{deleted:true}}},{id:'three',name:'Неделя',category:'construction',date:'2027-01-05',time:'09:00',repeat:'weekly',exceptions:{}},{id:'four',name:'День',category:'work',date:'2027-01-05',time:'12:00',repeat:'daily',exceptions:{}}];
const setup=initial=>({data:new Map(Object.entries(initial||{})),tabs:[],fail:false});
test('миграция сохраняет дела, порядок, исключения и исходные данные',()=>{
 const old=JSON.stringify(legacy),shared=setup({'nedelya-planner-v1':old}),a=browser(shared),data=JSON.parse(shared.data.get('nedelya-planner-v2'));
 assert.equal(data.version,2);assert.equal(data.items.length,4);assert.deepEqual(data.items.map(x=>x.order),[0,1,2,3]);assert.equal(data.items[1].repeat,'weekly');assert.deepEqual(data.items[1].days,[1,2,3,4,5]);assert.deepEqual(data.items[2].days,[2]);assert.equal(data.items[1].until,'2027-01-08');assert.deepEqual(data.items[1].exceptions,legacy[1].exceptions);assert.equal(data.items[0].time,'');assert.equal(shared.data.get('nedelya-planner-v1'),old);
 assert.equal(a.run("occurrencesFor(fromKey('2027-01-08')).some(o=>o.item.id==='two')"),false);assert.equal(a.run("occurrencesFor(fromKey('2027-01-11')).filter(o=>o.item.id==='two').length"),1);
 shared.data.set('nedelya-planner-v1','broken');assert.equal(browser(shared).run('items.length'),4);
});
test('пустое и повреждённое хранилище, ошибки чтения и записи',()=>{
 let shared=setup(),a=browser(shared);assert.equal(a.run('items.length'),0);assert.equal(shared.data.has('nedelya-planner-v2'),false);
 shared=setup({'nedelya-planner-v1':'[{"id":"invalid"}]'});a=browser(shared);assert.equal(a.run('storageReady'),false);assert.equal(shared.data.has('nedelya-planner-v2'),false);assert.equal(shared.data.get('nedelya-planner-v1'),'[{"id":"invalid"}]');
 shared=setup({'nedelya-planner-v2':'{bad'});a=browser(shared);assert.equal(a.run('storageReady'),false);assert.equal(shared.data.get('nedelya-planner-v2'),'{bad');
 shared=setup({'nedelya-planner-v1':JSON.stringify(legacy)});shared.fail=true;a=browser(shared);assert.equal(a.run('storageReady'),false);assert.equal(shared.data.has('nedelya-planner-v2'),false);assert.equal(shared.data.get('nedelya-planner-v1'),JSON.stringify(legacy));
 shared.fail=false;assert.equal(a.run('loadData()'),true);shared.fail=true;assert.equal(a.run("const before=snapshot();items[0].name='Не сохранилось';persist(before)"),false);assert.equal(a.run('items[0].name'),'Один');assert.equal(JSON.parse(shared.data.get('nedelya-planner-v2')).items[0].name,'Один');
});
test('еженедельная серия без дней недели вызывает ошибку с сохранением исходных данных',()=>{
  const series={...legacy[2],interval:1,days:[],order:0};
  const malformed=JSON.stringify({version:2,items:[series]});
  const backup=JSON.stringify(legacy);
  const shared=setup({'nedelya-planner-v1':backup,'nedelya-planner-v2':malformed});
  const tab=browser(shared);
  assert.equal(tab.run('storageReady'),false);
  assert.ok(tab.get('toast').className.split(' ').includes('show'));
  assert.equal(shared.data.get('nedelya-planner-v1'),backup);
  assert.equal(shared.data.get('nedelya-planner-v2'),malformed);
});
test('вторая вкладка обновляется и сохраняет незавершённый ввод',()=>{
 const shared=setup({'nedelya-planner-v1':JSON.stringify(legacy)}),a=browser(shared),b=browser(shared);
 b.run("openNew('2027-01-04');$('taskName').value='Незаконченный ввод'");b.get('taskForm').emit('input');
 a.run("let previous=snapshot();items[0].name='Из другой вкладки';persist(previous)");
 assert.equal(b.get('taskName').value,'Незаконченный ввод');assert.equal(b.run('externalChange'),true);assert.equal(b.get('formStorageWarning').hidden,false);
 b.get('reloadFormStorage').emit('click');assert.equal(b.run('items[0].name'),'Из другой вкладки');assert.equal(b.get('taskDialog').open,false);
 a.run("previous=snapshot();items[0].name='Новое имя';persist(previous)");assert.equal(b.run('items[0].name'),'Новое имя');
});

test('обычное дело: создание, перенос, выполнение и удаление',()=>{
 const shared=setup(),a=browser(shared);
 a.run("openNew('2027-01-04');$('taskName').value='  Встреча  ';$('taskCategory').value='work';$('taskDate').value='2027-01-04';$('taskRepeat').value='none';$('taskTime').value=''");
 a.get('taskForm').emit('submit');assert.equal(a.run('items.length'),0);
 a.run("$('taskTime').value='09:30'");a.get('taskForm').emit('submit');assert.equal(a.run('items.length'),1);assert.equal(a.run('items[0].name'),'Встреча');
 a.run("openEdit(occurrencesFor(fromKey('2027-01-04'))[0]);$('taskDate').value='2027-01-12';$('taskTime').value='10:00'");a.get('taskForm').emit('submit');
 assert.equal(a.run("occurrencesFor(fromKey('2027-01-04')).length"),0);assert.equal(a.run("occurrencesFor(fromKey('2027-01-12')).length"),1);
 a.run("const occurrence=occurrencesFor(fromKey('2027-01-12'))[0];occurrence.item.exceptions[occurrence.origin].done=true;persist(snapshot())");assert.equal(a.run("occurrencesFor(fromKey('2027-01-12'))[0].data.done"),true);
 const reopened=browser(shared);assert.equal(reopened.run("occurrencesFor(fromKey('2027-01-12'))[0].data.name"),'Встреча');
 reopened.run("openEdit(occurrencesFor(fromKey('2027-01-12'))[0])");reopened.get('deleteTask').emit('click');assert.equal(reopened.get('confirmDelete').open,true);reopened.get('confirmDelete').returnValue='cancel';reopened.get('confirmDelete').emit('close');assert.equal(reopened.run('items.length'),1);
 reopened.get('deleteTask').emit('click');reopened.get('confirmDelete').returnValue='delete';reopened.get('confirmDelete').emit('close');assert.equal(reopened.run('items.length'),0);
});
test('выбор дня, граница года, фильтр и просрочка',()=>{
 const shared=setup({'nedelya-planner-v1':JSON.stringify(legacy)}),a=browser(shared);
 const calendarOrder=()=>a.get('week').children.map(day=>day.dataset.date);
 const highlighted=()=>a.get('week').children.find(day=>day.className==='day featured')?.dataset.date;
 a.run("weekStart='2026-12-28';selectedDay='2026-12-30';render()");
 assert.deepEqual(Array.from(calendarOrder()),['2026-12-28','2026-12-29','2026-12-30','2026-12-31','2027-01-01','2027-01-02','2027-01-03']);
 assert.equal(highlighted(),'2026-12-30');assert.match(a.get('weekTitle').textContent,/2026/);assert.match(a.get('weekTitle').textContent,/2027/);
 a.get('nextWeek').emit('click');assert.equal(a.run('selectedDay'),'2027-01-04');
 const existingCards=Array.from(a.get('week').children);
 a.get('week').children[1].emit('click',{target:{closest:()=>false}});assert.equal(a.run('selectedDay'),'2027-01-05');a.get('week').children[1].emit('click',{target:{closest:()=>true}});assert.equal(a.run('selectedDay'),'2027-01-05');
 assert.deepEqual(Array.from(a.get('week').children),existingCards);
 assert.equal(existingCards[0].querySelector('.day-select').attributes['aria-pressed'],'false');
 assert.equal(existingCards[1].querySelector('.day-select').attributes['aria-pressed'],'true');
 assert.equal(calendarOrder()[0],'2027-01-04');assert.equal(highlighted(),'2027-01-05');
 a.run("filter='work';render()");assert.equal(a.get('week').children[0].querySelectorAll('.task-name').length,1);assert.equal(a.run("overdue({time:'',done:false},'2027-01-04',fromKey('2027-01-04'))"),false);assert.equal(a.run("overdue({time:'',done:false},'2027-01-04',fromKey('2027-01-05'))"),true);assert.equal(a.run("overdue({time:'10:00',done:false},'2027-01-04',new Date(2027,0,4,10,1))"),true);assert.equal(a.run("overdue({time:'10:00',done:true},'2027-01-04',new Date(2027,0,4,10,1))"),false);
});

test('при возврате стрелками к текущей неделе выделяется сегодняшний день',()=>{
  const tab=browser(setup(),{clock:clockAt(new Date(2027,0,6,12))});
  const selected=()=>tab.get('week').querySelector('.featured').dataset.date;
  assert.equal(selected(),'2027-01-06');
  for(const [away,back,monday] of [
    ['nextWeek','prevWeek','2027-01-11'],['prevWeek','nextWeek','2026-12-28']
  ]){
    tab.get(away).emit('click');
    assert.equal(selected(),monday);
    tab.get(back).emit('click');
    assert.equal(selected(),'2027-01-06');
  }
});

test('открытая неделя остаётся на тех же календарных датах при смене часового пояса',()=>{
  const originalZone=process.env.TZ;
  try{
    process.env.TZ='Europe/Moscow';
    const tab=browser(setup(),{clock:clockAt(new Date('2027-01-04T00:30:00+03:00'))});
    const dates=()=>Array.from(tab.get('week').children,day=>day.dataset.date);
    const mondayToSunday=dates();
    assert.equal(mondayToSunday[0],'2027-01-04');
    process.env.TZ='America/New_York';
    tab.run('refreshWeek()');
    assert.deepEqual(dates(),mondayToSunday);
    assert.equal(tab.run('today()'),'2027-01-03');
    assert.equal(tab.get('week').querySelectorAll('.today-tag').length,0);
  }finally{
    if(originalZone===undefined)delete process.env.TZ;
    else process.env.TZ=originalZone;
  }
});

test('день без дел и день со скрытым фильтром делом показывают разные состояния',()=>{
  const shared=setup({'nedelya-planner-v1':JSON.stringify([legacy[0]])});
  const tab=browser(shared,{clock:clockAt(new Date(2027,0,6,12))});
  const days=()=>tab.get('week').children;
  const emptyLabel=day=>day.querySelector('.empty')?.textContent;
  assert.equal(days()[0].querySelectorAll('.task-name').length,1);
  const emptyBeforeFilter=emptyLabel(days()[1]);
  tab.run("filter='personal';render()");
  assert.equal(days()[0].querySelectorAll('.task-name').length,0);
  assert.notEqual(emptyLabel(days()[0]),emptyBeforeFilter);
  assert.equal(emptyLabel(days()[1]),emptyBeforeFilter);
});

test('фокус возвращается к кнопке карточки после обновления недели и отмены формы',()=>{
  const tab=browser(setup());
  const key=`add:${tab.run('today()')}`;
  const add=()=>tab.get('week').querySelectorAll('[data-focus-key]').find(control=>control.dataset.focusKey===key);
  const original=add();
  original.focus();
  tab.run('render()');
  assert.notEqual(add(),original);
  assert.equal(tab.activeElement(),add());

  add().emit('click');
  assert.equal(tab.activeElement(),tab.get('taskName'));
  tab.run('render()');
  tab.get('cancelDialog').emit('click');
  tab.get('taskDialog').emit('close');
  assert.equal(tab.activeElement(),add());
});

test('просрочка появляется в открытой вкладке после наступления срока',()=>{
 const now=new Date(2027,0,6,14,59);
 const tab=browser(setup(),{clock:clockAt(now)});
 tab.run("openNew('2027-01-06');$('taskName').value='Дело со сроком';$('taskCategory').value='work';$('taskTime').value='15:00';$('taskRepeat').value='none'");
 tab.get('taskForm').emit('submit');
 assert.equal(tab.run("occurrencesFor(fromKey('2027-01-06')).length"),1);
 const hasOverdueMark=node=>node.className==='overdue'&&!node.hidden||node.children?.some(hasOverdueMark);
 assert.equal(tab.get('week').children.some(hasOverdueMark),false);

 const timer=tab.intervals.find(({delay})=>delay>0&&delay<=60_000);
 assert.ok(timer);
 now.setHours(15,0,0,0);
 timer.callback();
 assert.equal(tab.get('week').children.some(hasOverdueMark),true);
});

test('таймер показывает просрочку во время перетаскивания без отмены жеста',()=>{
  const now=new Date(2027,0,6,14,59);
  const task={...legacy[0],date:'2027-01-06',time:'15:00',exceptions:{}};
  const tab=browser(setup({'nedelya-planner-v1':JSON.stringify([task])}),{clock:clockAt(now)});
  const week=tab.get('week');
  const handle=tab.run("gridControl('move:2027-01-06:2027-01-06:one')");
  const overdueLabel=week.querySelector('.overdue');
  assert.equal(overdueLabel.hidden,true);
  const start={pointerType:'touch',pointerId:1,isPrimary:true,button:0,clientX:100,clientY:100};
  const end={...start,clientY:300};
  handle.emit('pointerdown',start);
  tab.hit(week.children.find(day=>day.dataset.date==='2027-01-07'));
  week.emit('pointermove',end);

  now.setHours(15,0,0,0);
  tab.intervals[0].callback();
  assert.equal(week.querySelector('.overdue'),overdueLabel);
  assert.equal(overdueLabel.hidden,false);
  assert.equal(handle.hasPointerCapture(1),true);

  week.emit('pointerup',end);
  assert.equal(dataOn(tab,'2027-01-07').length,1);
  assert.equal(week.querySelector('.overdue').hidden,true);
});

function prepareSeries(tab,{name='Серия',date,repeat,interval,days}){
  tab.run(`openNew(${JSON.stringify(date)})`);
  tab.get('taskName').value=name;
  tab.get('taskCategory').value='work';
  tab.get('taskTime').value='09:00';
  tab.get('taskNote').value='Общая заметка';
  tab.get('taskRepeat').value=repeat;
  tab.get('taskRepeat').emit('change');
  if(interval!==undefined)tab.get('repeatInterval').value=String(interval);
  if(days!==undefined){
    for(const input of tab.weekdays)input.checked=days.includes(Number(input.value));
    tab.weekdays[0].emit('change');
  }
}
function dataOn(tab,date){
  const data=tab.run(`JSON.stringify(occurrencesFor(fromKey(${JSON.stringify(date)})).map(({origin,data})=>({origin,...data})))`);
  return JSON.parse(data);
}

test('перетаскивание мышью меняет дату, а отмена и ошибка записи сохраняют исходное дело',()=>{
  const shared=setup({'nedelya-planner-v1':JSON.stringify([legacy[0]])});
  const tab=browser(shared,{clock:clockAt(new Date(2027,0,6,12))});
  const week=tab.get('week');
  const handle=()=>tab.run("gridControl('move:2027-01-04:2027-01-04:one')");
  const destination=()=>week.children.find(day=>day.dataset.date==='2027-01-06');
  const pointer={pointerType:'mouse',pointerId:1,isPrimary:true,button:0,clientX:100,clientY:100};
  const end={...pointer,clientY:300};
  handle().emit('pointerdown',pointer);
  tab.hit(destination());
  week.emit('pointermove',end);
  week.emit('pointercancel',end);
  assert.equal(dataOn(tab,'2027-01-04').length,1);

  shared.fail=true;
  handle().emit('pointerdown',pointer);
  week.emit('pointermove',end);
  week.emit('pointerup',end);
  assert.equal(dataOn(tab,'2027-01-04').length,1);
  assert.equal(dataOn(tab,'2027-01-06').length,0);

  shared.fail=false;
  const originHandle=handle();
  originHandle.emit('pointerdown',pointer);
  tab.hit(destination());
  week.emit('pointermove',end);
  week.emit('pointerup',end);
  originHandle.emit('click',{detail:1});
  assert.equal(tab.get('taskDialog').open,false);
  const reopened=browser(shared);
  assert.equal(dataOn(reopened,'2027-01-04').length,0);
  assert.equal(dataOn(reopened,'2027-01-06')[0].done,true);
});

test('касание прокручивает список и переносит лишь одно появление серии',()=>{
  const shared=setup({'nedelya-planner-v1':JSON.stringify([legacy[3]])});
  const tab=browser(shared,{clock:clockAt(new Date(2027,0,6,12))});
  const week=tab.get('week');
  const handle=tab.run("gridControl('move:2027-01-05:2027-01-05:four')");
  const pointer={pointerType:'touch',pointerId:2,isPrimary:true,button:0,clientX:100,clientY:200};
  const end={...pointer,clientY:490};
  handle.emit('pointerdown',pointer);
  week.emit('pointermove',end);
  tab.runAnimationFrame();
  assert.ok(tab.scrolled()>0);
  tab.hit(week.children.find(day=>day.dataset.date==='2027-01-07'));
  tab.runAnimationFrame();
  week.emit('pointerup',end);

  const reopened=browser(shared);
  assert.equal(dataOn(reopened,'2027-01-05').length,0);
  assert.equal(dataOn(reopened,'2027-01-06').length,1);
  assert.deepEqual(dataOn(reopened,'2027-01-07').map(item=>item.origin),['2027-01-05','2027-01-07']);
});

test('новое дело и серия принимают дату с сегодняшнего дня, в том числе после полуночи',()=>{
  const now=new Date(2027,0,6,23,59);
  const tab=browser(setup(),{clock:clockAt(now)});
  assert.equal(tab.run("Boolean(gridControl('add:2027-01-05'))"),false);
  assert.equal(tab.run("Boolean(gridControl('add:2027-01-06'))"),true);

  prepareSeries(tab,{name:'Вчерашнее дело',date:'2027-01-05',repeat:'none'});
  assert.equal(tab.get('taskDate').min,'2027-01-06');
  tab.get('taskForm').emit('submit');
  assert.equal(tab.run('items.length'),0);
  tab.get('taskDate').value='2027-01-06';
  tab.get('taskForm').emit('submit');
  assert.equal(dataOn(tab,'2027-01-06').length,1);

  prepareSeries(tab,{name:'Ежедневное дело',date:'2027-01-06',repeat:'daily'});
  now.setHours(24,0);
  tab.get('taskForm').emit('submit');
  assert.equal(tab.run('items.length'),1);
  tab.intervals[0].callback();
  assert.equal(tab.get('taskDate').min,'2027-01-07');
  assert.equal(tab.run("Boolean(gridControl('add:2027-01-06'))"),false);
  tab.get('taskDate').value='2027-01-08';
  tab.get('taskForm').emit('submit');
  assert.equal(dataOn(tab,'2027-01-08').length,1);
  assert.equal(dataOn(tab,'2027-01-09').length,1);
});

test('просроченное дело открывается, отмечается и переносится',()=>{
  const saved={...legacy[0],time:'09:00',exceptions:{}};
  const tab=browser(setup({'nedelya-planner-v1':JSON.stringify([saved])}),{clock:clockAt(new Date(2027,0,6,12))});
  const checkbox=tab.run("gridControl('check:2027-01-04:2027-01-04:one')");
  checkbox.checked=true;
  checkbox.emit('change');
  assert.equal(dataOn(tab,'2027-01-04')[0].done,true);

  tab.run("gridControl('task:2027-01-04:2027-01-04:one')").emit('click');
  assert.equal(tab.get('taskDialog').open,true);
  assert.equal(tab.get('taskDate').min,'');
  tab.get('taskNote').value='Обновлённая заметка';
  tab.get('taskForm').emit('submit');
  assert.equal(dataOn(tab,'2027-01-04')[0].note,'Обновлённая заметка');

  tab.run("gridControl('task:2027-01-04:2027-01-04:one')").emit('click');
  tab.get('taskDate').value='2027-01-07';
  tab.get('taskForm').emit('submit');
  assert.equal(dataOn(tab,'2027-01-04').length,0);
  assert.equal(dataOn(tab,'2027-01-07')[0].done,true);
});
function selectEditScope(tab,date,scope,index=0){
  tab.run(`chooseEdit(occurrencesFor(fromKey(${JSON.stringify(date)}))[${index}])`);
  const dialog=tab.get('editScopeDialog');
  assert.equal(dialog.open,true);
  dialog.returnValue=scope;
  dialog.close();
  dialog.emit('close');
}
function confirmDelete(tab,choice){
  const dialog=tab.get('confirmDelete');
  assert.equal(dialog.open,true);
  dialog.returnValue=choice;
  dialog.close();
  dialog.emit('close');
}

test('еженедельная серия требует интервал и дни, повторяется по выбранным неделям',()=>{
  const tab=browser(setup());
  prepareSeries(tab,{date:'2026-12-28',repeat:'weekly'});
  assert.equal(tab.get('repeatInterval').value,'1');
  assert.deepEqual(tab.weekdays.filter(input=>input.checked).map(input=>input.value),['1']);
  tab.get('taskDate').value='2026-12-31';
  tab.get('taskDate').emit('input');
  assert.deepEqual(tab.weekdays.filter(input=>input.checked).map(input=>input.value),['4']);
  for(const invalid of ['',0,-1,1.5]){
    tab.get('repeatInterval').value=String(invalid);
    tab.get('taskForm').emit('submit');
    assert.equal(tab.run('items.length'),0);
  }
  for(const input of tab.weekdays)input.checked=false;
  tab.weekdays[3].emit('change');
  tab.get('repeatInterval').value='2';
  tab.get('taskForm').emit('submit');
  assert.equal(tab.run('items.length'),0);

  prepareSeries(tab,{date:'2026-12-28',repeat:'weekly',interval:2,days:[1,4]});
  tab.get('taskForm').emit('submit');
  assert.equal(tab.run('items[0].until'),'');
  for(const date of ['2026-12-28','2026-12-31','2027-01-11','2027-01-14','2027-02-08']){
    assert.equal(dataOn(tab,date).length,1,date);
  }
  for(const date of ['2026-12-24','2026-12-29','2027-01-04','2027-01-07','2027-01-10']){
    assert.equal(dataOn(tab,date).length,0,date);
  }

  prepareSeries(tab,{name:'Начало в четверг',date:'2026-12-31',repeat:'weekly',interval:2,days:[1,4]});
  tab.get('taskForm').emit('submit');
  assert.equal(dataOn(tab,'2026-12-28').some(item=>item.name==='Начало в четверг'),false);
  assert.equal(dataOn(tab,'2026-12-31').some(item=>item.name==='Начало в четверг'),true);
});

test('ежедневные и еженедельные интервалы сохраняют календарный шаг при переводе часов',()=>{
  const tab=browser(setup());
  prepareSeries(tab,{date:'2027-03-13',repeat:'daily',interval:2});
  tab.get('taskForm').emit('submit');
  for(const date of ['2027-03-13','2027-03-15','2027-03-17','2027-11-06','2027-11-08']){
    assert.equal(dataOn(tab,date).length,1,date);
  }
  for(const date of ['2027-03-12','2027-03-14','2027-03-16','2027-11-07','2027-11-09']){
    assert.equal(dataOn(tab,date).length,0,date);
  }
  prepareSeries(tab,{name:'По воскресеньям',date:'2027-03-07',repeat:'weekly',interval:2});
  tab.get('taskForm').emit('submit');
  const isWeekly=date=>dataOn(tab,date).some(item=>item.name==='По воскресеньям');
  for(const date of ['2027-03-07','2027-03-21','2027-10-31','2027-11-14'])assert.equal(isWeekly(date),true,date);
  for(const date of ['2027-03-14','2027-11-07'])assert.equal(isWeekly(date),false,date);
});

test('ежемесячная серия сохраняет исходное число после короткого месяца',()=>{
  const shared=setup(),tab=browser(shared);
  prepareSeries(tab,{name:'Каждый месяц',date:'2028-01-31',repeat:'monthly'});
  tab.get('taskForm').emit('submit');
  prepareSeries(tab,{name:'Через месяц',date:'2028-01-31',repeat:'monthly',interval:2});
  tab.get('taskForm').emit('submit');

  const reopened=browser(shared);
  assert.equal(dataOn(reopened,'2028-01-30').length,0);
  assert.equal(dataOn(reopened,'2028-01-31').length,2);
  assert.deepEqual(dataOn(reopened,'2028-02-29').map(item=>item.name),['Каждый месяц']);
  assert.equal(dataOn(reopened,'2028-03-29').length,0);
  assert.equal(dataOn(reopened,'2028-03-31').length,2);
  assert.deepEqual(dataOn(reopened,'2028-04-30').map(item=>item.name),['Каждый месяц']);
  assert.equal(dataOn(reopened,'2028-05-31').length,2);
});

test('перенос, выполнение и удаление появления сохраняются при изменении серии',()=>{
  const shared=setup(),tab=browser(shared);
  prepareSeries(tab,{date:'2027-01-04',repeat:'daily'});
  tab.get('taskForm').emit('submit');

  selectEditScope(tab,'2027-01-05','occurrence');
  assert.equal(tab.get('taskDate').value,'2027-01-05');
  assert.equal(tab.get('repeatLabel').hidden,true);
  tab.get('taskName').value='Индивидуальное название';
  tab.get('taskNote').value='';
  tab.get('taskDate').value='2027-01-06';
  tab.get('taskRepeat').value='none';
  tab.get('taskForm').emit('submit');
  assert.equal(dataOn(tab,'2027-01-05').length,0);
  assert.deepEqual(dataOn(tab,'2027-01-06').map(item=>item.origin),['2027-01-05','2027-01-06']);

  tab.run("weekStart='2027-01-04';selectedDay='2027-01-06';render()");
  const january6=tab.get('week').children.find(day=>day.dataset.date==='2027-01-06');
  const checkbox=january6.querySelectorAll('[data-focus-key]').find(control=>control.className==='check');
  checkbox.checked=true;
  checkbox.emit('change');

  selectEditScope(tab,'2027-01-07','occurrence');
  tab.get('deleteTask').emit('click');
  confirmDelete(tab,'cancel');
  assert.equal(dataOn(tab,'2027-01-07').length,1);
  tab.get('deleteTask').emit('click');
  confirmDelete(tab,'delete');

  selectEditScope(tab,'2027-01-06','series',1);
  assert.equal(tab.get('taskDate').disabled,true);
  tab.get('taskName').value='Новое название серии';
  tab.get('taskCategory').value='construction';
  tab.get('taskTime').value='11:25';
  tab.get('taskNote').value='Новая общая заметка';
  tab.get('taskDate').value='2027-01-06';
  tab.get('taskForm').emit('submit');

  const reopened=browser(shared);
  assert.equal(dataOn(reopened,'2027-01-04')[0].name,'Новое название серии');
  assert.equal(dataOn(reopened,'2027-01-05').length,0);
  assert.equal(dataOn(reopened,'2027-01-07').length,0);
  const [moved,regular]=dataOn(reopened,'2027-01-06');
  assert.equal(moved.name,'Индивидуальное название');
  assert.equal(moved.category,'construction');
  assert.equal(moved.time,'11:25');
  assert.equal(moved.note,'');
  assert.equal(moved.done,true);
  assert.equal(regular.name,'Новое название серии');
  assert.equal(regular.note,'Новая общая заметка');
  assert.equal(Boolean(regular.done),false);

  selectEditScope(reopened,'2027-01-06','occurrence');
  reopened.get('deleteSeries').emit('click');
  confirmDelete(reopened,'delete');
  assert.equal(browser(shared).run('items.length'),0);
});

test('перенос последнего появления старых будней сохраняется за пределами срока',()=>{
  const old=JSON.stringify([{...legacy[1],exceptions:{}}]);
  const shared=setup({'nedelya-planner-v1':old}),tab=browser(shared);
  for(let day=4;day<=8;day++)assert.equal(dataOn(tab,`2027-01-0${day}`).length,1);
  assert.equal(dataOn(tab,'2027-01-11').length,0);

  selectEditScope(tab,'2027-01-08','occurrence');
  tab.get('taskDate').value='2027-01-11';
  tab.get('taskForm').emit('submit');
  selectEditScope(tab,'2027-01-11','series');
  tab.get('taskName').value='Старые будни';
  tab.get('taskForm').emit('submit');

  const reopened=browser(shared);
  assert.equal(dataOn(reopened,'2027-01-08').length,0);
  assert.equal(dataOn(reopened,'2027-01-12').length,0);
  assert.deepEqual(dataOn(reopened,'2027-01-11').map(item=>[item.origin,item.name,item.until]),[
    ['2027-01-08','Старые будни','2027-01-08']
  ]);
  assert.equal(shared.data.get('nedelya-planner-v1'),old);
});
