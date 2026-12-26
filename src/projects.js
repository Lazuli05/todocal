import { Trash2, ChevronUp, LayoutList, Activity } from 'lucide'
import { $, el, button, field, lift, mobile } from './ui'
import { edit, dispose } from './editor'
import { receive } from './dates'
import { view, rename, adder, starter, swatches, reorder } from './list'
import { tick } from './tracker'

const parse=text=>{
  const [,label,room]=text.match(/^(.*\S)\s+(\d\d?)$/)||[]
  return room>0?{label,room:+room}:{label:text,room:1}
}
const evict=(ids,room,over)=>[...ids.filter(id=>id===over),...ids.filter(id=>id!==over).reverse()].slice(0,Math.max(0,ids.length+1-room))
const daysOf=c=>c.days||[c.before,c.worked].filter(Boolean)
const day=n=>keyFor(addDays(today(),n))
const work=(c,on)=>{
  const others=daysOf(c).filter(d=>d!==day(0))
  c.days=on?[...others,day(0)].slice(-60):others
}
const shelve=c=>{
  if (c.left?.day!==day(0)) c.left={day:day(0),slot:c.slot,focus:c.focus}
  delete c.focus
}
export function projects(body,tools,pageId) {
  const {state,items,change,update,add,remove,draw}=view(body,pageId,'Projects',build)
  let slots
  const grouped=()=>String(Store.getPref('projectsGrouped'))==='true'
  const slotOf=c=>slots.find(s=>s.id===c.slot), active=c=>c.focus&&!c.done&&slotOf(c)
  const shelfOf=c=>grouped()?'shelf '+(slotOf(c)?c.slot:''):'shelf'
  const zoneOf=c=>c.done?'done':active(c)?'focus '+c.slot:shelfOf(c)
  function put(id,zone,next,from,over) {
    const [kind,slot]=zone.split(' '), it=items().find(i=>i.id===id), s=slots.find(i=>i.id===slot)
    if (!it||kind==='focus'&&!s) return draw(from)
    const moved=zoneOf(it)!==zone&&'“'+it.title.slice(0,40)+'” moved to '+(kind==='focus'?parse(s.name).label:kind==='done'?'Done':'the shelf')
    change(list=>{
      const it=list.find(i=>i.id===id), full=list.filter(c=>c!==it&&c.slot===slot&&active(c)).map(c=>c.id)
      const out=kind==='focus'?evict(full,parse(s.name).room,over):[]
      list.filter(c=>c===it?moved&&active(c):out.includes(c.id)).forEach(shelve)
      if (kind==='focus') it.focus??=it.left?.day===day(0)&&it.left.slot===slot?it.left.focus:day(0)
      else delete it.focus
      if (kind==='done') it.done??=day(0)
      else delete it.done
      if (slot!=null) it.slot=slot
      reorder(list,id,next)
    },moved||'')
    draw(from,id)
  }
  body.sync=()=>{
    const ed=body.querySelector('.details .editor')?.editor
    if (ed) receive(ed,items().find(i=>i.id===state.open)?.html)
    draw()
  }
  body.drop=(node,from,over)=>{
    const {id}=node.dataset
    let next=node.nextElementSibling
    if (next?.matches('.details')) next=next.nextElementSibling
    if (node.matches('.card')) return put(id,node.closest('.zone').dataset.zone,next?.dataset.id,from,over)
    change(list=>reorder(list,id,next?.dataset.id),'')
    draw(from)
  }
  body.hover=(node,over)=>{
    const slot=node.matches('.card')&&node.closest('.slot'), ids=slot?[...slot.querySelectorAll('.card')].filter(n=>n!==node).map(n=>n.dataset.id):[]
    const out=slot?evict(ids,+slot.dataset.room,over):[]
    for (const n of body.querySelectorAll('.card')) n.classList.toggle('out',out.includes(n.dataset.id))
  }
  function show(id) {
    state.key=id?mobile.matches?null:'body '+id:'card '+state.open
    state.at='end'
    state.open=id
    document.activeElement.blur()
    draw(null,id)
  }
  function card(list,c) {
    const open=state.open===c.id, zone=zoneOf(c), focused=zone.startsWith('focus')
    const node=el(list,'div','card'+(open?' open':'')), save=fn=>{ update(c.id,fn); fn(c); paint() }
    node.dataset.id=c.id
    const title=button(node,c.title,'Shift+arrows reorder, 1–9 focus in a slot, 0 back to the shelf',()=>show(open?null:c.id),'name')
    title.dataset.key='card '+c.id
    title.setAttribute('aria-expanded',open)
    const meta=el(node,'div','meta'), info=el(meta,'small'), recent=focused||open?el(node,'div','recent'):null
    for (let i=recent?13:-1;i>=0;i--) el(recent,'i').dataset.day=day(-i)
    const worked=recent&&button(meta,Activity,'Worked on it today',()=>{
      const on=!daysOf(c).includes(day(0))
      save(it=>work(it,on))
      tick(pageId,c.title,on)
    })
    worked?.append('Today')
    const bar=el(node,'i','progress')
    function paint() {
      const total=c.html?.match(/data-checked="/g)?.length, ticked=c.html?.match(/data-checked="true"/g)?.length||0, days=daysOf(c), last=days.at(-1)
      node.style.setProperty('--tint',c.color||'var(--border)')
      node.style.setProperty('--part',ticked/total||0)
      title.textContent=c.title
      title.setAttribute('aria-label',c.title)
      bar.hidden=!total
      worked?.setAttribute('aria-pressed',days.includes(day(0)))
      for (const d of recent?.querySelectorAll('i')||[]) d.classList.toggle('on',days.includes(d.dataset.day))
      recent?.classList.toggle('quiet',!recent.querySelector('.on'))
      info.textContent=[
        c.done&&'finished '+relDay(c.done),
        zone==='shelf'&&slotOf(c)&&parse(slotOf(c).name).label,
        focused&&'day '+(daysBetween(parseKey(c.focus),today())+1),
        !c.done&&!focused&&last&&'worked '+relDay(last),
        total&&ticked+'/'+total
      ].filter(Boolean).join(' · ')
      meta.hidden=!recent&&!info.textContent
    }
    paint()
    if (open) details(list.closest('.slot')||node,c,zone,save)
    node.onclick=e=>{ if (!e.target.closest('button')) show(open?null:c.id) }
    node.onpointerdown=e=>lift(e,node,()=>$('.projects'),'.card','.zone')
    node.onkeydown=e=>{
      const step={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key], slot=slots[e.key-1]
      if (e.ctrlKey||e.altKey||e.metaKey||!step&&!/^\d$/.test(e.key)) return
      e.preventDefault()
      if (e.key==='0') return put(c.id,shelfOf(c))
      if (!step) return slot&&put(c.id,'focus '+slot.id)
      const all=[...(e.shiftKey?list:body).querySelectorAll('.card')], at=all.indexOf(node)+step
      if (!e.shiftKey) all[at]?.querySelector('[data-key]').focus()
      else if (all[at]) put(c.id,zone,all[step>0?at+1:at]?.dataset.id)
    }
  }
  function details(after,c,zone,save) {
    const node=el(null,'div','details'), head=el(node,'div','heading')
    after.after(node)
    node.dataset.id=c.id
    node.style.setProperty('--tint',c.color||'var(--border)')
    const title=field(head,'text',c.title,v=>v.trim()&&save(it=>it.title=v.trim()),'Card title')
    title.dataset.key='title '+c.id
    title.maxLength=200
    title.onkeydown=e=>{ if (e.key==='Enter') editor.commands.focus('end') }
    button(head,ChevronUp,'Close card',()=>show())
    const text=el(node,'div','body'), bare=html=>html.replace(/(<p><\/p>)+$/,'')
    text.dataset.key='body '+c.id
    const editor=edit(text,c.html||'',html=>{
      if (bare(html)===last) return
      last=bare(html)
      save(it=>it.html=html)
    })
    let last=bare(editor.getHTML())
    editor.on('selectionUpdate',()=>state.at=editor.state.selection.from)
    text.onclick=e=>{ if (e.target===text) editor.commands.focus('end') }
    node.onkeydown=e=>{
      if (e.key!=='Escape'||editor.isFocused&&['listItem','taskItem','table','picture'].some(n=>editor.isActive(n))) return
      e.stopPropagation()
      show()
    }
    const row=el(node,'div','moves')
    for (const [label,to] of [...slots.map(s=>[parse(s.name).label,'focus '+s.id]),['Shelf',shelfOf(c)],['Done','done']])
      button(row,label,'Move to '+label,()=>put(c.id,to)).setAttribute('aria-pressed',zone===to)
    swatches(row,c.color,color=>{
      save(it=>it.color=color)
      node.style.setProperty('--tint',color||'var(--border)')
    })
    button(row,Trash2,'Delete card',()=>remove(c.id),'danger')
  }
  function resize(s,old) {
    const {name}=s, extra=items().filter(c=>c.slot===s.id&&active(c)).slice(parse(name).room).map(c=>c.id)
    if (name===old) return
    update(s.id,it=>it.name=old)
    change(list=>{
      const it=list.find(i=>i.id===s.id)
      if (it) it.name=name
      list.filter(c=>extra.includes(c.id)).forEach(shelve)
    },extra.length?extra.length+(extra.length>1?' cards':' card')+' moved to the shelf':'')
    setTimeout(draw)
  }
  function slot(parent,s,fill) {
    const {label,room}=parse(s.name), old=s.name, box=el(parent,'div','slot zone'), head=el(box,'div','heading')
    box.dataset.id=s.id
    box.dataset.room=room
    const name=button(head,label,'Rename, or drag to reorder',()=>rename(name,s.name,v=>update(s.id,it=>it.name=s.name=v),()=>remove(s.id),()=>resize(s,old)),'name')
    name.dataset.key='slot '+s.id
    name.setAttribute('aria-label','Rename '+label)
    head.onpointerdown=e=>lift(e,head,()=>$('.projects'),'.slot','.slots')
    const count=fill(box,'focus '+s.id)
    if (room>1) el(head,'small','',count+'/'+room)
    if (count<room) adder(box,'into '+s.id,count?'Add a card':'Add or drag in',title=>add({type:'card',title,slot:s.id,focus:day(0)}))
  }
  function build() {
    dispose(body)
    body.replaceChildren()
    const all=items(), cards=all.filter(i=>i.type==='card')
    slots=all.filter(i=>i.type==='slot')
    const fill=(parent,zone)=>{
      const list=el(parent,'div','cards'), own=cards.filter(c=>zoneOf(c)===zone)
      parent.dataset.zone=zone
      own.forEach(c=>card(list,c))
      return own.length
    }
    if (!all.length) starter(body,'Focus on a few projects','A slot holds what you work on now, or more with a number, like Creative 2. Other projects wait on the shelf.',['Physical','Creative 2','Learning'],name=>add({type:'slot',name}),'slot')
    const focus=el(body,'div','slots')
    for (const s of slots) slot(focus,s,fill)
    adder(focus,'slot',slots.length?'Add a slot':'Name a focus slot',name=>add({type:'slot',name}))
    const shelf=el(body,'div','heading')
    el(shelf,'strong','','Shelf')
    adder(shelf,'card',cards.length?'Add a card':'Add a card, like Climbing',title=>add({type:'card',title}))
    if (slots.length) button(shelf,LayoutList,'Group by slot',()=>{ Store.setPref('projectsGrouped',!grouped()); draw() }).setAttribute('aria-pressed',grouped())
    for (const s of grouped()?[...slots,{id:'',name:'Other'}]:[null]) {
      const group=el(body,'div','zone shelf')
      if (s) el(group,'small','',parse(s.name).label)
      fill(group,s?'shelf '+s.id:'shelf')
    }
    const done=el(body,'details','zone done'), summary=el(done,'summary')
    done.open=state.done
    done.ontoggle=()=>state.done=done.open
    summary.textContent='Done '+(fill(done,'done')||'')
    done.classList.toggle('empty',!done.querySelector('.card'))
  }
  const {top}=state
  draw()
  body.scrollTop=top||0
}
