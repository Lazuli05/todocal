import { Minus, Plus, X, ChevronLeft, ChevronRight, ArrowLeft } from 'lucide'
import { $, el, button, field } from './ui'
import { page, openPage } from './app'
import { edit, dispose } from './editor'
import { references, pattern, token } from './dates'
import { pref } from './settings'

let anchor=today(), view=null, fromMonth=false, level, weekends=false
const weekend=date=>date.getDay()%6===0
const flash=row=>{
  row.scrollIntoView({block:'nearest'})
  row.animate([{background:'var(--soft)'},{background:'transparent'}],{duration:1200})
}
export function openDate(date) {
  anchor=parseKey(date)
  view=null
  weekends||=weekend(anchor)
  if (level===2) {
    level=1
    fromMonth=true
  }
  if (!$('section:not([hidden])>.calendar')) openPage(page,'Calendar')
  calendar($('.calendar'))
  const row=document.getElementById('day-'+date)
  if (row) flash(row)
}
export function quickTask() {
  const old=$('.quick')
  if (old) return old.contains(document.activeElement)?old.leave():old.querySelector('input').focus()
  const at=document.activeElement, back=at.closest('.editor')?.editor, caret=back?.state.selection
  const form=el($('main'),'form','quick')
  const leave=form.leave=()=>{
    form.remove()
    if (back&&!back.isDestroyed) {
      back.commands.setTextSelection({from:caret.from,to:caret.to})
      back.view.focus()
    } else at.focus({preventScroll:true})
  }
  let day=keyFor(today()), added
  const task=field(form,'text','',()=>{ added=null; show() })
  task.placeholder='What needs doing?  @fri sets the day'
  task.enterKeyHint='done'
  task.setAttribute('aria-label','New task')
  const row=el(form,'div','when')
  const days=['Today','Tomorrow'].map((label,i)=>button(row,label,label,()=>choose(keyFor(addDays(today(),i)))))
  const label=el(row,'label','month'), text=el(label,'span'), date=field(label,'date',day,v=>v&&choose(v))
  date.setAttribute('aria-label','Task date')
  date.onclick=()=>date.showPicker?.()
  const shown=button(row,'','Show the added task',()=>{ const iso=added; form.remove(); openDate(iso) },'today')
  button(form,X,'Close',leave)
  function choose(iso) {
    day=iso
    task.value=task.value.split(/\s+/).filter(w=>!single(w)).join(' ')
    show()
    task.focus({preventScroll:true})
  }
  function chip(word) {
    const match=pattern.exec(' '+word+' ')
    const t=match&&token(match)
    if (t&&t.until<keyFor(today())&&!/\d|yest/i.test(word)) for (const k of ['date','until']) t[k]=keyFor(addDays(parseKey(t[k]),7))
    return t
  }
  const single=word=>{ const t=chip(word); return t?.kind==='@'&&t.date===t.until&&t.date }
  function read() {
    let iso, html=''
    for (const word of task.value.trim().split(/\s+/)) {
      const t=chip(word)
      if (!iso&&t?.kind==='@') iso=t.date
      if (t&&single(word)===iso) continue
      html+=t?'<span data-kind="'+t.kind+'" data-date="'+t.date+'" data-until="'+t.until+'"></span> ':escapeHtml(word)+' '
    }
    return {iso:iso||day,html:html.trim()}
  }
  function show() {
    const {iso}=read()
    text.textContent=fmtDay(iso)
    date.value=iso
    days.forEach((b,i)=>b.classList.toggle('active',iso===keyFor(addDays(today(),i))))
    shown.hidden=!added
    shown.textContent=added?'Added to '+relDay(added)+' · Show':''
  }
  form.onkeydown=e=>{ if (e.key==='Escape') leave() }
  form.onsubmit=e=>{
    e.preventDefault()
    const {iso,html}=read()
    if (!html) return task.value||leave()
    const card=document.getElementById('day-'+iso), ed=card?.querySelector('.editor').editor
    const t=el(null,'template')
    t.innerHTML=ed?ed.getHTML():Store.getDay(iso)
    while (t.content.lastElementChild?.matches('p:empty')) t.content.lastElementChild.remove()
    let list=t.content.lastElementChild
    if (!list?.matches('ul[data-type=taskList]')) {
      list=el(t.content,'ul')
      list.dataset.type='taskList'
    }
    const item=el(list,'li')
    item.dataset.type='taskItem'
    item.dataset.checked=false
    el(item,'p').innerHTML=html
    if (ed) ed.commands.setContent(t.innerHTML,{emitUpdate:true})
    else Store.setDay(iso,t.innerHTML)
    Store.flushAll()
    if (card?.offsetParent) flash(card)
    task.value=''
    added=iso
    show()
    task.focus({preventScroll:true})
  }
  show()
  task.focus({preventScroll:true})
}
export function calendar(body) {
  level??=Number(pref('zoom')==='last'?pref('calendarZoom'):pref('zoom'))||0
  dispose(body)
  body.observer?.disconnect()
  body.replaceChildren()
  const tools=body.parentNode.querySelector('.tools'), sunday=pref('weekStart')==='sun'
  const hide=!weekends&&pref('weekend')==='false', width=hide?5:7
  tools.replaceChildren()
  const monthly=level===2, unit=monthly?'month':'week'
  body.dataset.zoom=['detail','week','month'][level]
  body.style.setProperty('--days',width)
  const controls=el(tools,'div','week'), zoom=el(tools,'div','calendarZoom')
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
      jump(level?getWeekStart(top):anchor)
    } else {
      view=null
      calendar(body)
    }
  }
  button(zoom,Minus,'Zoom out calendar',()=>change(1)).disabled=monthly
  el(zoom,'span','',['Detail','Week','Month'][level])
  button(zoom,Plus,'Zoom in calendar',()=>change(-1)).disabled=!level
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
    for (let i=0;i<width;i++) el(names,'span','weekday',DOW_SHORT[(i+(hide||!sunday))%7])
  }
  const days=el(grid,'div','days')
  const weeks=[], keep=monthly?26:5
  let horizontal=false, month=-1, gliding=0, goal=0, frame=0, seen='', chosen=keyFor(anchor)
  const fit=first=>days.style.setProperty('--weeks',Math.ceil(daysBetween(getWeekStart(first),new Date(first.getFullYear(),first.getMonth()+1,1))/7))
  function makeWeek(monday) {
    const nodes=[]
    for (let i=0;i<7;i++) {
      const date=addDays(monday,i), iso=keyFor(date)
      if (hide&&weekend(date)) continue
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
    week.nodes.forEach(row=>{
      const iso=row.id.slice(4)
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
  const dateOf=node=>parseKey(node.dataset.iso||node.id.slice(4))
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
    const first=hide?getMondayOfWeek(top):level?top:getWeekStart(top), last=addDays(first,width-1)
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
    const monday=getWeekStart(date)
    let week=weeks.find(w=>+w.monday===+monday)
    if (!week) {
      smooth=false
      rebuild(monday)
      week=weeks[0]
    }
    const node=monthly?week.nodes[0]:week.nodes.find(n=>dateOf(n)>=date)||week.nodes.at(-1)
    for (let i=0;i<24&&start(node)+size()>total();i++) addAfter()
    const target=start(node)
    if (smooth&&!document.documentElement.classList.contains('still')&&Math.abs(target-pos())>1) {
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
    const top=topDay(), monday=getWeekStart(top)
    const first=steps().find(node=>dateOf(node)>=monday)
    jump(anchor=n<0&&+dateOf(first)===+top?addDays(monday,-7):n<0?monday:addDays(monday,7),true)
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
    jump(level?getWeekStart(date):date,true)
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
  view??=monthly?getWeekStart(first):level?getWeekStart(anchor):anchor
  rebuild(getWeekStart(view))
  measure()
  jump(view)
  if (!size()) label.textContent=caption(monthly?first:view)
  body.observer.observe(days)
}
