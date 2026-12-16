import { createElement, PanelLeft, Settings, Plus, FileText, CalendarDays, PanelsTopLeft, Minus, Trash2, Maximize2, Minimize2, ChevronLeft, ChevronRight, X, ArrowLeftRight, Download } from 'lucide'
import { edit, toolbar, dispose } from './editor'
import { board } from './board'
import { refresh, references } from './dates'

export const $ = s => document.querySelector(s)
export function el(parent, tag, cls='', text='') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  parent?.append(e)
  return e
}
export function button(parent, icon, title, click, cls='') {
  const b = el(parent,'button',cls)
  b.type = 'button'
  b.title = title
  b.setAttribute('aria-label',title)
  if (typeof icon === 'string') b.textContent = icon
  else b.append(createElement(icon,{attrs:{width:16,height:16,'stroke-width':1.7}}))
  b.onclick = click
  return b
}
export function drag(e, move, end=()=>{}) {
  e.preventDefault()
  e.stopPropagation()
  const target = e.currentTarget
  target.setPointerCapture(e.pointerId)
  target.onpointermove = ev => move(ev.clientX-e.clientX,ev.clientY-e.clientY)
  target.onlostpointercapture = () => {
    target.onpointermove = target.onlostpointercapture = null
    end()
  }
}
export function field(parent,type,value,change) {
  const input = el(parent,'input')
  input.spellcheck=false
  input.type = type
  input.value = value
  input.oninput = () => change(input.value)
  return input
}
export function dialog(title) {
  const d = $('dialog')
  d.replaceChildren()
  const h = el(d,'h2','',title)
  button(h,X,'Close',()=>d.close())
  d.showModal()
  return d
}
export const json = (value,fallback) => {
  try { return JSON.parse(value) ?? fallback } catch { return fallback }
}
const icons = { Doc:FileText, Calendar:CalendarDays, Whiteboard:PanelsTopLeft }
export const mobile=matchMedia('(max-width:760px)')
const main = $('main'), side = $('aside'), nav = $('nav')
const dock=el(document.body,'div','dock')
let phoneMode
export let pages, page
let anchor=today(), level=Number(Local.get('calendarZoom'))||0, solo, temporary, moving
export function key(p,mode) {
  const base = p.type==='planner' ? MAIN_NOTES_KEY : V2+(p.storageKey||p.id)
  return (mode==='Whiteboard') === (p.type==='vision') ? base : base+':extra'
}
const save = () => Store.set(TABS_KEY,JSON.stringify(pages))
function load() {
  pages = json(Store.get(TABS_KEY),[])
  if (!pages.length) pages = [{id:'planner',name:'Notes',type:'planner'},{id:'vision-default',name:'Vision Board',type:'vision',storageKey:'vision-board'}]
  for (const p of pages) p.modes ??= p.type==='vision' ? ['Whiteboard'] : p.type==='planner' ? ['Doc','Calendar'] : ['Doc']
  page = pages.find(p=>p.id===(page?.id||Local.get('active'))) || pages[0]
}
function sidebar() {
  nav.replaceChildren()
  for (const p of pages) {
    const row = el(nav,'div',p===page?'current':'')
    const link = button(row,icons[p.modes[0]],p.name,()=>openPage(p),'page')
    el(link,'span','',p.name)
    button(row,'•••','Page settings',()=>configure(p),'more')
    row.draggable = true
    row.ondragstart = e => { moving=p; e.dataTransfer.setData('text/plain',p.name) }
    row.ondragover = e => { if (moving) e.preventDefault() }
    row.ondragend = () => moving=null
    row.ondrop = e => {
      if (!moving) return
      e.preventDefault()
      const i = pages.indexOf(p)
      pages.splice(pages.indexOf(moving),1)
      pages.splice(i,0,moving)
      moving=null
      save()
      sidebar()
    }
  }
  button(nav,Plus,'New page',()=>configure(),'add').append(el(null,'span','','New page'))
}
function configure(p) {
  const d = dialog(p?'Page settings':'New page')
  const form = el(d,'form')
  const name = field(form,'text',p?.name||'',()=>name.setCustomValidity(''))
  name.placeholder = 'Page name'
  name.required = true
  name.maxLength = 80
  name.select()
  el(form,'p','muted','Choose one or two views. The calendar is shared across pages.')
  const modes = [...(p?.modes||['Doc'])]
  const choices = el(form,'div','choices')
  function draw() {
    choices.replaceChildren()
    for (const m in icons) {
      const active = modes.includes(m)
      const b = button(choices,icons[m],m,()=>{
        if (active) modes.splice(modes.indexOf(m),1)
        else modes.push(m)
        draw()
      },active?'active':'')
      b.append(m)
      b.disabled = active ? modes.length===1 : modes.length===2
    }
    if (modes.length===2) button(choices,ArrowLeftRight,'Swap sides',()=>{ modes.reverse(); draw() }).append(modes.join('  /  '))
  }
  draw()
  const actions = el(form,'div','actions')
  if (p) button(actions,Trash2,'Delete page',async()=>{
    d.close()
    if (!await askConfirm('Delete “'+p.name+'” and its document and whiteboard? Shared calendar entries will stay.')) return
    pages.splice(pages.indexOf(p),1)
    for (const mode of ['Doc','Whiteboard']) Store.remove(key(p,mode))
    if (!pages.length) pages.push({id:uid(),name:'Notes',modes:['Doc','Calendar']})
    save()
    openPage(page===p?pages[0]:page)
  },'danger').append('Delete')
  el(actions,'button','primary',p?'Save':'Create page')
  form.onsubmit = e => {
    e.preventDefault()
    if (!name.value.trim()||pages.some(other=>other!==p&&other.name.toLowerCase()===name.value.trim().toLowerCase())) {
      name.setCustomValidity('Choose a unique page name.')
      return name.reportValidity()
    }
    const item = p || {id:uid(),type:'doc'}
    if (!p) pages.push(item)
    Object.assign(item,{name:name.value.trim(),modes})
    d.close()
    save()
    openPage(item)
  }
}
function theme() {
  const root = document.documentElement
  root.classList.toggle('light',Local.get('theme')==='light')
  root.style.setProperty('--accent',Local.get('accent')||'#639afb')
  root.style.fontSize = (Number(Local.get('scale'))||100)*.14+'px'
}
function settings() {
  const d = dialog('Settings')
  const row = el(d,'div','choices')
  for (const t of ['Dark','Light']) button(row,t,t,()=>{ Local.set('theme',t.toLowerCase()); theme(); settings() },document.documentElement.classList.contains('light')===(t==='Light')?'active':'')
  const accent = el(row,'label','','Accent ')
  field(accent,'color',Local.get('accent')||'#639afb',v=>{ Local.set('accent',v); theme() })
  const scale = el(d,'label','scale')
  const value = el(scale,'span','','UI scale '+(Local.get('scale')||100)+'%')
  Object.assign(field(scale,'range',Local.get('scale')||100,v=>{ Local.set('scale',v); value.textContent='UI scale '+v+'%'; theme() }),{min:80,max:150,step:5})
  el(d,'h3','','Shortcuts')
  const help = el(d,'dl')
  for (const [keys,desc] of [
    ['#  ##  ###','Heading · click its chevron to fold'],['-  []  1.','Lists · press Space after a marker'],['---','Divider followed by Space'],['**bold**  *italic*  ~~strike~~','Wrap text to format'],['Backspace','Undo a shortcut immediately'],['Enter twice','Leave a list'],['Esc','Clear typing styles or exit a table'],['Ctrl B / I / U','Bold, italic, underline'],['Ctrl S','Strikethrough selection or current line'],['Tab / Shift Tab','Indent lists or move between cells'],['@today  @fri  @mon-fri','Link a line to dates in this week'],['@!2027-01-01','Countdown to a date'],['@@today  @@mon-fri','Show live entries · Space to finish'],['<Page name>','Link to a page'],['Ctrl + scroll','Zoom the board · drag space to pan']
  ]) { el(help,'dt','',keys); el(help,'dd','',desc) }
  const actions = el(d,'div','choices')
  button(actions,Download,'Export backup',async()=>{
    const data = Object.fromEntries(Store.keys().map(k=>[k,Store.get(k)]))
    for (const id of new Set(JSON.stringify(data).match(/fbimg:[\w-]+/g))) data[id]=await imageDataUrl(id)
    const a = el(null,'a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
    a.download = 'todocal-'+keyFor(today())+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  }).append('Export')
  button(actions,'Old version','Use the old version',switchToOldVersion)
  button(actions,'Sign out','Sign out',signOutNow)
}
export function openPage(p,mode) {
  if (!p) return toast('That page was deleted.')
  if (mobile.matches) side.classList.add('compact')
  page=p
  phoneMode=mode||p.modes[0]
  temporary=mode && !p.modes.includes(mode) ? mode : null
  solo=null
  Local.set('active',p.id)
  render()
}
export function openDate(date) {
  anchor=parseKey(date)
  if (level===2) level=1
  if (!$('.calendar')||$('.calendar').closest('section').hidden) openPage(page,'Calendar')
  else calendar($('.calendar'))
  if (mobile.matches) showMode('Calendar')
  const row = document.getElementById('day-'+date)
  if (!row) return
  row.scrollIntoView({block:'nearest'})
  row.animate([{background:'var(--soft)'},{background:'transparent'}],{duration:1200})
}
function showMode(mode) {
  phoneMode=mode
  for (const pane of main.querySelectorAll('section')) pane.classList.toggle('visible',pane.dataset.mode===mode)
  for (const b of dock.children) if (b.dataset.mode) b.setAttribute('aria-pressed',b.dataset.mode===mode)
}
function quickTask() {
  const d=dialog('Add task')
  const form=el(d,'form')
  const task=field(form,'text','',()=>{})
  task.placeholder='What needs doing?'
  task.required=true
  task.enterKeyHint='done'
  const row=el(form,'div','choices')
  const date=field(form,'date',keyFor(today()),highlight)
  date.required=true
  date.setAttribute('aria-label','Task date')
  const days=['Today','Tomorrow'].map((label,i)=>button(row,label,label,()=>{
    date.value=keyFor(addDays(today(),i))
    highlight()
  }))
  function highlight() {
    days.forEach((b,i)=>b.classList.toggle('active',date.value===keyFor(addDays(today(),i))))
  }
  highlight()
  const actions=el(form,'div','actions')
  button(actions,'Cancel','Cancel',()=>d.close())
  el(actions,'button','primary','Add task')
  form.onsubmit=e=>{
    e.preventDefault()
    if (!task.value.trim()) return task.focus()
    const iso=date.value
    d.close()
    openDate(iso)
    const ed=document.getElementById('day-'+iso).querySelector('.editor').editor
    const {tr,doc,schema}=ed.state
    const line=schema.nodes.paragraph.create(null,schema.text(task.value.trim()))
    const item=schema.nodes.taskItem.create(null,line)
    if (doc.lastChild.type.name==='taskList') tr.insert(doc.content.size-1,item)
    else tr.replaceWith(doc.lastChild.type.name==='paragraph'&&!doc.lastChild.content.size?doc.content.size-2:doc.content.size,doc.content.size,schema.nodes.taskList.create(null,item))
    ed.view.dispatch(tr)
    Store.flushAll()
    ed.view.dom.querySelector('ul:last-child>li:last-child')?.scrollIntoView({block:'nearest'})
  }
  task.focus()
}
function calendar(body) {
  dispose(body)
  body.replaceChildren()
  const pane=body.parentNode, tools=pane.querySelector('.tools')
  const monthly=level===2, unit=monthly?'month':'week'
  body.dataset.zoom=['detail','week','month'][level]
  tools.hidden=monthly
  const zoom=pane.querySelector('.calendarZoom')
  zoom.replaceChildren()
  const change=n=>{
    level+=n
    Local.set('calendarZoom',level)
    if (level<2&&!monthly) {
      body.dataset.zoom=level?'week':'detail'
      zoom.querySelector('span').textContent=level?'Week':'Detail'
      zoom.lastChild.disabled=!level
      for (const stamp of body.querySelectorAll('.stamp')) stamp.disabled=!level
      body.scrollTop=0
    } else calendar(body)
    if (!level) document.getElementById('day-'+keyFor(anchor))?.scrollIntoView({block:'nearest'})
  }
  button(zoom,Minus,'Zoom out calendar',()=>change(1)).disabled=monthly
  el(zoom,'span','',['Detail','Week','Month'][level])
  button(zoom,Plus,'Zoom in calendar',()=>change(-1)).disabled=!level
  const controls = el(body,'div','week')
  const year=anchor.getFullYear(), idx=anchor.getMonth()
  const week=getMondayOfWeek(monthly?new Date(year,idx,1):anchor)
  const shift = n=>{
    anchor=monthly?new Date(year,idx+n,1):addDays(anchor,n*7)
    calendar(body)
  }
  button(controls,ChevronLeft,'Previous '+unit,()=>shift(-1))
  const last = addDays(week,6)
  const month = d=>MONTH_SHORT[d.getMonth()]
  const label = monthly?anchor.toLocaleDateString('en',{month:'long',year:'numeric'}):month(week)+' '+week.getDate()+' – '+(month(last)===month(week)?'':month(last)+' ')+last.getDate()+', '+last.getFullYear()
  const monthLabel=el(controls,'label','month',label)
  const go=date=>{
    if (!monthly) return openDate(date)
    anchor=parseKey(date)
    calendar(body)
  }
  const picker = field(monthLabel,'date',keyFor(anchor),()=>{})
  picker.onchange=()=>{ if(picker.value) go(picker.value) }
  picker.setAttribute('aria-label','Choose date')
  picker.onclick=()=>picker.showPicker?.()
  button(controls,ChevronRight,'Next '+unit,()=>shift(1))
  button(controls,'Today','Go to today',()=>go(keyFor(today())),'today')
  body.scrollTop=0
  const days=el(body,'div','days')
  if (monthly) {
    const weeks=Math.ceil(daysBetween(week,new Date(year,idx+1,1))/7)
    days.style.setProperty('--weeks',weeks)
    for (let i=0;i<7;i++) el(days,'span','weekday',DOW_SHORT[(i+1)%7])
    for (let i=0;i<weeks*7;i++) {
      const date=addDays(week,i), iso=keyFor(date)
      const cell=button(days,'',fmtDay(iso),()=>openDate(iso),'day')
      cell.classList.toggle('outside',date.getMonth()!==idx)
      cell.classList.toggle('now',iso===keyFor(today()))
      cell.classList.toggle('chosen',iso===keyFor(anchor))
      el(cell,'strong','',date.getDate())
      references(el(cell,'span','refs previewLines'),iso,iso)
    }
    return
  }
  for (let i=0;i<7;i++) {
    const date=addDays(week,i), iso=keyFor(date)
    const row=el(days,'article',iso===keyFor(today())?'now':'')
    row.id='day-'+iso
    row.onfocusin=()=>anchor=date
    const stamp=button(row,DOW_SHORT[date.getDay()],'Open '+fmtDay(iso),()=>{anchor=date;change(-1)},'stamp')
    stamp.disabled=!level
    el(stamp,'strong','',date.getDate())
    const area=el(row,'div','entries')
    const k=CALENDAR_KEY_PREFIX+iso
    const editor=edit(area,Store.get(k),html=>Store.set(k,html))
    area.onclick=e=>{ if (e.target===area) editor.commands.focus('end') }
    references(el(area,'div','refs'),iso,iso,k)
  }
}
function render() {
  const previous=main.querySelector('.doc')
  if (previous?.clientHeight) Local.set(previous.dataset.key+':scroll',previous.scrollTop)
  solo=null
  dispose(main)
  main.replaceChildren()
  sidebar()
  const modes = mobile.matches?[...new Set([...page.modes,temporary,'Calendar'].filter(Boolean))]:temporary?[temporary]:page.modes
  dock.replaceChildren()
  main.classList.toggle('split',!mobile.matches&&modes.length===2)
  const ratio = v=>main.style.setProperty('--split',v+'%')
  ratio(page.split||50)
  for (const [i,m] of modes.entries()) {
    if (i&&!mobile.matches) {
      const divider=el(main,'div','divider')
      divider.title='Drag to resize · double-click to reset'
      divider.ondblclick=()=>{ ratio(page.split=50); save() }
      divider.onpointerdown=e=>{
        const rect=main.getBoundingClientRect()
        drag(e,dx=>{
          const portion=(e.clientX+dx-rect.left)/rect.width
          ratio(page.split=clamp(portion*100,18,82))
        },save)
      }
    }
    const pane=el(main,'section')
    pane.dataset.mode=m
    const bar=el(pane,'header')
    const title=button(bar,icons[m],'Page settings',()=>configure(page),'title')
    el(title,'span','',m==='Doc'?page.name:m)
    const tools=el(bar,'div','tools')
    if (mobile.matches) {
      const b=button(dock,icons[m],m,()=>{
        showMode(m)
        if (m==='Calendar'&&!$('.calendar').scrollTop) $('.now')?.scrollIntoView({block:'nearest'})
      })
      b.dataset.mode=m
      b.append(m)
    } else if (page.modes.length===2||temporary) {
      const expand=button(bar,temporary?Minimize2:Maximize2,temporary?'Restore layout':'Expand '+m,()=>{
        if (temporary) return openPage(page)
        solo=solo?null:m
        for (const child of main.children) child.hidden=!!solo&&child!==pane
        main.classList.toggle('split',!solo)
        const title=solo?'Restore layout':'Expand '+m
        expand.title=title
        expand.setAttribute('aria-label',title)
        expand.replaceChildren(createElement(solo?Minimize2:Maximize2))
      })
    }
    const body=el(pane,'div',m.toLowerCase())
    if (m==='Whiteboard') board(body,tools,key(page,m))
    else {
      toolbar(tools)
      if (m==='Calendar') {
        tools.before(el(null,'div','calendarZoom'))
        calendar(body)
      }
      else {
        const k=key(page,m)
        body.dataset.key=k
        edit(body,Store.get(k),html=>Store.set(k,html))
        body.scrollTop=Number(Local.get(k+':scroll'))||0
      }
    }
  }
  if (mobile.matches) {
    button(dock,Plus,'Add task',quickTask,'active').append('Task')
    showMode(modes.includes(phoneMode)?phoneMode:modes[0])
    $('.now')?.scrollIntoView({block:'nearest'})
  }
  refresh()
}
theme()
mobile.onchange=()=>{
  side.classList.toggle('compact',mobile.matches||Local.get('collapsed')==='true')
  if (page) render()
}
side.classList.toggle('compact',mobile.matches||Local.get('collapsed')==='true')
$('aside header').prepend(button(null,PanelLeft,'Toggle sidebar',()=>{
  side.classList.toggle('compact')
  if (!mobile.matches) Local.set('collapsed',side.classList.contains('compact'))
}))
main.addEventListener('click',e=>{
  if (!mobile.matches||side.classList.contains('compact')) return
  side.classList.add('compact')
  e.stopPropagation()
},true)
button($('footer'),Settings,'Settings',settings).append(el(null,'span','','Settings'))
Store.init().then(()=>{
  load()
  $('#loading').hidden=true
  side.hidden=main.hidden=false
  render()
  Store.onChange(debounce(refresh,160))
  Store.onRemoteChange(k=>{
    if (k===TABS_KEY) load()
    if ([TABS_KEY,key(page,'Doc'),key(page,'Whiteboard')].includes(k)||document.getElementById('day-'+k.slice(CALENDAR_KEY_PREFIX.length))) render()
  })
  setInterval(refresh,60000)
})
