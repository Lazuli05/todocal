import { Minus, Plus, ChevronLeft, ChevronRight, ArrowLeft } from 'lucide'
import { $, el, button, field, dialog, mobile } from './ui'
import { page, openPage, showMode } from './app'
import { edit, dispose } from './editor'
import { references } from './dates'

let anchor=today(), view=null, fromMonth=false, level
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
export function quickTask() {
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
export function calendar(body) {
  level??=Number(Store.getPref('calendarZoom'))||0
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
  const days=el(grid,'div','days')
  const weeks=[], keep=monthly?26:5
  let horizontal=false, month=-1, gliding=0, goal=0, frame=0, seen='', chosen=keyFor(anchor)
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
      row.addEventListener('focusin',()=>anchor=date)
      const stamp=button(row,DOW_SHORT[date.getDay()],'Open '+fmtDay(iso),()=>{anchor=date;change(-1)},'stamp')
      stamp.disabled=!level
      el(stamp,'strong','',date.getDate())
      nodes.push(row)
    }
    return {monday,nodes}
  }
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
  const edge=(n,side)=>n.getBoundingClientRect()[side]-days.getBoundingClientRect()[horizontal?'left':'top']+pos()
  const start=n=>edge(n,horizontal?'left':'top')
  const end=n=>edge(n,horizontal?'right':'bottom')
  const steps=()=>monthly?weeks.map(w=>w.nodes[0]):weeks.flatMap(w=>w.nodes)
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
      gliding=setTimeout(()=>{ if (Math.abs(pos()-from)<1) setPos(target); settle() },1200)
      days.scrollTo({[horizontal?'left':'top']:target,behavior:'smooth'})
    } else {
      setPos(target)
      fill()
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
  days.onkeydown=e=>{
    if (e.key!=='Tab'||e.defaultPrevented||!e.target.matches('.ProseMirror')) return
    const row=e.target.closest('article')
    const editor=(e.shiftKey?row.previousSibling:row.nextSibling)?.querySelector('.editor').editor
    if (!editor) return
    e.preventDefault()
    editor.view.focus()
    editor.commands.focus('end')
  }
  days.onscroll=()=>{
    if (reshape()) return
    if (gliding) return sync()
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(()=>{ if (!reshape()) { fill(); sync() } })
  }
  days.addEventListener('scrollend',()=>{ if (gliding&&Math.abs(pos()-goal)<2) settle() })
  days.onwheel=e=>{
    if (!horizontal||e.ctrlKey||Math.abs(e.deltaX)>=Math.abs(e.deltaY)) return
    for (let n=e.target;n&&n!==days;n=n.parentElement) {
      if (!/auto|scroll/.test(getComputedStyle(n).overflowY)) continue
      if (e.deltaY>0?n.scrollTop+n.clientHeight<n.scrollHeight-1:n.scrollTop>0) return
    }
    e.preventDefault()
    days.scrollLeft+=e.deltaY*(e.deltaMode===1?16:1)
  }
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
