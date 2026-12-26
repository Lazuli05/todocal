import { X, ChevronLeft, ChevronRight } from 'lucide'
import { $, el, button, field, flash } from './ui'
import { page, openPage } from './app'
import { edit, dispose } from './editor'
import { references, overdue, pattern, token, receive, rewrite, append, taskOn, movable, reschedule } from './dates'
import { pref } from './settings'

let anchor=today(), view=null, level, weekends=false, held
const weekend=date=>date.getDay()%6===0
export function openDate(date) {
  anchor=parseKey(date)
  view=null
  weekends||=weekend(anchor)
  if (level===2) level=1
  if (!$('section:not([hidden])>.calendar')) openPage(page,'Calendar')
  calendar($('.calendar'))
  const row=document.getElementById('day-'+date)
  if (row) flash(row,'nearest')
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
  const chip=word=>{ const match=pattern.exec(' '+word+' '); return match&&token(match) }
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
    const card=document.getElementById('day-'+iso), item=el(null,'li')
    item.dataset.type='taskItem'
    item.dataset.checked=false
    el(item,'p').innerHTML=html
    rewrite({date:iso},root=>append(root,item))
    Store.flushAll()
    if (card?.offsetParent) flash(card,'nearest')
    task.value=''
    added=iso
    show()
    task.focus({preventScroll:true})
  }
  show()
  task.focus({preventScroll:true})
}
function grab(e,body) {
  const li=e.target.closest('.entries li,.previewLines span'), row=li?.closest('article,.day'), touch=e.pointerType==='touch'
  if (!li||e.button||!e.isPrimary||held) return
  const text=!li.line&&li.closest('.ProseMirror'), grip=e.target===li||e.target.closest('label')
  if (text&&(e.target.closest('.refs')||!li.dataset.checked||!grip&&(!touch||text.contains(document.activeElement)))) return
  const day=li.day||row.dataset.iso, l=li.line||taskOn(day,[...text.querySelectorAll('li[data-checked]')].filter(n=>!n.closest('.refs')).indexOf(li))
  if (!l||!movable(l,day)) return
  if (text&&!touch) e.preventDefault()
  const stop=new AbortController(), days=body.querySelector('.days')
  const listen=(type,fn,capture)=>addEventListener(type,fn,{signal:stop.signal,capture})
  const mute=ev=>{ ev.stopPropagation(); ev.preventDefault() }
  let {clientX:x,clientY:y}=e, ghost, aim
  function lift() {
    held=true
    ghost=el(document.body,'div','ghost carried',l.text)
    getSelection().removeAllRanges()
    if (touch) navigator.vibrate?.(10)
    step()
  }
  function target() {
    const over=document.elementFromPoint(x,y)?.closest('.calendar :is(article,.day)')
    if (over===aim) return
    aim?.classList.remove('aim')
    over?.classList.add('aim')
    aim=over
  }
  function step() {
    if (!ghost) return
    if (!body.isConnected) return end()
    const r=days.getBoundingClientRect(), push=(at,was,from,to)=>Math.round((at<was-9?Math.min(0,at-from-40):at>was+9?Math.max(0,at-to+40):0)/4)
    if (x>r.left&&x<r.right) days.scrollTop+=push(y,e.clientY,r.top,r.bottom)
    if (y>r.top&&y<r.bottom) days.scrollLeft+=push(x,e.clientX,r.left,r.right)
    target()
    ghost.style.transform='translate('+Math.min(x+10,innerWidth-ghost.offsetWidth-6)+'px,'+(touch?y-52:y+10)+'px)'
    requestAnimationFrame(step)
  }
  function end(done) {
    clearTimeout(timer)
    stop.abort()
    if (!ghost) return
    target()
    ghost.remove()
    ghost=held=null
    aim?.classList.remove('aim')
    addEventListener('click',mute,true)
    setTimeout(()=>removeEventListener('click',mute,true))
    if (done&&aim) reschedule([[l,day]],aim.dataset.iso)
  }
  const timer=touch&&setTimeout(lift,350)
  listen('pointermove',ev=>{
    if (ev.pointerId!==e.pointerId) return
    x=ev.clientX
    y=ev.clientY
    if (!ghost&&Math.hypot(x-e.clientX,y-e.clientY)>(touch?9:5)) touch?end():lift()
  })
  listen('pointerup',ev=>{ if (ev.pointerId===e.pointerId) end(true) })
  listen('pointercancel',ev=>{ if (ev.pointerId===e.pointerId) end() })
  listen('keydown',ev=>{ if (ghost&&ev.key==='Escape') { mute(ev); end() } },true)
  for (const type of ['contextmenu','selectstart']) listen(type,ev=>{ if (touch||ghost) ev.preventDefault() },true)
}
export function calendar(body) {
  level??=Number(pref('zoom')==='last'?pref('calendarZoom'):pref('zoom'))||0
  dispose(body)
  body.observer?.disconnect()
  body.replaceChildren()
  const tools=body.parentNode.querySelector('.tools'), focused=tools.contains(document.activeElement), sunday=pref('weekStart')==='sun'
  const hide=!weekends&&pref('weekend')==='false', width=hide?5:7
  tools.replaceChildren()
  const monthly=level===2, unit=monthly?'month':'week'
  body.dataset.zoom=['detail','week','month'][level]
  body.style.setProperty('--days',width)
  const controls=el(tools,'div','week'), zoom=el(tools,'div','toggles calendarZoom')
  const zoomTo=n=>{
    level=clamp(n,0,2)
    view=null
    Store.setPref('calendarZoom',level)
    calendar(body)
  }
  ;['Detail','Week','Month'].forEach((name,i)=>button(zoom,name,name+' view',()=>zoomTo(i)).setAttribute('aria-pressed',i===level))
  if (focused) zoom.children[level].focus()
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
  const days=el(grid,'div','days'), panel=monthly&&el(grid,'div','dayPanel')
  const weeks=[], keep=()=>monthly?26:level?5:Math.max(5,Math.ceil(size()*3/(width*64))+2)
  const long=date=>[MONTH_SHORT[date.getMonth()],date.toLocaleDateString('en',{month:'long'}).slice(3),' '+date.getFullYear()]
  const say=parts=>{ if (seen!==(seen=parts.join(''))) label.replaceChildren(parts[0],el(null,'i','',parts[1]),parts[2]) }
  let horizontal=false, month=-1, shown=anchor, gliding=0, goal=0, frame=0, seen='', chosen=keyFor(anchor)
  const fit=first=>days.style.setProperty('--weeks',Math.ceil(daysBetween(getWeekStart(first),new Date(first.getFullYear(),first.getMonth()+1,1))/7))
  const open=date=>{ anchor=date; zoomTo(monthly?0:level-1) }
  function dayRow(date) {
    const iso=keyFor(date), row=el(null,'article',iso===keyFor(today())?'now':''), first=date.getDate()===1
    row.id='day-'+iso
    row.dataset.iso=iso
    row.classList.toggle('newMonth',first)
    row.addEventListener('focusin',()=>anchor=date)
    const stamp=button(row,DOW_SHORT[date.getDay()],'Open '+fmtDay(iso),()=>open(date),'stamp')
    stamp.disabled=!level
    el(stamp,'strong','',date.getDate())
    if (first) el(stamp,'em','',MONTH_SHORT[date.getMonth()])
    return row
  }
  function fillDay(row) {
    const {iso}=row.dataset, area=el(row,'div','entries')
    overdue(el(area,'details','refs overdue'),iso,()=>keyFor(addDays(today(),hide?[sunday?1:-2,0,0,0,0,0,-1][today().getDay()]:0)))
    references(el(area,'div','refs'),iso,iso,'cal:'+iso)
    const editor=edit(area,Store.getDay(iso),html=>Store.setDay(iso,html))
    area.onclick=e=>{ if (e.target===area) editor.commands.focus('end') }
  }
  function pick(date) {
    if (date) {
      anchor=date
      chosen=keyFor(date)
      for (const cell of cells()) cell.classList.toggle('chosen',cell.dataset.iso===chosen)
    }
    dispose(panel)
    panel.replaceChildren()
    if (!panel.offsetParent) return
    const row=dayRow(parseKey(chosen))
    panel.append(row)
    fillDay(row)
  }
  function makeWeek(monday) {
    const nodes=[], box=el(null,'div','span')
    for (let i=0;i<7;i++) {
      const date=addDays(monday,i), iso=keyFor(date)
      if (hide&&weekend(date)) continue
      if (monthly) {
        const cell=button(null,'',fmtDay(iso),()=>panel.offsetParent?iso===chosen?open(date):pick(date):openDate(iso),'day')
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
      nodes.push(dayRow(date))
    }
    box.append(...nodes)
    return {monday,nodes,box}
  }
  const fillWeek=week=>{ if (!monthly) week.nodes.forEach(fillDay) }
  const pos=()=>horizontal?days.scrollLeft:days.scrollTop
  const setPos=v=>horizontal?days.scrollLeft=v:days.scrollTop=v
  const size=()=>horizontal?days.clientWidth:days.clientHeight
  const edge=(n,side)=>n.getBoundingClientRect()[side]-days.getBoundingClientRect()[horizontal?'left':'top']+pos()
  const start=n=>edge(n,horizontal?'left':'top')
  const end=n=>edge(n,horizontal?'right':'bottom')
  const cells=()=>days.querySelectorAll('.day'), steps=()=>monthly?weeks.map(w=>w.nodes[0]):weeks.flatMap(w=>w.nodes)
  const total=()=>weeks.length?end(weeks.at(-1).nodes.at(-1)):0
  const dateOf=node=>parseKey(node.dataset.iso)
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
  function addAfter(monday=addDays(weeks.at(-1).monday,7)) {
    const week=makeWeek(monday)
    days.append(week.box)
    weeks.push(week)
    fillWeek(week)
  }
  function addBefore() {
    steady(()=>{
      const week=makeWeek(addDays(weeks[0].monday,-7))
      days.prepend(week.box)
      weeks.unshift(week)
      fillWeek(week)
    })
  }
  function drop({box}) {
    dispose(box)
    box.remove()
  }
  function fill() {
    if (gliding||!size()) return
    for (let i=0;i<12&&pos()<size();i++) addBefore()
    for (let i=0;i<24&&pos()+size()*2>total();i++) addAfter()
    while (weeks.length>keep()) {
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
        for (const cell of cells()) cell.classList.toggle('outside',Number(cell.dataset.month)!==month)
        say(long(thursday))
      }
      if (gliding) return
      view=dateOf(firstVisible())
      shown=new Date(thursday.getFullYear(),month,1)
      if (!panel.offsetParent&&(anchor<view||anchor>addDays(lastDay(),6))) anchor=shown
    } else {
      if (!gliding) {
        view=top
        if (anchor<top||anchor>lastDay()) anchor=top
      }
      say(caption())
    }
    picker.value=keyFor(anchor)
  }
  function caption() {
    const p=pos(), dates=steps().filter(n=>Math.min(end(n),p+size())-Math.max(start(n),p)>=Math.min(24,end(n)-start(n)-2)).map(dateOf)
    const [first,last]=[dates[0]||anchor,dates.at(-1)||anchor], year=today().getFullYear(), name=d=>MONTH_SHORT[d.getMonth()]+' '+d.getDate()
    const tail=+first===+last?'':' – '+(first.getMonth()===last.getMonth()?last.getDate():name(last))
    return [first,last].some(d=>d.getFullYear()===year)?[name(first)+tail,'','']:[name(first),tail,', '+last.getFullYear()]
  }
  function rebuild(monday) {
    weeks.splice(0).forEach(drop)
    addAfter(monday)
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
    if (monthly) return openMonth(anchor=new Date(shown.getFullYear(),shown.getMonth()+n,1))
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
    shown=first
    jump(first,true)
  }
  function go(date) {
    anchor=date
    if (monthly) {
      month=-1
      pick(date)
      return openMonth(new Date(date.getFullYear(),date.getMonth(),1))
    }
    jump(level?getWeekStart(date):date,true)
  }
  days.onkeydown=e=>{
    if (e.key!=='Tab'||e.defaultPrevented||!e.target.matches('.ProseMirror')) return
    const rows=steps(), {editor}=rows[rows.indexOf(e.target.closest('article'))+(e.shiftKey?-1:1)]?.querySelector('.editor')||{}
    if (!editor) return
    e.preventDefault()
    editor.view.focus()
    editor.commands.focus('end')
  }
  body.onkeydown=e=>{
    const li=e.target.closest('.refs :is(li,span)'), sign={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key]
    if (!sign||!e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!li?.line||li.closest('.ProseMirror')||!movable(li.line,li.day)) return
    e.preventDefault()
    let date=parseKey(li.closest('[data-iso]').dataset.iso)
    do date=addDays(date,monthly&&/Up|Down/.test(e.key)?sign*7:sign); while (hide&&weekend(date))
    const {line:{k,id,text,nth},day}=li, inside=panel&&panel.contains(li), iso=keyFor(date)
    reschedule([[li.line,day]],iso)
    if (inside) pick(date)
    const row=days.querySelector('[data-iso="'+iso+'"]')
    const task=[...(inside?panel:row)?.querySelectorAll('.refs :is(li,span)')||[]].find(n=>n.line?.k===k&&n.line.id===id&&n.line.text===text&&n.line.nth===nth)
    if (inside) row?.scrollIntoView({block:'nearest'})
    ;(task?.querySelector('input,button')||task||row)?.focus()
  }
  days.onscroll=()=>{
    if (reshape()) return
    if (gliding) return sync()
    cancelAnimationFrame(frame)
    frame=requestAnimationFrame(()=>{ if (!reshape()) { fill(); sync() } })
  }
  days.addEventListener('scrollend',()=>{ if (gliding&&Math.abs(pos()-goal)<2) settle() })
  body.onpointerdown=e=>grab(e,body)
  let pinch, swipe
  const spread=([a,b])=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY)
  body.ontouchstart=e=>{
    const [t]=e.touches
    pinch=e.touches.length===2&&spread(e.touches)
    swipe=monthly&&e.touches.length===1&&!e.target.closest('.ProseMirror:focus')&&{x:t.clientX,y:t.clientY}
  }
  body.ontouchmove=e=>{
    if ((held||pinch)&&e.cancelable) e.preventDefault()
    if (held||!pinch||e.touches.length<2) return
    const by=spread(e.touches)/pinch
    if (by<1.4&&by>.7) return
    pinch=0
    zoomTo(level+(by>1?-1:1))
  }
  body.ontouchend=e=>{
    const [t]=e.changedTouches
    if (swipe&&!held&&panel.offsetParent&&Math.abs(t.clientX-swipe.x)>60&&Math.abs(t.clientX-swipe.x)>2*Math.abs(t.clientY-swipe.y)) open(parseKey(chosen))
    swipe=null
  }
  body.onwheel=e=>{
    if (!e.ctrlKey) return
    e.preventDefault()
    const now=e.timeStamp, next=clamp(level+Math.sign(e.deltaY),0,2)
    if (now-(body.spun||0)>400&&next!==level) zoomTo(next)
    body.spun=now
  }
  body.sync=()=>body.querySelectorAll('article').forEach(row=>receive(row.querySelector('.entries>.editor').editor,Store.getDay(row.dataset.iso)))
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
    if (panel&&!panel.firstChild===!!panel.offsetParent) pick()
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
  if (!size()) say(monthly?long(first):caption())
  if (panel) pick()
  body.observer.observe(days)
}
