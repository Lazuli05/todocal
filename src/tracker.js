import { Rows3 } from 'lucide'
import { el, button, field } from './ui'
import { view, rename, adder, reorder, flip, lift } from './projects'

export function parse(text) {
  const [,habit,times]=text.match(/^(.+?)\s+(\d+)\s*(?:x|times)?\s*(?:\/|an? |per )\s*w(?:ee)?k?$/i)||[]
  if (times>0) return {label:habit,goal:Math.min(times,7),weekly:true}
  const [,label,goal,unit]=text.match(/^(.+?)\s+(\d+(?:\.\d+)?)([a-z%]*)$/i)||[]
  if (!(goal>0)) return {label:text,goal:1}
  const count=/^\d+x?$/i.test(goal+unit)&&goal<=20
  return {label,goal:+goal,unit:/^x$/i.test(unit)?'':unit,count,typed:!count}
}
const read=(h,iso)=>+h.log?.[iso.slice(0,7)]?.split(',')[iso.slice(8)-1]||0
function write(h,iso,value) {
  const month=iso.slice(0,7), days=h.log?.[month]?.split(',')||[]
  while (days.length<+iso.slice(8)) days.push('')
  days[iso.slice(8)-1]=value||''
  h.log={...h.log,[month]:days.join(',').replace(/,+$/,'')}
}
const short=v=>v>=1000?+(v/1000).toFixed(1)+'k':v||''
export function tracker(body,tools,pageId) {
  const {state,items,change,update,add,remove,restore}=view(body,pageId,'Tracker')
  const day=i=>keyFor(addDays(today(),-i))
  const week=(h,monday)=>[...Array(7).keys()].filter(i=>read(h,keyFor(addDays(monday,i)))).length
  let span=0
  const zoom=button(tools,Rows3,'Overview',()=>{
    state.year=!state.year
    body.scrollLeft=0
    size()
    fill()
  })
  const head=el(body,'div','habit days'), corner=button(el(head,'div','name'),'','Back to today',()=>body.scrollTo({left:0,behavior:'smooth'}))
  const rows=el(body,'div','rows'), foot=el(body,'div','foot'), box=el(foot,'div')
  adder(box,'add','Add a habit',name=>add({name}))
  const hint=el(foot,'small','','Try Read, Run 3x/week, Water 8 or Sleep 7.5h')
  const size=()=>{
    body.classList.toggle('year',!!state.year)
    zoom.classList.toggle('active',!!state.year)
    zoom.setAttribute('aria-pressed',!!state.year)
  }
  function streak(h,{goal,weekly}) {
    let n=0, d=weekly?getMondayOfWeek(today()):today()
    const met=()=>weekly?week(h,d)>=goal:read(h,keyFor(d))>=goal
    if (!met()) d=addDays(d,weekly?-7:-1)
    for (;met();n++) d=addDays(d,weekly?-7:-1)
    return n>1?n+(weekly?'w':'d'):''
  }
  function paint(row) {
    const h=row.habit, k=parse(h.name), weeks={}, now=read(h,day(0))
    row.label.textContent=k.label
    row.label.title=h.name
    row.meta.textContent=[k.weekly?week(h,getMondayOfWeek(today()))+'/'+k.goal:k.goal>1&&short(now||'0')+'/'+short(k.goal)+k.unit,streak(h,k)].filter(Boolean).join(' · ')
    for (const c of row.querySelectorAll('.cell[data-day]')) {
      const iso=c.dataset.day, v=read(h,iso), monday=getMondayOfWeek(parseKey(iso))
      const rest=!v&&k.weekly&&(weeks[monday]??=week(h,monday)>=k.goal)
      c.style.setProperty('--fill',v?Math.max(.2,Math.min(1,v/(k.weekly?1:k.goal))):rest?.14:0)
      c.textContent=k.count||k.typed?short(v):''
      c.setAttribute('aria-label',k.label+', '+fmtDay(iso)+': '+(k.count||k.typed?(v||0)+' of '+k.goal+k.unit:v?'done':'not done'))
      if (!k.count&&!k.typed) c.setAttribute('aria-pressed',!!v)
      else c.removeAttribute('aria-pressed')
    }
    const all=[...rows.children].map(r=>r.habit), met=all.filter(h=>{
      const k=parse(h.name)
      return k.weekly?read(h,day(0))||week(h,getMondayOfWeek(today()))>=k.goal:read(h,day(0))>=k.goal
    }).length
    corner.today=all.length?met+'/'+all.length+' today':''
    where()
  }
  function where() {
    const width=head.children[1]?.offsetWidth, at=width?Math.round(-body.scrollLeft/width):0
    corner.textContent=at?MONTH_SHORT[addDays(today(),-at).getMonth()]+' '+addDays(today(),-at).getFullYear()+' ›':corner.today||''
    corner.disabled=!at
  }
  function set(row,iso,value) {
    update(row.habit.id,h=>write(h,iso,value))
    write(row.habit,iso,value)
    paint(row)
  }
  function type(cell,start='') {
    const row=cell.closest('.habit'), iso=cell.dataset.day, input=field(null,'text',start||read(row.habit,iso)||'',()=>{})
    let cancelled
    input.inputMode='decimal'
    input.className='cell'
    input.dataset.key=cell.dataset.key
    input.setAttribute('aria-label',cell.getAttribute('aria-label'))
    const close=focus=>{
      if (!input.isConnected) return
      input.replaceWith(cell)
      paint(row)
      if (focus) cell.focus()
    }
    input.onclick=()=>input.select()
    input.onkeydown=e=>{
      e.stopPropagation()
      if (e.key==='Escape') cancelled=true
      if (e.key!=='Escape'&&e.key!=='Enter') return
      e.preventDefault()
      input.blur()
      close(true)
    }
    input.onblur=()=>{
      const v=parseFloat(input.value.replace(',','.')||0)
      if (!cancelled&&v>=0&&v<1e7) set(row,iso,+v.toFixed(2))
      setTimeout(close)
    }
    cell.replaceWith(input)
    input.focus()
    if (!start) input.select()
  }
  function press(cell,exact) {
    const row=cell.closest('.habit'), k=parse(row.habit.name), v=read(row.habit,cell.dataset.day)
    if (k.typed||exact&&k.count) type(cell)
    else set(row,cell.dataset.day,k.count?v+1:v?0:1)
  }
  function grow(row) {
    for (let i=row.children.length-1;i<span;i++) {
      const iso=day(i), date=parseKey(iso), first=date.getDate()===1, cls='cell'+(i?'':' now')
      if (row===head) {
        const c=el(row,'div',cls+(first?' first':''),first?MONTH_SHORT[date.getMonth()]:DOW_SHORT[date.getDay()][0])
        c.title=fmtDay(iso)
        el(c,'strong','',date.getDate())
        continue
      }
      const c=el(row,'button',cls)
      c.type='button'
      c.tabIndex=i?-1:0
      c.title=fmtDay(iso)
      c.dataset.day=iso
      c.dataset.key='cell '+row.habit.id+' '+iso
    }
    if (row!==head) paint(row)
  }
  function fill() {
    const width=head.children[1]?.offsetWidth||(body.clientWidth&&30), need=width?Math.ceil((body.clientWidth*2-body.scrollLeft)/width):0
    if (need>span) {
      span=need+14
      for (const row of [head,...rows.children]) grow(row)
    }
    where()
  }
  function draw(from) {
    const {scrollLeft,scrollTop}=body
    flip(rows,()=>{
      rows.replaceChildren()
      head.querySelectorAll('.cell').forEach(c=>c.remove())
      const all=items()
      hint.hidden=!!all.length
      for (const h of all) {
        const row=el(rows,'div','habit'), box=el(row,'div','name')
        row.dataset.id=h.id
        row.habit=h
        row.label=button(box,'','',()=>rename(row.label,h.name,v=>{
          update(h.id,it=>it.name=v)
          h.name=v
          paint(row)
        },()=>remove(h.id)))
        row.label.dataset.key='name '+h.id
        row.meta=el(box,'small')
        box.onpointerdown=e=>lift(e,'.tracker','.habit','.rows')
        box.onkeydown=e=>{
          const to=row[e.key==='ArrowUp'?'previousElementSibling':'nextElementSibling']
          if (!e.shiftKey||!to||!['ArrowUp','ArrowDown'].includes(e.key)) return
          e.preventDefault()
          change(list=>reorder(list,h.id,(e.key==='ArrowUp'?to:to.nextElementSibling)?.dataset.id))
          draw()
        }
      }
      for (const row of [head,...rows.children]) grow(row)
      body.scrollTo(scrollLeft,scrollTop)
      where()
    },from)
    restore()
  }
  body.draw=draw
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
      else if (move[0]>0) box.firstChild.focus()
    } else if (/^\d$/.test(e.key)&&(k.count||k.typed)) type(c,e.key)
    else if (e.key==='Backspace'||e.key==='Delete') set(row,c.dataset.day,0)
    else return
    e.preventDefault()
  }
  body.addEventListener('scroll',fill)
  const {left,top}=state
  size()
  draw()
  new ResizeObserver(()=>{
    fill()
    if (body.restored||!body.clientWidth) return
    body.restored=true
    body.scrollTo(left||0,top||0)
  }).observe(body)
}
