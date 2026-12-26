import { Rows3, Minus } from 'lucide'
import { $, el, button, field, lift } from './ui'
import { view, rename, adder, starter, swatches, reorder } from './list'

export function parse(text) {
  const [,habit,times]=text.match(/^(.+?)\s+(\d+)\s*(?:x|times)?\s*(?:\/|an? |per )\s*w(?:ee)?k?$/i)||[]
  if (times>0) return {label:habit,goal:Math.min(times,7),weekly:true}
  const [,label,goal,unit]=text.match(/^(.+?)\s+(\d+(?:\.\d+)?)([a-z%]*)$/i)||[]
  if (!(goal>0)) return {label:text,goal:1}
  const count=/^\d+x?$/i.test(goal+unit)&&goal<=20
  return {label,goal:+goal,unit:/^x$/i.test(unit)?'':unit,count,typed:!count}
}
const REST='-'
const raw=(h,iso)=>h.log?.[iso.slice(0,7)]?.split(',')[iso.slice(8)-1]||''
const read=(h,iso)=>+raw(h,iso)||0
function write(h,iso,value) {
  const month=iso.slice(0,7), days=h.log?.[month]?.split(',')||[]
  while (days.length<+iso.slice(8)) days.push('')
  days[iso.slice(8)-1]=value||''
  h.log={...h.log,[month]:days.join(',').replace(/,+$/,'')}
}
export function tick(pageId,title,on) {
  const habits=structuredClone(Store.getItems(pageId,'Tracker')), iso=keyFor(today())
  const h=habits.find(h=>parse(h.name).label.toLowerCase()===title.toLowerCase())
  const k=h&&parse(h.name)
  if (!h||k.typed||k.count||on&&read(h,iso)) return
  write(h,iso,on?1:0)
  Store.setItems(pageId,habits,'Tracker')
  $('.tracker')?.draw()
}
export function amount(text,unit='') {
  const value=text.trim().toLowerCase().replace(/,(?=\d{3}$)/,'').replace(',','.'), [,hours,minutes]=unit==='h'&&value.match(/^(\d+)[h:]([0-5]\d)$/)||[]
  const number=hours?+hours+minutes/60:value.replace(unit.toLowerCase(),'').trim()
  if (value===REST) return REST
  if (hours||/^(\d+\.?\d*|\.\d+)?$/.test(number)&&number<1e7) return +(+number).toFixed(2)
}
const short=v=>v>=1000?+(v/1000).toFixed(1)+'k':v||''
export function tracker(body,tools,pageId) {
  const day=i=>keyFor(addDays(today(),-i))
  const week=(h,first,of=read)=>[...Array(7).keys()].filter(i=>of(h,keyFor(addDays(first,i)))).length
  const resting=(h,iso)=>raw(h,iso)===REST
  let span=0, stale
  const head=el(body,'div','habit days'), top=el(head,'div','name'), corner=button(top,'','Back to today',()=>body.scrollTo({left:0,behavior:'smooth'}))
  const zoom=button(top,Rows3,'Overview',()=>{
    state.year=!state.year
    body.scrollLeft=0
    size()
    fill()
  })
  const rows=el(body,'div','rows'), foot=el(body,'div','foot')
  const {state,change,update,add,remove,draw,items}=view(body,pageId,'Tracker',build)
  const input=adder(foot,'add','Add a habit',name=>add({name})), hint=el(foot,'small','',(matchMedia('(pointer:coarse)').matches?'Hold':'Right-click')+' a day to rest and keep the streak')
  const size=()=>{
    body.classList.toggle('year',!!state.year)
    zoom.setAttribute('aria-pressed',!!state.year)
    for (const c of rows.querySelectorAll('.cell')) c.inert=!!state.year
  }
  function streak(h,{goal,weekly}) {
    const step=weekly?-7:-1, met=()=>weekly?week(h,d)>=goal:read(h,keyFor(d))>=goal
    const kept=()=>weekly?week(h,d,raw)>=goal:resting(h,keyFor(d))
    let n=0, d=weekly?getWeekStart(today()):today()
    if (!met()) d=addDays(d,step)
    for (;met()||kept();d=addDays(d,step)) if (met()) n++
    return n>1?n+(weekly?'w':'d'):''
  }
  function paint(row) {
    const h=row.habit, k=parse(h.name), weeks={}, now=read(h,day(0))
    row.style.setProperty('--tint',h.color||'')
    row.label.textContent=k.label
    row.label.title=h.name
    row.meta.textContent=[k.weekly?week(h,getWeekStart(today()))+'/'+k.goal:k.goal>1&&short(now||'0')+'/'+short(k.goal)+k.unit,streak(h,k)].filter(Boolean).join(' · ')
    for (const c of row.querySelectorAll('.cell[data-day]')) {
      const iso=c.dataset.day, date=parseKey(iso), v=read(h,iso), first=getWeekStart(date), number=k.count||k.typed, rest=resting(h,iso)
      const total=k.weekly&&(weeks[first]??=week(h,first)), ended=total&&daysBetween(first,date)===6
      c.style.setProperty('--fill',v?Math.max(.2,Math.min(1,v/(k.weekly?1:k.goal))):total>=k.goal?.14:0)
      c.textContent=rest?'–':number?short(v):ended?total+'/'+k.goal:''
      c.classList.toggle('rest',rest)
      c.setAttribute('aria-label',k.label+', '+fmtDay(iso)+': '+(rest?'rest':number?(v||0)+' of '+k.goal+k.unit:v?'done':'not done')+(ended?', '+total+' of '+k.goal+' that week':''))
      if (number) c.removeAttribute('aria-pressed')
      else c.setAttribute('aria-pressed',!!v)
    }
  }
  function total() {
    const due=items().map(h=>[h,parse(h.name)]).filter(([h,k])=>!resting(h,day(0))&&(!k.weekly||read(h,day(0))||week(h,getWeekStart(today()))<k.goal))
    corner.today=due.length?due.filter(([h,k])=>read(h,day(0))>=(k.weekly?1:k.goal)).length+'/'+due.length+' today':''
    where()
  }
  function where() {
    const width=head.children[1]?.offsetWidth, at=width?Math.round(-body.scrollLeft/width):0, date=addDays(today(),-at)
    corner.textContent=at?MONTH_SHORT[date.getMonth()]+' '+date.getFullYear()+' ›':corner.today||''
    corner.disabled=!at
  }
  function set(row,iso,value) {
    update(row.habit.id,h=>write(h,iso,value),'')
    write(row.habit,iso,value)
    paint(row)
    total()
  }
  function type(cell,start='') {
    const row=cell.closest('.habit'), iso=cell.dataset.day, input=field(null,'text',start||read(row.habit,iso)||'',()=>{})
    input.inputMode='decimal'
    input.className='cell'
    input.dataset.key=cell.dataset.key
    input.setAttribute('aria-label',cell.getAttribute('aria-label'))
    const close=(value,focus)=>{
      input.onblur=null
      input.replaceWith(cell)
      if (value==null) paint(row)
      else set(row,iso,value)
      if (focus) cell.focus()
      if (stale) setTimeout(draw)
      stale=false
    }
    const value=()=>amount(input.value,parse(row.habit.name).unit)
    input.onclick=()=>input.select()
    input.onblur=()=>close(value())
    input.onkeydown=e=>{
      e.stopPropagation()
      if (e.key!=='Escape'&&e.key!=='Enter') return
      e.preventDefault()
      if (e.key==='Escape') return close(null,true)
      input.ariaInvalid=value()==null
      if (value()!=null) close(value(),true)
    }
    row.meta.replaceChildren()
    button(row.meta,'Rest','Rest this day, which keeps the streak',()=>close(REST,true)).onmousedown=e=>e.preventDefault()
    cell.replaceWith(input)
    input.focus()
    if (!start) input.select()
  }
  function less(row,iso) {
    const v=read(row.habit,iso)
    if (v) row.meta.prepend(button(null,Minus,'One less on '+fmtDay(iso),()=>{ set(row,iso,v-1); less(row,iso) }))
  }
  function press(cell,exact) {
    const row=cell.closest('.habit'), iso=cell.dataset.day, k=parse(row.habit.name), v=read(row.habit,iso)
    if (k.typed||exact&&k.count) type(cell)
    else if (exact) set(row,iso,resting(row.habit,iso)?0:REST)
    else set(row,iso,k.count?v+1:v?0:1)
    if (k.count&&!exact) less(row,iso)
  }
  function grow(row) {
    for (let i=row.children.length-1;i<span;i++) {
      const iso=day(i), date=parseKey(iso), first=date.getDate()===1, c=el(row,row===head?'div':'button','cell'+(i?'':' now')+(+getWeekStart(date)===+date?' starts':''))
      c.title=fmtDay(iso)
      if (row===head) {
        c.classList.toggle('first',first)
        c.textContent=first?MONTH_SHORT[date.getMonth()]:DOW_SHORT[date.getDay()][0]
        el(c,'strong','',date.getDate())
        continue
      }
      c.type='button'
      c.tabIndex=i?-1:0
      c.inert=!!state.year
      c.dataset.day=iso
      c.dataset.key='cell '+row.habit.id+' '+iso
    }
    if (row!==head) paint(row)
  }
  function fill() {
    const width=head.children[1]?.offsetWidth||(body.clientWidth&&30), need=width?Math.ceil((body.clientWidth*2-body.scrollLeft)/width):0
    if (need>span) {
      span=need+14
      for (const row of body.querySelectorAll('.habit')) grow(row)
    }
    where()
  }
  function title(row,h) {
    const form=rename(row.label,h.name,v=>{
      update(h.id,it=>it.name=v)
      h.name=v
      paint(row)
      total()
    },()=>remove(h.id))
    form.lastChild.before(swatches(null,h.color,color=>{
      update(h.id,it=>it.color=color)
      h.color=color
      paint(row)
    }))
  }
  function build() {
    rows.replaceChildren()
    head.querySelectorAll('.cell').forEach(c=>c.remove())
    const all=items()
    hint.hidden=!all.length
    if (!all.length) starter(rows,'Track your habits','Tick a day when you did it. End the name with a goal, like Run 3x/week, Water 8 or Sleep 7.5h.',['Read','Run 3x/week','Water 8'],name=>add({name}),'add')
    for (const h of all) {
      const row=el(rows,'div','habit'), box=el(row,'div','name')
      row.dataset.id=h.id
      row.habit=h
      row.label=button(box,'','',()=>title(row,h))
      row.label.dataset.key='name '+h.id
      row.meta=el(box,'small')
      box.onpointerdown=e=>lift(e,box,()=>$('.tracker'),'.habit','.rows')
      box.onkeydown=e=>{
        const up=e.key==='ArrowUp', to=row[up?'previousElementSibling':'nextElementSibling']
        if (!e.shiftKey||!to||!up&&e.key!=='ArrowDown') return
        e.preventDefault()
        change(list=>reorder(list,h.id,(up?to:to.nextElementSibling)?.dataset.id))
        draw()
      }
    }
    for (const row of body.querySelectorAll('.habit')) grow(row)
    total()
  }
  body.sync=()=>{
    stale=!!rows.querySelector('input.cell')
    if (!stale) draw()
  }
  body.drop=(node,from)=>{
    change(list=>reorder(list,node.dataset.id,node.nextElementSibling?.dataset.id))
    draw(from)
  }
  let down=0
  rows.addEventListener('pointerdown',e=>down=e.pointerType==='touch'?e.timeStamp:Infinity)
  rows.onclick=e=>{ if (e.target.matches('button.cell')) press(e.target,e.detail&&e.timeStamp-down>450) }
  rows.oncontextmenu=e=>{
    if (!e.target.matches('button.cell')) return
    e.preventDefault()
    press(e.target,true)
  }
  rows.onkeydown=e=>{
    const c=e.target, row=c.closest('.habit')
    if (!c.matches('button.cell')||e.ctrlKey||e.altKey||e.metaKey) return
    const at=[...row.children].indexOf(c), move={ArrowLeft:[0,1],ArrowRight:[0,-1],ArrowUp:[-1,0],ArrowDown:[1,0]}[e.key], k=parse(row.habit.name)
    if (move) {
      const next=(move[0]<0?row.previousElementSibling:move[0]?row.nextElementSibling:row)?.children[at+move[1]]
      if (next?.matches('.cell')) {
        next.focus({preventScroll:true})
        next.scrollIntoView({block:'nearest',inline:'nearest'})
        fill()
      }
      else if (move[0]>0) input.focus()
    } else if (/^\d$/.test(e.key)&&(k.count||k.typed)) type(c,e.key)
    else if (e.key===REST) set(row,c.dataset.day,REST)
    else if (e.key==='Backspace'||e.key==='Delete') set(row,c.dataset.day,0)
    else return
    e.preventDefault()
  }
  body.addEventListener('scroll',fill)
  const {left,top:at}=state
  size()
  draw()
  new ResizeObserver(()=>{
    fill()
    if (body.restored||!body.clientWidth) return
    body.restored=true
    body.scrollTo(left||0,body.scrollTop||at||0)
  }).observe(body)
}
