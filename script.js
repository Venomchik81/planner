'use strict';
const KEY='nedelya-planner-v2', OLD_KEY='nedelya-planner-v1';
const categories={personal:'Личное',construction:'Строительство',work:'Работа'};
const intervalUnits={daily:'дни',weekly:'недели',monthly:'месяцы'};
const $=id=>document.getElementById(id);
const pad=n=>String(n).padStart(2,'0');
function dateKey(d){return `${String(d.getFullYear()).padStart(4,'0')}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`}
function fromKey(key){
  const [year,month,day]=key.split('-').map(Number);
  const date=new Date(0);
  date.setHours(12,0,0,0);
  date.setFullYear(year,month-1,day);
  return date;
}
function addDays(d,n){const result=new Date(d);result.setDate(result.getDate()+n);return result}
const weekday=date=>(date.getDay()+6)%7+1;
function monday(d){return addDays(d,1-weekday(d))}
const weekKey=date=>dateKey(monday(date));
function daysBetween(startKey,endKey){
  // Count calendar days independently of clock changes in the local time zone.
  return (Date.parse(`${endKey}T00:00:00Z`)-Date.parse(`${startKey}T00:00:00Z`))/86_400_000;
}
const today=()=>dateKey(new Date());
let weekStart=weekKey(new Date()),selectedDay=today(),filter='all',editing=null,items=[];
let storageReady=false, formDirty=false, externalChange=false;
let customWeekdays=false, deletionScope='occurrence';
let dialogOpener=null;
let taskDrag=null, refreshAfterDrag=false;
const overdueDetails=new WeakMap();
const weekdayInputs=Array.from(document.querySelectorAll('input[name="repeatDay"]'));
const isObject=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
function validDate(value){if(typeof value!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(value))return false;const [y,m,d]=value.split('-').map(Number), date=new Date(0);date.setFullYear(y,m-1,d);return date.getFullYear()===y&&date.getMonth()===m-1&&date.getDate()===d}
function validFields(x, exception=false){
  if(!isObject(x))return false;
  if(!exception&&(typeof x.id!=='string'||!x.id||typeof x.name!=='string'||!x.name.trim()||!['personal','construction','work'].includes(x.category)||!validDate(x.date)))return false;
  for(const [key,value] of Object.entries(x)){
    if(key==='id'&&(typeof value!=='string'||!value))return false;
    if(key==='name'&&(typeof value!=='string'||!value.trim()))return false;
    if(key==='category'&&!['personal','construction','work'].includes(value))return false;
    if(key==='date'&&!validDate(value))return false;
    if(key==='time'&&(typeof value!=='string'||(value!==''&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))))return false;
    if(key==='note'&&typeof value!=='string')return false;
    if((key==='done'||key==='deleted')&&typeof value!=='boolean')return false;
  }
  return true;
}
function validateItem(item,legacy){
  const types=legacy?['none','daily','weekly','weekdays']:['none',...Object.keys(intervalUnits)];
  if(!validFields(item)||!types.includes(item.repeat))return false;
  if(item.until!==undefined&&item.until!==''&&!validDate(item.until))return false;
  if(item.exceptions!==undefined&&(!isObject(item.exceptions)||!Object.entries(item.exceptions).every(([date,value])=>validDate(date)&&validFields(value,true))))return false;
  if(legacy)return true;
  return Number.isSafeInteger(item.order)&&item.order>=0&&
    Number.isSafeInteger(item.interval)&&item.interval>0&&Array.isArray(item.days)&&
    (item.repeat!=='weekly'||item.days.length>0)&&
    item.days.every(day=>Number.isInteger(day)&&day>=1&&day<=7);
}
function readData(){
  const raw=localStorage.getItem(KEY);
  if(raw!==null){const data=JSON.parse(raw);if(!isObject(data)||data.version!==2||!Array.isArray(data.items)||!data.items.every(item=>validateItem(item,false))||new Set(data.items.map(item=>item.id)).size!==data.items.length||new Set(data.items.map(item=>item.order)).size!==data.items.length)throw Error('format');return data.items}
  const old=localStorage.getItem(OLD_KEY);
  if(old===null)return [];
  const data=JSON.parse(old);if(!Array.isArray(data)||!data.every(item=>validateItem(item,true))||new Set(data.map(item=>item.id)).size!==data.length)throw Error('legacy');
  const migrated=data.map((item,order)=>({...item,repeat:item.repeat==='weekdays'?'weekly':item.repeat,interval:1,days:item.repeat==='weekdays'?[1,2,3,4,5]:item.repeat==='weekly'?[weekday(fromKey(item.date))]:[],order}));
  const serialized=JSON.stringify({version:2,items:migrated});localStorage.setItem(KEY,serialized);
  if(localStorage.getItem(KEY)!==serialized)throw Error('write');
  return migrated;
}
function loadData(){try{items=readData();storageReady=true;return true}catch(e){storageReady=false;notify('Не удалось прочитать или сохранить данные. Изменения заблокированы; исходные данные сохранены.');return false}}
function persist(previous){
  if(!storageReady||externalChange){items=previous;if(editing)editing.item=items.find(item=>item.id===editing.item.id);notify('Изменения не сохранены. Сначала загрузите актуальные данные.');return false}
  try{const serialized=JSON.stringify({version:2,items});localStorage.setItem(KEY,serialized);if(localStorage.getItem(KEY)!==serialized)throw Error('write');return true}catch(e){items=previous;if(editing)editing.item=items.find(item=>item.id===editing.item.id);notify('Не удалось сохранить данные в браузере. Изменения не сохранены.');return false}
}
function snapshot(){return JSON.parse(JSON.stringify(items))}
function loadExternal(){
  if(!loadData())return;
  externalChange=false;
  formDirty=false;
  editing=null;
  $('storageWarning').hidden=true;
  $('formStorageWarning').hidden=true;
  for(const id of ['editScopeDialog','confirmDelete','taskDialog']){
    const dialog=$(id);
    if(dialog.open)dialog.close();
  }
  render();
}
window.addEventListener('storage',event=>{
  if(event.storageArea!==localStorage||(event.key!==KEY&&event.key!==null))return;
  if($('taskDialog').open&&formDirty){
    externalChange=true;
    $('storageWarning').hidden=false;
    $('formStorageWarning').hidden=false;
    return;
  }
  loadExternal();
});
$('reloadStorage').addEventListener('click',loadExternal);$('reloadFormStorage').addEventListener('click',loadExternal);
$('taskForm').addEventListener('input',()=>{formDirty=true});$('taskForm').addEventListener('change',()=>{formDirty=true});
loadData();
function notify(message){
  if($('taskDialog').open){
    const status=$('formStatus');
    status.hidden=false;
    status.textContent=message;
    return;
  }
  const toast=$('toast');
  toast.textContent=message;
  toast.classList.add('show');
  clearTimeout(notify.timer);
  notify.timer=setTimeout(()=>toast.classList.remove('show'),3500);
}
function fmt(date,options){return new Intl.DateTimeFormat('ru-RU',options).format(date).replace(/\.$/,'')}
function occursOn(item,date,key){
  if(key<item.date||(item.until&&key>item.until))return false;
  switch(item.repeat){
    case 'none': return key===item.date;
    case 'daily': return daysBetween(item.date,key)%item.interval===0;
    case 'weekly': {
      const startWeek=dateKey(monday(fromKey(item.date)));
      const weeks=Math.floor(daysBetween(startWeek,key)/7);
      return weeks%item.interval===0&&item.days.includes(weekday(date));
    }
    case 'monthly': {
      const start=fromKey(item.date);
      const months=(date.getFullYear()-start.getFullYear())*12+date.getMonth()-start.getMonth();
      const endOfMonth=new Date(date);
      endOfMonth.setMonth(date.getMonth()+1,0);
      return months%item.interval===0&&date.getDate()===Math.min(start.getDate(),endOfMonth.getDate());
    }
  }
  return false;
}
function occurrencesFor(date){
  const key=dateKey(date), occurrences=[];
  for(const item of items){
    const exceptions=item.exceptions??{};
    const candidates=[key];
    for(const [origin,override] of Object.entries(exceptions)){
      if(origin!==key&&override.date===key)candidates.push(origin);
    }
    for(const origin of candidates){
      const override=exceptions[origin];
      if(override?.deleted||(override?.date??origin)!==key)continue;
      if(!occursOn(item,origin===key?date:fromKey(origin),origin))continue;
      const data={...item,...override,date:key};
      occurrences.push({item,origin,data});
    }
  }
  return occurrences.sort((a,b)=>(a.data.time||'99:99').localeCompare(b.data.time||'99:99')||
    a.item.order-b.item.order||a.origin.localeCompare(b.origin));
}
function element(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el}
function overdue(data,key,now=new Date()){if(data.done)return false;if(!data.time)return key<dateKey(now);const due=fromKey(key),[hours,minutes]=data.time.split(':').map(Number);due.setHours(hours,minutes,0,0);return due<=now}
function gridControl(key){
  return Array.from($('week').querySelectorAll('[data-focus-key]')).find(control=>control.dataset.focusKey===key);
}
function restoreDialogFocus(){
  const opener=dialogOpener;
  dialogOpener=null;
  if(!opener)return;
  const key=opener.dataset.focusKey;
  const target=key?gridControl(key)??$('week').querySelector('.featured .day-select'):opener;
  if(target?.isConnected)target.focus({preventScroll:true});
}
function selectDay(key){
  if(selectedDay===key)return;
  selectedDay=key;
  for(const day of $('week').children){
    const featured=day.dataset.date===key;
    day.classList.toggle('featured',featured);
    day.querySelector('.day-select').setAttribute('aria-pressed',String(featured));
  }
  gridControl(`day:${key}`)?.focus();
}
function beginTaskDrag(event,occurrence,row){
  if(taskDrag||!event.isPrimary||event.button!==0)return;
  const handle=event.currentTarget;
  delete handle.dataset.dragged;
  handle.setPointerCapture(event.pointerId);
  taskDrag={
    pointerId:event.pointerId,handle,row,occurrence,
    startX:event.clientX,startY:event.clientY,x:event.clientX,y:event.clientY,
    preview:null,target:null,frame:null
  };
}
function dropDayAt(drag,x,y){
  const day=document.elementFromPoint(x,y)?.closest('.day[data-date]');
  return day&&day.dataset.date!==drag.occurrence.data.date?day:null;
}
function highlightDropDay(drag){
  const day=dropDayAt(drag,drag.x,drag.y);
  if(day===drag.target)return;
  drag.target?.classList.remove('drop-target');
  day?.classList.add('drop-target');
  drag.target=day;
}
function scrollDuringDrag(drag){
  if(taskDrag!==drag)return;
  const edge=64;
  const down=Math.max(0,drag.y-window.innerHeight+edge);
  const up=Math.max(0,edge-drag.y);
  const speed=Math.max(-18,Math.min(18,Math.round((down-up)/4)));
  if(speed&&drag.x>=0&&drag.x<window.innerWidth){
    window.scrollBy(0,speed);
    highlightDropDay(drag);
  }
  drag.frame=window.requestAnimationFrame(()=>scrollDuringDrag(drag));
}
function updateTaskDrag(event){
  const drag=taskDrag;
  if(!drag||event.pointerId!==drag.pointerId)return;
  drag.x=event.clientX;
  drag.y=event.clientY;
  if(!drag.preview){
    if(Math.hypot(drag.x-drag.startX,drag.y-drag.startY)<6)return;
    drag.handle.dataset.dragged='true';
    drag.row.classList.add('dragging');
    drag.preview=element('div','drag-preview',drag.occurrence.data.name);
    drag.preview.setAttribute('aria-hidden','true');
    document.body.append(drag.preview);
    drag.frame=window.requestAnimationFrame(()=>scrollDuringDrag(drag));
  }
  const left=Math.max(8,Math.min(drag.x+12,window.innerWidth-drag.preview.offsetWidth-8));
  const top=Math.max(8,Math.min(drag.y+12,window.innerHeight-drag.preview.offsetHeight-8));
  drag.preview.style.transform=`translate(${left}px, ${top}px)`;
  highlightDropDay(drag);
}
function clearTaskDrag(){
  const drag=taskDrag;
  if(!drag)return;
  taskDrag=null;
  if(drag.frame!==null)window.cancelAnimationFrame(drag.frame);
  drag.preview?.remove();
  drag.target?.classList.remove('drop-target');
  drag.row.classList.remove('dragging');
  if(drag.handle.hasPointerCapture(drag.pointerId))drag.handle.releasePointerCapture(drag.pointerId);
}
function endTaskDrag(event){
  const drag=taskDrag;
  if(!drag||event.pointerId!==drag.pointerId)return;
  const day=event.type==='pointerup'&&drag.preview?dropDayAt(drag,event.clientX,event.clientY):null;
  clearTaskDrag();
  if(day){
    const date=day.dataset.date;
    const {occurrence}=drag;
    const previous=snapshot();
    saveOccurrence(occurrence,{date});
    const saved=persist(previous);
    render();
    if(saved)gridControl(`move:${date}:${occurrence.origin}:${occurrence.item.id}`)?.focus({preventScroll:true});
  }else if(refreshAfterDrag)render();
}
function renderTask(occurrence){
  const {item,origin,data}=occurrence;
  const controlKey=`${data.date}:${origin}:${item.id}`;
  const task=element('div',data.done?'task done':'task');
  const checkLabel=element('label','task-check');
  const check=element('input','check');
  check.type='checkbox';
  check.checked=!!data.done;
  check.dataset.focusKey=`check:${controlKey}`;
  check.setAttribute('aria-label',`${data.done?'Отметить невыполненным':'Отметить выполненным'}: ${data.name}`);
  check.addEventListener('change',()=>{
    const previous=snapshot();
    item.exceptions??={};
    item.exceptions[origin]={...item.exceptions[origin],done:check.checked};
    persist(previous);
    render();
  });
  const checkMark=element('span','check-mark');
  checkMark.setAttribute('aria-hidden','true');
  checkLabel.append(check,checkMark);

  const body=element('button','task-body');
  body.type='button';
  body.dataset.focusKey=`task:${controlKey}`;
  body.setAttribute('aria-label',`Изменить дело: ${data.name}`);
  body.addEventListener('click',()=>chooseEdit(occurrence,body));
  const meta=element('span','task-meta');
  const category=element('span','task-category');
  category.append(element('span',`dot ${data.category}`),document.createTextNode(categories[data.category]??''));
  if(data.time)meta.append(element('span','',data.time));
  meta.append(category);
  if(item.repeat!=='none')meta.append(element('span','','Повтор'));
  const overdueLabel=element('span','overdue','Просрочено');
  overdueLabel.hidden=!overdue(data,data.date);
  overdueDetails.set(overdueLabel,data);
  meta.append(overdueLabel);
  body.append(element('span','task-name',data.name),meta);
  if(data.note)body.append(element('span','task-note',data.note));
  const handle=element('button','task-drag','⠿');
  handle.type='button';
  handle.dataset.focusKey=`move:${controlKey}`;
  handle.setAttribute('aria-label',`Перенести дело «${data.name}»`);
  handle.title='Перетащите на другой день';
  handle.addEventListener('pointerdown',event=>beginTaskDrag(event,occurrence,task));
  handle.addEventListener('click',event=>{
    if(event.detail&&handle.dataset.dragged)return;
    dialogOpener=handle;
    openEdit(occurrence);
    $('taskDate').focus();
  });
  task.append(checkLabel,body,handle);
  return task;
}
function renderDay(date,featured,currentDate){
  const key=dateKey(date);
  const label=fmt(date,{day:'numeric',month:'long'});
  const day=element('section',featured?'day featured':'day');
  day.dataset.date=key;
  day.addEventListener('click',event=>{
    if(!event.target.closest('button,label,input'))selectDay(key);
  });
  const header=element('div','day-head');
  const heading=element('h2','day-heading');
  const choice=element('button','day-select');
  choice.type='button';
  choice.dataset.focusKey=`day:${key}`;
  choice.setAttribute('aria-pressed',String(featured));
  choice.append(element('span','day-label',fmt(date,{weekday:'long'})),element('span','day-date',label));
  choice.addEventListener('click',()=>selectDay(key));
  heading.append(choice);

  const actions=element('div','day-controls');
  if(key===currentDate){
    choice.setAttribute('aria-current','date');
    actions.append(element('span','today-tag','Сегодня'));
  }
  if(key>=currentDate){
    const add=element('button','day-add icon-button secondary','＋');
    add.type='button';
    add.dataset.focusKey=`add:${key}`;
    add.setAttribute('aria-label',`Добавить дело на ${label}`);
    add.addEventListener('click',()=>openNew(key,add));
    actions.append(add);
  }
  header.append(heading,actions);
  day.append(header);

  const list=element('div','task-list');
  const allTasks=occurrencesFor(date);
  const tasks=filter==='all'?allTasks:allTasks.filter(({data})=>data.category===filter);
  for(const occurrence of tasks)list.append(renderTask(occurrence));
  day.append(list);
  if(tasks.length){
    const done=tasks.filter(occurrence=>occurrence.data.done).length;
    day.append(element('div','day-footer',`${done} из ${tasks.length} выполнено`));
  }else{
    day.append(element('p','empty',allTasks.length?'Нет дел в этой категории':'Пока нет дел'));
  }
  return day;
}
function render(){
  clearTaskDrag();
  refreshAfterDrag=false;
  const currentDate=today();
  if($('taskDialog').open&&!editing)$('taskDate').min=currentDate;
  const start=fromKey(weekStart);
  const end=addDays(start,6);
  const sameYear=start.getFullYear()===end.getFullYear();
  const sameMonth=sameYear&&start.getMonth()===end.getMonth();
  const firstOptions=sameMonth?{day:'numeric'}:{day:'numeric',month:'long',year:sameYear?undefined:'numeric'};
  const title=`${fmt(start,firstOptions)} — ${fmt(end,{day:'numeric',month:'long',year:'numeric'})}`;
  if($('weekTitle').textContent!==title)$('weekTitle').textContent=title;

  const dates=Array.from({length:7},(_,index)=>addDays(start,index));
  const featured=dates.find(date=>dateKey(date)===selectedDay)??dates[0];
  const focusedKey=document.activeElement?.dataset?.focusKey;
  $('week').replaceChildren(...dates.map(date=>renderDay(date,date===featured,currentDate)));
  if(focusedKey)gridControl(focusedKey)?.focus({preventScroll:true});
}
function setDefaultWeekday(){
  const date=$('taskDate').value;
  const day=validDate(date)?weekday(fromKey(date)):0;
  for(const input of weekdayInputs)input.checked=Number(input.value)===day;
}
function updateRepeatFields(){
  const repeat=editing?'none':$('taskRepeat').value;
  const repeats=Object.hasOwn(intervalUnits,repeat);
  $('intervalLabel').hidden=!repeats;
  $('repeatInterval').disabled=!repeats;
  $('intervalTitle').textContent=repeats?`Интервал (${intervalUnits[repeat]})`:'Интервал';
  $('weekdayGroup').hidden=repeat!=='weekly';
  $('weekdayGroup').disabled=repeat!=='weekly';
  weekdayInputs[0].setCustomValidity('');
  $('repeatInterval').setCustomValidity('');
  if(repeat==='weekly'&&!customWeekdays)setDefaultWeekday();
}
function showTaskForm(){
  formDirty=false;
  $('formStatus').hidden=true;
  const series=editing?.scope==='series';
  $('dateLabel').hidden=series;
  $('taskDate').disabled=series;
  $('taskDate').min=editing?'':today();
  $('repeatLabel').hidden=!!editing;
  $('taskRepeat').disabled=!!editing;
  $('taskDeleteActions').hidden=!editing;
  for(const id of ['taskName','taskDate','taskTime'])$(id).setCustomValidity('');
  updateRepeatFields();
  $('taskDialog').showModal();
  $('taskName').focus();
}
function openNew(date,opener=document.activeElement){
  dialogOpener=opener;
  editing=null;
  customWeekdays=false;
  $('taskForm').reset();
  $('taskRepeat').value='none';
  $('repeatInterval').value='1';
  $('taskDate').value=date;
  $('dialogTitle').textContent='Новое дело';
  $('editHint').hidden=true;
  showTaskForm();
}
function chooseEdit(occurrence,opener=document.activeElement){
  dialogOpener=opener;
  if(occurrence.item.repeat==='none'){
    openEdit(occurrence);
    return;
  }
  editing=occurrence;
  const dialog=$('editScopeDialog');
  dialog.returnValue='';
  dialog.showModal();
}
$('editScopeDialog').addEventListener('close',()=>{
  const scope=$('editScopeDialog').returnValue;
  if(editing&&(scope==='occurrence'||scope==='series'))openEdit(editing,scope);
  else{
    editing=null;
    restoreDialogFocus();
  }
});
function openEdit(occurrence,scope='occurrence'){
  editing={...occurrence,scope};
  const series=scope==='series';
  const recurring=occurrence.item.repeat!=='none';
  const data=series?occurrence.item:occurrence.data;
  $('dialogTitle').textContent=series?'Изменить серию':'Изменить дело';
  $('taskName').value=data.name;
  $('taskCategory').value=data.category;
  $('taskDate').value=data.date;
  $('taskTime').value=data.time??'';
  $('taskNote').value=data.note??'';
  $('editHint').hidden=!recurring;
  $('editHint').textContent=series?'Чтобы изменить дату начала или график, удалите серию и создайте новую.':'Изменения относятся только к этому повторению.';
  $('deleteTask').textContent=recurring?'Удалить только это дело':'Удалить дело';
  $('deleteSeries').hidden=!recurring;
  showTaskForm();
}
function requireValid(input,valid,message){
  input.setCustomValidity(valid?'':message);
  if(!valid)input.reportValidity();
  return valid;
}
function saveOccurrence(occurrence,fields){
  const {item,origin,data}=occurrence;
  const original={...data,name:data.name.trim(),note:data.note??''};
  const changed={...item.exceptions?.[origin]};
  for(const [field,value] of Object.entries(fields)){
    if(value!==original[field])changed[field]=value;
  }
  if(Object.keys(changed).length){
    item.exceptions??={};
    item.exceptions[origin]=changed;
  }
}
function commitTaskChange(previous){
  if(persist(previous)){
    $('taskDialog').close();
    formDirty=false;
  }
  render();
}
$('taskForm').addEventListener('submit',event=>{
  event.preventDefault();
  const fields={
    name:$('taskName').value.trim(),
    category:$('taskCategory').value,
    time:$('taskTime').value,
    note:$('taskNote').value
  };
  const series=editing?.scope==='series';
  const date=series?editing.item.date:$('taskDate').value;
  if(!requireValid($('taskName'),Boolean(fields.name),'Введите название дела'))return;
  const dateError=!validDate(date)?'Укажите дату':
    !editing&&date<today()?'Выберите сегодня или более позднюю дату':'';
  if(!requireValid($('taskDate'),!dateError,dateError))return;
  if(!requireValid($('taskTime'),/^([01]\d|2[0-3]):[0-5]\d$/.test(fields.time),'Укажите время'))return;

  const previous=snapshot();
  if(series){
    Object.assign(editing.item,fields);
  }else if(editing){
    saveOccurrence(editing,{...fields,date});
  }else{
    const repeat=$('taskRepeat').value;
    if(repeat!=='none'&&!Object.hasOwn(intervalUnits,repeat))return;
    const interval=repeat==='none'?1:Number($('repeatInterval').value);
    if(!requireValid($('repeatInterval'),Number.isSafeInteger(interval)&&interval>0,'Введите целое число от 1'))return;
    const days=repeat==='weekly'?weekdayInputs.filter(input=>input.checked).map(input=>Number(input.value)):[];
    if(!requireValid(weekdayInputs[0],repeat!=='weekly'||days.length>0,'Выберите хотя бы один день недели'))return;
    items.push({
      id:globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`,
      ...fields,date,repeat,interval,days,until:'',exceptions:{},
      order:items.reduce((max,item)=>Math.max(max,item.order),-1)+1
    });
  }
  commitTaskChange(previous);
});
$('taskRepeat').addEventListener('change',updateRepeatFields);
$('taskDate').addEventListener('input',()=>{
  if(!editing&&$('taskRepeat').value==='weekly'&&!customWeekdays)setDefaultWeekday();
});
for(const id of ['taskDate','taskTime','taskName','repeatInterval']){
  $(id).addEventListener('input',()=>$(id).setCustomValidity(''));
}
for(const input of weekdayInputs){
  input.addEventListener('change',()=>{
    customWeekdays=true;
    weekdayInputs[0].setCustomValidity('');
  });
}
function confirmDeletion(scope){
  if(!editing)return;
  deletionScope=scope;
  const dialog=$('confirmDelete');
  dialog.returnValue='';
  $('confirmDeleteMessage').textContent=scope==='series'?'Удалить всю серию со всеми повторениями?':
    editing.item.repeat==='none'?'Удалить это дело?':'Удалить только это повторение?';
  dialog.showModal();
}
$('deleteTask').addEventListener('click',()=>confirmDeletion('occurrence'));
$('deleteSeries').addEventListener('click',()=>confirmDeletion('series'));
$('confirmDelete').addEventListener('close',()=>{
  if($('confirmDelete').returnValue!=='delete'||!editing)return;
  const previous=snapshot();
  const {item,origin}=editing;
  if(item.repeat==='none'||deletionScope==='series'){
    items=items.filter(candidate=>candidate!==item);
  }else{
    item.exceptions??={};
    item.exceptions[origin]={deleted:true};
  }
  commitTaskChange(previous);
});
$('taskDialog').addEventListener('close',()=>{
  formDirty=false;
  editing=null;
  restoreDialogFocus();
});
$('taskDialog').addEventListener('click',event=>{
  if(event.target===$('taskDialog'))$('taskDialog').close();
});
$('closeDialog').addEventListener('click',()=>$('taskDialog').close());
$('cancelDialog').addEventListener('click',()=>$('taskDialog').close());
$('addTask').addEventListener('click',event=>openNew(today(),event.currentTarget));

function viewWeek(start,now=new Date()){
  weekStart=start;
  selectedDay=start===weekKey(now)?dateKey(now):start;
  render();
}
function viewToday(){
  const now=new Date();
  viewWeek(weekKey(now),now);
}
function shiftWeek(days){viewWeek(dateKey(addDays(fromKey(weekStart),days)))}
$('prevWeek').addEventListener('click',()=>shiftWeek(-7));
$('nextWeek').addEventListener('click',()=>shiftWeek(7));
$('todayButton').addEventListener('click',viewToday);
document.querySelector('.brand').addEventListener('click',event=>{
  event.preventDefault();
  viewToday();
});
const filters=document.querySelectorAll('.filter');
for(const button of filters){
  button.addEventListener('click',()=>{
    filter=button.dataset.filter;
    for(const choice of filters)choice.setAttribute('aria-pressed',String(choice===button));
    render();
  });
}
function refreshWeek(){
  if(!taskDrag){
    render();
    return;
  }
  refreshAfterDrag=true;
  const now=new Date();
  for(const label of $('week').querySelectorAll('.overdue')){
    const data=overdueDetails.get(label);
    label.hidden=!overdue(data,data.date,now);
  }
}
$('week').addEventListener('pointermove',updateTaskDrag);
for(const type of ['pointerup','pointercancel','lostpointercapture'])$('week').addEventListener(type,endTaskDrag);
window.addEventListener('keydown',event=>{
  if(event.key!=='Escape'||!taskDrag)return;
  event.preventDefault();
  clearTaskDrag();
  if(refreshAfterDrag)render();
});
window.addEventListener('focus',refreshWeek);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)clearTaskDrag();
  else refreshWeek();
});
setInterval(refreshWeek,60000);
render();
