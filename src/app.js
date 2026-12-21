import { createElement, PanelLeft, Settings, Plus, FileText, CalendarDays, PanelsTopLeft, Minus, Trash2, Maximize2, Minimize2, ChevronLeft, ChevronRight, ArrowLeft, X, ArrowLeftRight, Download } from 'lucide'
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
let anchor=today(), view=null, fromMonth=false, level=Number(Local.get('calendarZoom'))||0, solo, temporary, moving
const save = () => Store.setPages(pages)
function load() {
  pages = Store.getPages().map(p=>({...p}))
  if (!pages.length) {
    pages = [{id:'planner',name:'Notes',modes:['Doc','Calendar']},{id:'vision-default',name:'Vision Board',modes:['Whiteboard']}]
    Store.seedPages(pages)
  }
  for (const p of pages) p.modes ??= ['Doc']
  level = Number(Store.getPref('calendarZoom',Local.get('calendarZoom')))||0
  page = pages.find(p=>p.id===(page?.id||Store.getPref('active',Local.get('active')))) || pages[0]
  const collapsed = Store.getPref('collapsed',Local.get('collapsed')==='true')
  side.classList.toggle('compact',mobile.matches||collapsed===true||collapsed==='true')
  theme()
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
    Store.deletePage(p.id)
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
    const item = p || {id:uid()}
    if (!p) pages.push(item)
    Object.assign(item,{name:name.value.trim(),modes})
    d.close()
    save()
    openPage(item)
  }
}
function theme() {
  const root = document.documentElement
  const mode = Store.getPref('theme',Local.get('theme'))
  const accent = Store.getPref('accent',Local.get('accent'))||'#639afb'
  const scale = Number(Store.getPref('scale',Local.get('scale')))||100
  root.classList.toggle('light',mode==='light')
  root.style.setProperty('--accent',accent)
  root.style.fontSize = scale*.14+'px'
}
function settings() {
  const d = dialog('Settings')
  const row = el(d,'div','choices')
  for (const t of ['Dark','Light']) button(row,t,t,()=>{ Store.setPref('theme',t.toLowerCase()); theme(); settings() },document.documentElement.classList.contains('light')===(t==='Light')?'active':'')
  const accent = el(row,'label','','Accent ')
  field(accent,'color',Store.getPref('accent',Local.get('accent'))||'#639afb',v=>{ Store.setPref('accent',v); theme() })
  const scale = el(d,'label','scale')
  const curScale = Number(Store.getPref('scale',Local.get('scale')))||100
  const value = el(scale,'span','','UI scale '+curScale+'%')
  Object.assign(field(scale,'range',curScale,v=>{ Store.setPref('scale',Number(v)); value.textContent='UI scale '+v+'%'; theme() }),{min:80,max:150,step:5})
  el(d,'h3','','Shortcuts')
  const help = el(d,'dl')
  for (const [keys,desc] of [
    ['#  ##  ###','Heading · click its chevron to fold'],['-  []  1.','Lists · press Space after a marker'],['---','Divider followed by Space'],['**bold**  *italic*  ~~strike~~','Wrap text to format'],['Backspace','Undo a shortcut immediately'],['Enter twice','Leave a list'],['Esc','Clear typing styles or exit a table'],['Ctrl B / I / U','Bold, italic, underline'],['Ctrl S','Strikethrough selection or current line'],['Tab / Shift Tab','Indent lists or move between cells'],['@today  @fri  @mon-fri','Link a line to dates in this week'],['@!2027-01-01','Countdown to a date'],['@@today  @@mon-fri','Show live entries · Space to finish'],['<Page name>','Link to a page'],['Ctrl + scroll','Zoom the board · drag space to pan']
  ]) { el(help,'dt','',keys); el(help,'dd','',desc) }
  const actions = el(d,'div','choices')
  button(actions,Download,'Export backup',async()=>{
    const data = Store.exportAll()
    data.images = {}
    for (const id of new Set(JSON.stringify(data).match(/fbimg:[\w-]+/g))) data.images[id]=await imageDataUrl(id)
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
  Store.setPref('active',p.id)
  render()
}
export function openDate(date) {
  anchor=parseKey(date)
  view=null
  if (level===2) {
    level=1
    fromMonth=true
  }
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
  body.observer?.disconnect()
  body.replaceChildren()
  const pane=body.parentNode, tools=pane.querySelector('.tools')
  const monthly=level===2, unit=monthly?'month':'week'
  body.dataset.zoom=['detail','week','month'][level]
  tools.hidden=monthly
  const zoom=pane.querySelector('.calendarZoom')
  zoom.replaceChildren()
  const change=n=>{
    level+=n
    fromMonth=false
    Store.setPref('calendarZoom',level)
    if (level<2&&!monthly) {
      const top=topDay()
      body.dataset.zoom=level?'week':'detail'
      zoom.querySelector('span').textContent=level?'Week':'Detail'
      zoom.lastChild.disabled=!level
      for (const stamp of body.querySelectorAll('.stamp')) stamp.disabled=!level
      controls.querySelector('.back')?.remove()
      measure()
      jump(level?getMondayOfWeek(top):anchor)
    } else {
      view=null
      calendar(body)
    }
  }
  button(zoom,Minus,'Zoom out calendar',()=>change(1)).disabled=monthly
  el(zoom,'span','',['Detail','Week','Month'][level])
  button(zoom,Plus,'Zoom in calendar',()=>change(-1)).disabled=!level
  const controls = el(body,'div','week')
  if (fromMonth&&!monthly) button(controls,ArrowLeft,'Back to month',()=>{
    level=2
    fromMonth=false
    view=null
    calendar(body)
  },'back').append(el(null,'span','','Month'))
  button(controls,ChevronLeft,'Previous '+unit,()=>shift(-1))
  const monthLabel=el(controls,'label','month')
  const label=el(monthLabel,'span')
  const picker = field(monthLabel,'date',keyFor(anchor),()=>{})
  picker.onchange=()=>{ if(picker.value) go(parseKey(picker.value)) }
  picker.setAttribute('aria-label','Choose date')
  picker.onclick=()=>picker.showPicker?.()
  button(controls,ChevronRight,'Next '+unit,()=>shift(1))
  button(controls,'Today','Go to today',()=>go(today()),'today')
  let grid=body
  if (monthly) {
    grid=el(body,'div','monthGrid')
    const names=el(grid,'div','weekdays')
    for (let i=0;i<7;i++) el(names,'span','weekday',DOW_SHORT[(i+1)%7])
  }
  // The days scroll continuously: whole weeks are added ahead of the scroll position and dropped far behind it
  const days=el(grid,'div','days')
  const weeks=[], keep=monthly?26:5
  let horizontal=false, month=-1, gliding=0, goal=0, frame=0, seen='', chosen=keyFor(anchor)
  // Month rows are sized so the month being opened fits the view; scrolling keeps that size
  const fit=first=>days.style.setProperty('--weeks',Math.ceil(daysBetween(getMondayOfWeek(first),new Date(first.getFullYear(),first.getMonth()+1,1))/7))
  function makeWeek(monday) {
    const nodes=[]
    for (let i=0;i<7;i++) {
      const date=addDays(monday,i), iso=keyFor(date)
      if (monthly) {
        const cell=button(null,'',fmtDay(iso),()=>openDate(iso),'day')
        cell.dataset.month=date.getMonth()
        cell.dataset.iso=iso
        cell.classList.toggle('outside',month>=0&&date.getMonth()!==month)
        cell.classList.toggle('now',iso===keyFor(today()))
        cell.classList.toggle('chosen',iso===chosen)
        el(cell,'strong','',date.getDate())
        references(el(cell,'span','refs previewLines'),iso,iso)
        nodes.push(cell)
        continue
      }
      const row=el(null,'article',iso===keyFor(today())?'now':'')
      row.id='day-'+iso
      row.onfocusin=()=>anchor=date
      const stamp=button(row,DOW_SHORT[date.getDay()],'Open '+fmtDay(iso),()=>{anchor=date;change(-1)},'stamp')
      stamp.disabled=!level
      el(stamp,'strong','',date.getDate())
      nodes.push(row)
    }
    return {monday,nodes}
  }
  // Editors are created once the week is in the page, so they can find their pane
  function fillWeek(week) {
    if (monthly) return
    week.nodes.forEach((row,i)=>{
      const iso=keyFor(addDays(week.monday,i))
      const area=el(row,'div','entries')
      const editor=edit(area,Store.getDay(iso),html=>Store.setDay(iso,html))
      area.onclick=e=>{ if (e.target===area) editor.commands.focus('end') }
      references(el(area,'div','refs'),iso,iso,'cal:'+iso)
    })
  }
  const pos=()=>horizontal?days.scrollLeft:days.scrollTop
  const setPos=v=>horizontal?days.scrollLeft=v:days.scrollTop=v
  const size=()=>horizontal?days.clientWidth:days.clientHeight
  // Exact, unrounded positions inside the scrolled list, so rows and columns line up with its edge
  const edge=(n,side)=>n.getBoundingClientRect()[side]-days.getBoundingClientRect()[horizontal?'left':'top']+pos()
  const start=n=>edge(n,horizontal?'left':'top')
  const end=n=>edge(n,horizontal?'right':'bottom')
  const steps=()=>monthly?weeks.map(w=>w.nodes[0]):weeks.flatMap(w=>w.nodes)
  // Where the loaded days end: unlike the scroll size, this is not stretched to fill the view
  const total=()=>weeks.length?end(weeks.at(-1).nodes.at(-1)):0
  const dateOf=node=>{
    for (const w of weeks) { const i=w.nodes.indexOf(node); if (i>=0) return addDays(w.monday,i) }
  }
  function measure() {
    horizontal=getComputedStyle(days).gridAutoFlow.startsWith('column')
  }
  function firstVisible() {
    const p=pos()
    return steps().find(n=>end(n)>p+1)
  }
  function lastDay() {
    const p=pos()+size()-1
    const node=steps().findLast(n=>start(n)<p)
    return node?dateOf(node):anchor
  }
  function topDay() {
    const node=firstVisible()
    return node?dateOf(node):anchor
  }
  // Keeps whatever is on screen in place while weeks are added or removed before it
  function steady(fn) {
    const node=firstVisible(), offset=node?start(node)-pos():0
    fn()
    if (node?.isConnected) setPos(start(node)-offset)
  }
  function addAfter() {
    const week=makeWeek(addDays(weeks.at(-1).monday,7))
    days.append(...week.nodes)
    weeks.push(week)
    fillWeek(week)
  }
  function addBefore() {
    steady(()=>{
      const week=makeWeek(addDays(weeks[0].monday,-7))
      days.prepend(...week.nodes)
      weeks.unshift(week)
      fillWeek(week)
    })
  }
  function drop(week) {
    for (const node of week.nodes) { dispose(node); node.remove() }
  }
  function fill() {
    if (gliding||!size()) return
    for (let i=0;i<12&&pos()<size();i++) addBefore()
    for (let i=0;i<24&&pos()+size()*2>total();i++) addAfter()
    while (weeks.length>keep) {
      const first=firstVisible(), index=weeks.findIndex(w=>w.nodes.includes(first))
      if (index>weeks.length-1-index) steady(()=>drop(weeks.shift()))
      else drop(weeks.pop())
    }
  }
  function sync() {
    if (!size()) return
    const top=topDay()
    if (monthly) {
      const p=pos()+size()/2, row=steps().find(n=>end(n)>p)||steps().at(-1)
      const thursday=addDays(dateOf(row),3)
      if (thursday.getMonth()!==month) {
        month=thursday.getMonth()
        for (const cell of days.children) cell.classList.toggle('outside',Number(cell.dataset.month)!==month)
        label.textContent=thursday.toLocaleDateString('en',{month:'long',year:'numeric'})
      }
      // While gliding to a chosen place, that place stays the one a redraw would return to
      if (gliding) return
      view=dateOf(firstVisible())
      if (anchor.getMonth()!==month||anchor.getFullYear()!==thursday.getFullYear()) anchor=new Date(thursday.getFullYear(),month,1)
    } else {
      if (!gliding) {
        view=top
        if (anchor<top||anchor>lastDay()) anchor=top
      }
      const text=caption(top)
      if (text!==seen) label.textContent=seen=text
    }
    picker.value=keyFor(anchor)
  }
  function caption(top) {
    if (monthly) return top.toLocaleDateString('en',{month:'long',year:'numeric'})
    const first=level?top:getMondayOfWeek(top), last=addDays(first,6)
    const short=d=>MONTH_SHORT[d.getMonth()]
    return short(first)+' '+first.getDate()+' – '+(short(last)===short(first)?'':short(last)+' ')+last.getDate()+', '+last.getFullYear()
  }
  function rebuild(monday) {
    weeks.splice(0).forEach(drop)
    weeks.push(makeWeek(monday))
    days.append(...weeks[0].nodes)
    fillWeek(weeks[0])
  }
  // Scrolls so the given day (or the week holding it, in Month) starts at the top or left edge
  function jump(date,smooth) {
    const monday=getMondayOfWeek(date)
    let week=weeks.find(w=>+w.monday===+monday)
    if (!week) {
      smooth=false
      rebuild(monday)
      week=weeks[0]
    }
    const node=monthly?week.nodes[0]:week.nodes[daysBetween(monday,date)]
    for (let i=0;i<24&&start(node)+size()>total();i++) addAfter()
    const target=start(node)
    if (smooth&&Math.abs(target-pos())>1) {
      clearTimeout(gliding)
      view=monthly?monday:date
      const from=pos()
      goal=target
      // If the smooth scroll never starts (a background tab, for one), go straight there
      gliding=setTimeout(()=>{ if (Math.abs(pos()-from)<1) setPos(target); settle() },1200)
      days.scrollTo({[horizontal?'left':'top']:target,behavior:'smooth'})
    } else {
      setPos(target)
      fill()
      // Adding weeks before it can leave the day a fraction of a pixel off, so line it up again
      if (node.isConnected) setPos(start(node))
      sync()
    }
  }
  function settle() {
    clearTimeout(gliding)
    gliding=0
    fill()
    sync()
  }
  function shift(n) {
    if (monthly) return openMonth(anchor=new Date(anchor.getFullYear(),anchor.getMonth()+n,1))
    const top=topDay(), monday=getMondayOfWeek(top)
    jump(anchor=n<0&&+monday===+top?addDays(monday,-7):n<0?monday:addDays(monday,7),true)
  }
  function openMonth(first) {
    const rows=getComputedStyle(days).getPropertyValue('--weeks')
    fit(first)
    // Rows changing height move everything, so the view is first put back where it was
    const chosenDay=anchor
    if (getComputedStyle(days).getPropertyValue('--weeks')!==rows) jump(view)
    anchor=chosenDay
    jump(first,true)
  }
  function go(date) {
    anchor=date
    if (monthly) {
      month=-1
      chosen=keyFor(date)
      for (const cell of days.children) cell.classList.toggle('chosen',cell.dataset.iso===chosen)
      return openMonth(new Date(date.getFullYear(),date.getMonth(),1))
    }
    jump(level?getMondayOfWeek(date):date,true)
  }
  days.onscroll=()=>{
    if (reshape()) return
    if (gliding) return sync()
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(()=>{ if (!reshape()) { fill(); sync() } })
  }
  days.addEventListener('scrollend',()=>{ if (gliding&&Math.abs(pos()-goal)<2) settle() })
  // A mouse wheel scrolls sideways when the days run left to right, unless a day's own entries can still scroll
  days.onwheel=e=>{
    if (!horizontal||e.ctrlKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY)) return
    for (let n=e.target;n&&n!==days;n=n.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(n).overflowY)) continue
      if (e.deltaY>0?n.scrollTop+n.clientHeight<n.scrollHeight-1:n.scrollTop>0) return
    }
    e.preventDefault()
    days.scrollLeft+=e.deltaY*(e.deltaMode===1?16:1)
  }
  // A new size can turn the days from rows into columns, so the view is put back on the same day.
  // Scroll events caused by the change itself are not read as the person scrolling
  let last=''
  function reshape() {
    const shape=days.clientWidth+'x'+days.clientHeight
    if (shape===last||!days.clientWidth||!days.clientHeight) return false
    last=shape
    measure()
    clearTimeout(gliding)
    gliding=0
    jump(view)
    return true
  }
  body.observer=new ResizeObserver(()=>{
    if (!days.isConnected) return body.observer.disconnect()
    reshape()
  })
  const first=monthly?new Date(anchor.getFullYear(),anchor.getMonth(),1):anchor
  if (monthly) fit(first)
  view??=monthly?getMondayOfWeek(first):level?getMondayOfWeek(anchor):anchor
  rebuild(getMondayOfWeek(view))
  measure()
  jump(view)
  if (!size()) label.textContent=caption(monthly?first:view)
  body.observer.observe(days)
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
      const b=button(dock,icons[m],m,()=>showMode(m))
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
    if (m==='Whiteboard') board(body,tools,page.id)
    else {
      toolbar(tools)
      if (m==='Calendar') {
        tools.before(el(null,'div','calendarZoom'))
        calendar(body)
      }
      else {
        body.dataset.key=page.id
        edit(body,Store.getDoc(page.id),html=>Store.setDoc(page.id,html))
        body.scrollTop=Number(Local.get(page.id+':scroll'))||0
      }
    }
  }
  if (mobile.matches) {
    button(dock,Plus,'Add task',quickTask,'active').append('Task')
    showMode(modes.includes(phoneMode)?phoneMode:modes[0])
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
  if (!mobile.matches) Store.setPref('collapsed',side.classList.contains('compact'))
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
  Store.onRemoteChange(ev=>{
    if (ev.type==='overview') { load(); render(); return }
    if (ev.type==='page'&&ev.id===page.id) { render(); return }
    if (ev.type==='cal'&&document.querySelector('[id^="day-'+ev.month+'-"]')) render()
  })
  setInterval(refresh,60000)
})
