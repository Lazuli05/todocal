import { Trash2, Check, ChevronUp, LayoutList, Ban } from 'lucide'
import { $, el, button, field, mobile } from './ui'
import { edit, toolbar, dispose } from './editor'

const states={}
let lifted
export function view(body,pageId,name) {
  const state=states[name+pageId]??={}
  const change=fn=>{
    const items=structuredClone(Store.getItems(pageId,name))
    fn(items)
    Store.setItems(pageId,items,name)
  }
  body.addEventListener('touchmove',e=>{ if (lifted&&e.cancelable) e.preventDefault() },{passive:false})
  body.addEventListener('focusin',({target:t})=>Object.assign(state,{key:t.closest('[data-key]')?.dataset.key,typing:t.matches('.rename input')}))
  body.addEventListener('focusout',({target:t})=>{
    if (t.matches('input')) Object.assign(state,{value:t.value,at:t.selectionStart})
    queueMicrotask(()=>{ if (t.isConnected&&document.hasFocus()&&!body.contains(document.activeElement)) state.key=null })
  })
  body.addEventListener('scroll',()=>Object.assign(state,{top:body.scrollTop,left:body.scrollLeft}))
  let day=keyFor(today())
  const clock=setInterval(()=>{
    if (!body.isConnected) return clearInterval(clock)
    if (day===keyFor(today())||lifted) return
    day=keyFor(today())
    body.draw()
  },1000)
  return {
    state,change,
    items:()=>structuredClone(Store.getItems(pageId,name)),
    update:(id,fn)=>change(items=>{ const it=items.find(i=>i.id===id); if (it) fn(it) }),
    add(item) {
      if (['Whiteboard','Tracker','Projects'].flatMap(v=>Store.getItems(pageId,v)).length>=500) return toast('This page is full (500 items).',true)
      change(items=>items.push({id:uid(),view:name,...item}))
      body.draw()
    },
    remove(id) {
      let at, gone
      change(items=>{ at=items.findIndex(i=>i.id===id); if (at>=0) [gone]=items.splice(at,1) })
      body.draw()
      if (!gone) return
      toast('Deleted “'+(gone.name||gone.title).slice(0,40)+'”. ')
      button(toastMsg,'Undo','Undo',()=>{
        change(items=>{ if (!items.some(i=>i.id===id)) items.splice(at,0,gone) })
        toastEl.hidden=true
        $('.'+name.toLowerCase())?.draw()
      })
    },
    restore() {
      const n=state.key&&document.activeElement===document.body&&body.querySelector('[data-key="'+state.key+'"]')
      if (!n) return
      const {typing,value,at}=state
      if (typing) n.click()
      const t=typing?document.activeElement:n
      if (n.matches('.body')) return n.querySelector('.editor').editor.commands.focus(at,{scrollIntoView:false})
      t.focus({preventScroll:true})
      if (!t.matches('input')) return
      t.value=value??''
      t.setSelectionRange(at,at)
    }
  }
}
export function rename(node,value,save,remove) {
  const form=el(null,'span','rename'), input=field(form,'text',value,v=>v.trim()&&save(v.trim()))
  const finish=focus=>{
    if (!form.isConnected) return
    form.remove()
    node.hidden=false
    if (focus) node.focus({preventScroll:true})
  }
  input.maxLength=200
  input.setAttribute('aria-label','Name')
  form.dataset.key=node.dataset.key
  button(form,Trash2,'Delete',remove).onpointerdown=e=>e.preventDefault()
  input.onkeydown=e=>{
    e.stopPropagation()
    if (e.key!=='Escape'&&e.key!=='Enter') return
    e.preventDefault()
    if (e.key==='Escape') save(value)
    finish(true)
  }
  form.addEventListener('focusout',()=>setTimeout(()=>{ if (!form.contains(document.activeElement)&&document.hasFocus()) finish() }))
  node.hidden=true
  node.after(form)
  input.focus({preventScroll:true})
  input.select()
}
export function adder(parent,key,text,add) {
  const input=field(parent,'text','',()=>{})
  input.className='adder'
  input.dataset.key=key
  input.placeholder=text
  input.maxLength=200
  input.enterKeyHint='done'
  input.setAttribute('aria-label',text)
  input.onkeydown=e=>{
    const value=input.value.trim()
    if (e.key==='Escape') input.value=''
    if (e.key!=='Enter'||!value||e.isComposing) return
    input.value=''
    add(value)
  }
  return input
}
export function reorder(items,id,next) {
  const [it]=items.splice(items.findIndex(i=>i.id===id),1), at=items.findIndex(i=>i.id===next)
  items.splice(at<0?items.length:at,0,it)
}
export function flip(root,change,from) {
  const nodes=()=>[...root.querySelectorAll('[data-id]')]
  const before={...Object.fromEntries(nodes().map(n=>[n.dataset.id,n.getBoundingClientRect()])),...from}
  nodes().forEach(n=>n.flip?.cancel())
  change()
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return
  for (const n of nodes()) {
    const a=before[n.dataset.id], b=n.getBoundingClientRect(), up=n.parentElement.closest('[data-id]')?.shift||[0,0]
    n.shift=a&&b.width?[a.left-b.left,a.top-b.top]:up
    const [x,y]=n.shift.map((v,i)=>v-up[i])
    if (x||y) n.flip=n.animate([{transform:'translate('+x+'px,'+y+'px)'},{transform:'none'}],{duration:200,easing:'cubic-bezier(.2,.7,.3,1)'})
  }
}
export function lift(e,root,item,zone) {
  if (e.button||!e.isPrimary||lifted||e.target.closest('input,.editor')) return
  const handle=e.currentTarget, id=handle.closest('[data-id]').dataset.id, touch=e.pointerType==='touch'
  const stop=new AbortController(), listen=(type,fn,capture)=>addEventListener(type,fn,{signal:stop.signal,capture})
  const find=()=>$(root+' '+item+'[data-id="'+id+'"]')
  let {clientX:x,clientY:y}=e, ghost, box, own, over, place
  function start() {
    if (!handle.isConnected) return end()
    lifted=true
    box=handle.getBoundingClientRect()
    own=find().getBoundingClientRect()
    ghost=handle.cloneNode(true)
    ghost.classList.add('ghost')
    Object.assign(ghost.style,{left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px'})
    document.body.append(ghost)
    getSelection().removeAllRanges()
    if (touch) navigator.vibrate?.(10)
    step()
  }
  function step() {
    if (!ghost) return
    const node=find(), body=$(root)
    if (!node) return end()
    node.classList.add('lifted')
    body.classList.add('dragging')
    ghost.style.transform='translate('+(x-e.clientX)+'px,'+(y-e.clientY)+'px) scale(1.02)'
    const r=body.getBoundingClientRect(), edge=Math.min(56,r.height/5)
    body.scrollTop+=Math.round((Math.min(0,y-r.top-edge)+Math.max(0,y-r.bottom+edge))/4)
    const hit=document.elementFromPoint(x,y), target=hit?.closest(root+' '+item), area=hit?.closest(root+' '+zone)
    if (area&&area!==place) over=null
    if (area) place=area
    const list=area?.querySelector(':scope>.cards')||area
    if (area?.matches('details')) area.open=true
    if (target&&target!==node&&target.flip?.playState!=='running') {
      const t=target.getBoundingClientRect()
      const after=t.width<list.clientWidth*.7?x>t.left+t.width/2:y>t.top+t.height/2
      const next=after?target.nextElementSibling:target
      over=target.dataset.id
      if (next!==node&&(node.parentNode!==list||next!==node.nextElementSibling)) flip(body,()=>list.insertBefore(node,next))
    } else if (!target&&area&&!area.contains(node)) flip(body,()=>list.append(node))
    body.hover?.(node,over)
    requestAnimationFrame(step)
  }
  function end(done) {
    clearTimeout(timer)
    stop.abort()
    if (!ghost) return
    const {left,top}=ghost.getBoundingClientRect(), body=$(root), node=find()
    ghost.remove()
    ghost=lifted=null
    addEventListener('click',mute,true)
    setTimeout(()=>removeEventListener('click',mute,true))
    body?.classList.remove('dragging')
    const from={[id]:{left:left+own.left-box.left,top:top+own.top-box.top}}
    if (done&&node) body.drop(node,from,over)
    else body?.draw(from)
  }
  const mute=ev=>{ ev.stopPropagation(); ev.preventDefault() }
  const timer=touch&&setTimeout(start,260)
  listen('pointermove',ev=>{
    if (ev.pointerId!==e.pointerId) return
    x=ev.clientX
    y=ev.clientY
    if (!ghost&&Math.hypot(x-e.clientX,y-e.clientY)>(touch?9:5)) touch?end():start()
  })
  listen('pointerup',ev=>{ if (ev.pointerId===e.pointerId) end(true) })
  listen('pointercancel',ev=>{ if (ev.pointerId===e.pointerId) end() })
  listen('keydown',ev=>{ if (ghost&&ev.key==='Escape') { mute(ev); end() } },true)
  listen('contextmenu',ev=>{ if (touch) ev.preventDefault() })
}

const tints=['#639afb','#3fae8a','#d6a13a','#e0705c','#b07be0']
const parse=text=>{
  const [,label,room]=text.match(/^(.*\S)\s+(\d\d?)$/)||[]
  return room>0?{label,room:+room}:{label:text,room:1}
}
const evict=(ids,room,over)=>[...ids.filter(id=>id===over),...ids.filter(id=>id!==over).reverse()].slice(0,Math.max(0,ids.length+1-room))
export function projects(body,tools,pageId) {
  const {state,items,change,update,add,remove,restore}=view(body,pageId,'Projects')
  const now=()=>keyFor(today())
  let slots
  toolbar(tools)
  const grouped=()=>String(Store.getPref('projectsGrouped'))==='true'
  const active=(c,id=c.slot)=>c.focus&&!c.done&&c.slot===id&&slots.some(s=>s.id===id)
  const zoneOf=c=>c.done?'done':active(c)?'focus '+c.slot:!grouped()?'shelf':'shelf '+(slots.some(s=>s.id===c.slot)?c.slot:'')
  function put(id,zone,next,from,over) {
    const [kind,slot]=zone.split(' ')
    change(list=>{
      const it=list.find(i=>i.id===id)
      if (!it) return
      if (kind==='focus') {
        const s=list.find(i=>i.id===slot), full=list.filter(c=>c!==it&&active(c,slot)).map(c=>c.id)
        if (!s) return
        for (const c of list) if (evict(full,parse(s.name).room,over).includes(c.id)) delete c.focus
      }
      if (kind!=='focus') delete it.focus
      else if (it.slot!==slot||!it.focus) it.focus=now()
      if (kind==='done') it.done??=now()
      else delete it.done
      if (slot!=null) it.slot=slot
      reorder(list,id,next)
    })
    draw(from,id)
  }
  body.drop=(node,from,over)=>{
    const next=node.nextElementSibling?.dataset.id
    if (node.matches('.card')) return put(node.dataset.id,node.closest('.zone').dataset.zone,next,from,over)
    change(list=>reorder(list,node.dataset.id,next))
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
    const open=state.open===c.id, node=el(list,'div','card'+(open?' open':'')), zone=zoneOf(c), focused=zone.startsWith('focus')
    const save=fn=>{ update(c.id,fn); fn(c); paint() }
    node.dataset.id=c.id
    const head=el(node,'div','head')
    if (open) {
      const title=field(head,'text',c.title,v=>v.trim()&&save(it=>it.title=v.trim()))
      title.dataset.key='card '+c.id
      title.maxLength=200
      title.setAttribute('aria-label','Card title')
      title.onkeydown=e=>{ if (e.key==='Enter') node.querySelector('.editor').editor.commands.focus('end') }
    } else {
      const title=button(head,c.title,'Shift+arrows reorder, 1–9 focus in a slot, 0 back to the shelf',()=>show(c.id),'name')
      title.dataset.key='card '+c.id
      title.setAttribute('aria-label',c.title)
      title.setAttribute('aria-expanded',false)
    }
    const worked=focused||open?button(head,Check,'Worked on it today',()=>save(it=>{
      if (it.worked===now()) it.worked=it.before
      else [it.before,it.worked]=[it.worked,now()]
    }),'worked'):null
    if (open) button(head,ChevronUp,'Close card',()=>show())
    const meta=el(node,'small'), bar=el(node,'i','progress')
    function paint() {
      const total=c.html?.match(/data-checked="/g)?.length, ticked=c.html?.match(/data-checked="true"/g)?.length||0
      node.style.setProperty('--tint',c.color||'var(--border)')
      node.style.setProperty('--part',ticked/total||0)
      bar.hidden=!total
      worked?.classList.toggle('active',c.worked===now())
      worked?.setAttribute('aria-pressed',c.worked===now())
      meta.textContent=[
        c.done&&'finished '+relDay(c.done),
        zone==='shelf'&&slots.find(s=>s.id===c.slot)&&parse(slots.find(s=>s.id===c.slot).name).label,
        focused&&'day '+(daysBetween(parseKey(c.focus),today())+1),
        !c.done&&c.worked&&'worked '+relDay(c.worked),
        total&&ticked+'/'+total
      ].filter(Boolean).join(' · ')
    }
    paint()
    node.onkeydown=e=>{
      if (open) {
        const ed=node.querySelector('.editor').editor
        if (e.key==='Escape'&&!(ed.isFocused&&['listItem','taskItem','table','picture'].some(n=>ed.isActive(n)))) { e.stopPropagation(); show() }
        return
      }
      const step={ArrowLeft:-1,ArrowUp:-1,ArrowRight:1,ArrowDown:1}[e.key]
      if (e.ctrlKey||e.altKey||e.metaKey||!step&&!/^\d$/.test(e.key)) return
      e.preventDefault()
      if (!step) {
        const slot=slots[e.key-1]
        if (e.key==='0') put(c.id,grouped()?'shelf '+(c.slot||''):'shelf')
        else if (slot) put(c.id,'focus '+slot.id)
        return
      }
      const all=[...(e.shiftKey?list:body).querySelectorAll('.card')], at=all.indexOf(node)+step
      if (!e.shiftKey) all[at]?.querySelector('[data-key]').focus()
      else if (all[at]) put(c.id,zone,all[step>0?at+1:at]?.dataset.id)
    }
    if (!open) {
      node.onclick=e=>{ if (!e.target.closest('button')) show(c.id) }
      node.onpointerdown=e=>lift(e,'.projects','.card','.zone')
      return
    }
    const text=el(node,'div','body')
    text.dataset.key='body '+c.id
    const bare=html=>html.replace(/(<p><\/p>)+$/,'')
    const editor=edit(text,c.html||'',html=>{
      if (bare(html)===last) return
      last=bare(html)
      save(it=>Object.assign(it,{html,worked:now()}))
    })
    let last=bare(editor.getHTML())
    editor.on('selectionUpdate',()=>state.at=editor.state.selection.from)
    text.onclick=e=>{ if (e.target===text) editor.commands.focus('end') }
    const row=el(node,'div','row')
    for (const [label,to] of [...slots.map(s=>[parse(s.name).label,'focus '+s.id]),['Shelf',grouped()?'shelf '+(c.slot||''):'shelf'],['Done','done']]) {
      button(row,label,'Move to '+label,()=>put(c.id,to),zone.split(' ')[0]===to.split(' ')[0]&&(!focused||zone===to)?'active':'')
    }
    const colors=el(row,'span','colors')
    for (const color of [null,...tints]) {
      const b=button(colors,color?'':Ban,color?'Color '+color:'No color',()=>{
        save(it=>it.color=color)
        for (const other of colors.children) other.setAttribute('aria-pressed',other===b)
      },'dot')
      b.style.setProperty('--tint',color||'transparent')
      b.setAttribute('aria-pressed',(c.color||null)===color)
    }
    button(row,Trash2,'Delete card',()=>remove(c.id),'danger')
  }
  function draw(from,shown) {
    const top=body.scrollTop
    flip(body,()=>{
      dispose(body)
      body.replaceChildren()
      const all=items(), cards=all.filter(i=>i.type==='card')
      slots=all.filter(i=>i.type==='slot')
      tools.hidden=!cards.some(c=>c.id===state.open)
      const fill=(parent,zone)=>{
        const list=el(parent,'div','cards'), own=cards.filter(c=>zoneOf(c)===zone)
        parent.dataset.zone=zone
        own.forEach(c=>card(list,c))
        return own.length
      }
      const focus=el(body,'div','slots')
      for (const s of slots) {
        const {label,room}=parse(s.name), box=el(focus,'div','slot zone'), head=el(box,'div','heading')
        box.dataset.id=s.id
        box.dataset.room=room
        const name=button(head,label,'Rename, or drag to reorder',()=>rename(name,s.name,v=>update(s.id,it=>it.name=s.name=v),()=>remove(s.id)),'name')
        name.dataset.key='slot '+s.id
        name.setAttribute('aria-label','Rename '+label)
        head.onpointerdown=e=>lift(e,'.projects','.slot','.slots')
        head.addEventListener('focusout',()=>setTimeout(()=>{ if (box.isConnected&&!head.querySelector('.rename')&&(parse(s.name).label!==label||parse(s.name).room!==room)) draw() }))
        const count=fill(box,'focus '+s.id)
        if (room>1) el(head,'small','',count+'/'+room)
        if (count<room) adder(box,'into '+s.id,count?'Add a card':'Add or drag in',title=>add({type:'card',title,slot:s.id,focus:now()}))
      }
      adder(focus,'slot',slots.length?'Add a slot':'Name a focus slot, like Physical or Creative 2',name=>add({type:'slot',name}))
      const shelf=el(body,'div','heading')
      el(shelf,'strong','','Shelf')
      adder(shelf,'card',cards.length?'Add a card':'Add a card, like Climbing',title=>add({type:'card',title}))
      if (slots.length) {
        const b=button(shelf,LayoutList,'Group by slot',()=>{ Store.setPref('projectsGrouped',!grouped()); draw() },grouped()?'active':'')
        b.setAttribute('aria-pressed',grouped())
      }
      if (!grouped()) fill(el(body,'div','zone shelf'),'shelf')
      else for (const s of [...slots,{id:'',name:'Other'}]) {
        const group=el(body,'div','zone shelf')
        el(group,'small','',parse(s.name).label)
        fill(group,'shelf '+s.id)
      }
      const done=el(body,'details','zone done'), summary=el(done,'summary')
      done.open=state.done
      done.ontoggle=()=>state.done=done.open
      summary.textContent='Done '+(fill(done,'done')||'')
      done.classList.toggle('empty',!done.querySelector('.card'))
      body.scrollTop=top
      if (shown) body.querySelector('[data-id="'+shown+'"]')?.scrollIntoView({block:'nearest'})
    },from)
    restore()
  }
  body.draw=draw
  const top=state.top
  draw()
  body.scrollTop=top||0
}
