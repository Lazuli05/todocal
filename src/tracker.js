import { ChevronLeft, ChevronRight } from 'lucide'
import { $, el, button, field, rename, sortable } from './ui'

export const done=({log},iso)=>log?.[iso.slice(0,7)]?.split(',')[iso.slice(8)-1]>0
function toggle(habit,iso) {
  const month=iso.slice(0,7), days=habit.log?.[month]?.split(',')||[]
  days[iso.slice(8)-1]=done(habit,iso)?'':1
  habit.log={...habit.log,[month]:days.join(',').replace(/,+$/,'')}
}
function streak(habit) {
  let n=0
  for (let day=addDays(today(),done(habit,keyFor(today()))-1);done(habit,keyFor(day));day=addDays(day,-1)) n++
  return n>1?n+' days':''
}
export function tracker(body,tools,pageId) {
  let back=0, weeks
  const items=()=>structuredClone(Store.getItems(pageId,'Tracker')), save=list=>Store.setItems(pageId,list,'Tracker')
  const fit=()=>clamp(Math.floor((body.clientWidth/parseFloat(getComputedStyle(document.documentElement).fontSize)-10)/17),1,4)
  const turn=by=>{ back=Math.max(0,back+by*weeks); draw() }
  button(tools,ChevronLeft,'Earlier',()=>turn(1))
  const label=el(tools,'strong'), later=button(tools,ChevronRight,'Later',()=>turn(-1)), now=button(tools,'Today','Back to today',()=>turn(-Infinity),'today')
  const head=el(body,'div','habit days'), rows=el(body,'div'), input=field(body,'text','',undefined,'Add a habit')
  Object.assign(input,{placeholder:'Add a habit',maxLength:200,enterKeyHint:'done',onkeydown:e=>{
    const name=input.value.trim()
    if (e.key!=='Enter'||!name||e.isComposing) return
    save([...items(),{id:uid(),view:'Tracker',name}])
    input.value=''
    draw()
  }})
  function change(id,fn) {
    const list=items(), habit=list.find(h=>h.id===id)
    if (habit) fn(habit)
    save(list)
    return habit
  }
  function remove(id) {
    const list=items(), i=list.findIndex(h=>h.id===id)
    if (i<0) return
    const [gone]=list.splice(i,1)
    save(list)
    draw()
    toast('Deleted “'+gone.name.slice(0,40)+'”',false,8000,'Undo',()=>{
      save(items().toSpliced(i,0,gone))
      $('.tracker')?.sync()
    })
  }
  function row(habit,days) {
    const {id}=habit, node=el(null,'div','habit sort'), name=button(node,'','Rename '+habit.name,()=>rename(name,habit.name,v=>change(id,h=>h.name=v),()=>remove(id),draw),'name')
    el(name,'span','',habit.name)
    const run=el(name,'small','',streak(habit))
    node.dataset.id=id
    for (const iso of days) {
      const cell=button(node,'',habit.name+', '+fmtDay(iso),()=>{
        const next=change(id,h=>toggle(h,iso))
        if (!next) return
        cell.setAttribute('aria-pressed',done(next,iso))
        run.textContent=streak(next)
      },'cell')
      cell.disabled=iso>keyFor(today())
      cell.setAttribute('aria-pressed',done(habit,iso))
    }
    return node
  }
  function draw() {
    weeks=fit()
    const first=addDays(getWeekStart(today()),7*(1-weeks-back)), dates=Array.from({length:weeks*7},(_,i)=>addDays(first,i)), list=items()
    label.textContent=[...new Set([first,dates.at(-1)].map(d=>MONTH_SHORT[d.getMonth()]))].join(' – ')+' '+dates.at(-1).getFullYear()
    later.disabled=now.hidden=!back
    head.hidden=!list.length
    head.replaceChildren(el(null,'span'),...dates.map(date=>{
      const cell=el(null,'span',+date===+today()?'cell now':'cell',DOW_SHORT[date.getDay()][0])
      el(cell,'strong','',date.getDate())
      return cell
    }))
    rows.replaceChildren(...list.map(habit=>row(habit,dates.map(keyFor))))
    for (const node of body.querySelectorAll('.habit')) node.style.setProperty('--days',dates.length)
  }
  sortable(rows,'y',(from,to)=>{
    const list=items()
    list.splice(to,0,...list.splice(from,1))
    save(list)
  })
  body.sync=()=>{ if (!rows.querySelector('.rename')) draw() }
  draw()
  new ResizeObserver(()=>{ if (fit()!==weeks) body.sync() }).observe(body)
}
