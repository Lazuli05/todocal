import { Trash2, Ban } from 'lucide'
import { $, el, button, field } from './ui'
import { history, record, travel } from './history'

const states={}
let lifted
export function view(body,pageId,name,build) {
  const state=states[name+pageId]??={}, items=()=>structuredClone(Store.getItems(pageId,name))
  const change=(fn,label)=>{
    const before=items(), list=items()
    fn(list)
    Store.setItems(pageId,list,name)
    if (label==null) return
    const entry=record(pageId,name,before,items())
    if (label&&entry) toast(label,false,8000,'Undo',()=>travel(false,pageId,entry))
  }
  history(pageId)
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
  function restore() {
    const {key,typing,value,at}=state
    const n=key&&document.activeElement===document.body&&body.querySelector('[data-key="'+key+'"]')
    if (!n) return
    if (typing) n.click()
    const t=typing?document.activeElement:n
    if (n.matches('.body')) return n.querySelector('.editor').editor.commands.focus(at,{scrollIntoView:false})
    t.focus({preventScroll:true})
    if (!t.matches('input')) return
    t.value=value??''
    t.setSelectionRange(at,at)
  }
  body.draw=(from,shown)=>{
    const {scrollLeft,scrollTop}=body
    flip(body,()=>{
      build()
      body.scrollTo(scrollLeft,scrollTop)
      if (shown) [...body.querySelectorAll('[data-id="'+shown+'"]')].at(-1)?.scrollIntoView({block:'nearest'})
    },from)
    restore()
  }
  body.sync=()=>body.draw()
  return {
    state,items,change,draw:body.draw,
    update:(id,fn,label)=>change(list=>{ const it=list.find(i=>i.id===id); if (it) fn(it) },label),
    add(item) {
      if (['Whiteboard','Tracker','Projects'].flatMap(v=>Store.getItems(pageId,v)).length>=500) return toast('This page is full (500 items).',true)
      change(list=>list.push({id:uid(),view:name,...item}))
      body.draw()
    },
    remove(id) {
      const gone=items().find(i=>i.id===id)
      if (gone) change(list=>list.splice(list.findIndex(i=>i.id===id),1),'Deleted “'+(gone.name||gone.title).slice(0,40)+'”')
      body.draw()
    }
  }
}
export function rename(node,value,save,remove,done=()=>{}) {
  const form=el(null,'span','rename'), input=field(form,'text',value,v=>v.trim()&&save(v.trim()))
  const finish=focus=>{
    if (node.hidden!==true) return
    node.hidden=false
    form.remove()
    if (focus) node.focus({preventScroll:true})
    done()
  }
  input.maxLength=200
  input.enterKeyHint='done'
  input.setAttribute('aria-label','Name')
  form.dataset.key=node.dataset.key
  form.onmousedown=e=>{ if (e.target!==input) e.preventDefault() }
  input.onkeydown=e=>{
    e.stopPropagation()
    if (e.key!=='Escape'&&(e.key!=='Enter'||e.isComposing)) return
    e.preventDefault()
    if (e.key==='Escape') save(value)
    finish(true)
  }
  form.addEventListener('focusout',e=>{ if (document.hasFocus()&&!form.contains(e.relatedTarget)) finish() })
  button(form,Trash2,'Delete',remove,'danger')
  node.hidden=true
  node.after(form)
  input.focus({preventScroll:true})
  input.select()
  return form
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
const tints={Blue:'#639afb',Green:'#3fae8a',Yellow:'#d6a13a',Red:'#e0705c',Purple:'#b07be0'}
export function swatches(parent,now,pick) {
  const set=el(parent,'span','colors')
  for (const [name,color] of [['No color'],...Object.entries(tints)]) {
    const b=button(set,color?'':Ban,name,()=>{
      pick(color)
      for (const other of set.children) other.setAttribute('aria-pressed',other===b)
    })
    b.style.setProperty('--tint',color||'transparent')
    b.setAttribute('aria-pressed',(now||undefined)===color)
  }
  return set
}
export function reorder(items,id,next) {
  const [it]=items.splice(items.findIndex(i=>i.id===id),1), at=items.findIndex(i=>i.id===next)
  items.splice(at<0?items.length:at,0,it)
}
function flip(root,change,from) {
  const nodes=()=>[...root.querySelectorAll('[data-id]:not(.details)')]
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
  if (e.button||!e.isPrimary||lifted||e.target.closest('input,.editor,.rename')) return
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
    if (!hit?.closest(root)&&place) {
      place=over=null
      return body.draw(),requestAnimationFrame(step)
    }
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
    if (done) step()
    if (!ghost) return
    const {left,top}=ghost.getBoundingClientRect(), body=$(root), node=find()
    ghost.remove()
    ghost=lifted=null
    addEventListener('click',mute,true)
    setTimeout(()=>removeEventListener('click',mute,true))
    body?.classList.remove('dragging')
    const from={[id]:{left:left+own.left-box.left,top:top+own.top-box.top}}
    if (done&&node&&place) body.drop(node,from,over)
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
