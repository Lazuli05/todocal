import { Trash2 } from 'lucide'
import { el, button, field, flip, lifted, mobile } from './ui'
import { history, record, offer } from './history'

const states={}
export function view(body,pageId,name,build) {
  const state=states[name+pageId]??={}, items=()=>structuredClone(Store.getItems(pageId,name))
  const change=(fn,label)=>{
    const before=items(), list=items()
    fn(list)
    Store.setItems(pageId,list,name)
    if (label==null) return
    const entry=record(pageId,name,before,items())
    if (label&&entry) offer(label,pageId,entry)
  }
  history(pageId)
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
    body.sync()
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
  const finish=key=>{
    if (node.hidden!==true) return
    node.hidden=false
    form.remove()
    if (key) node.focus({preventScroll:true})
    done(key)
  }
  input.maxLength=200
  input.enterKeyHint='done'
  input.setAttribute('aria-label','Name')
  Object.assign(form.dataset,node.dataset)
  form.onmousedown=e=>{ if (e.target!==input) e.preventDefault() }
  input.onkeydown=e=>{
    e.stopPropagation()
    if (e.key!=='Escape'&&(e.key!=='Enter'||e.isComposing)) return
    e.preventDefault()
    if (e.key==='Escape') save(value)
    finish(e.key)
  }
  form.addEventListener('focusout',e=>{ if (document.hasFocus()&&!form.contains(e.relatedTarget)) finish() })
  if (remove) button(form,Trash2,'Delete',remove,'danger')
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
export const palette={Blue:'#639afb',Green:'#3fae8a',Yellow:'#d6a13a',Red:'#e0705c',Purple:'#b07be0',Pink:'#d879c9',Teal:'#3bb0c9',Grey:'#8a94a6'}
export function swatches(parent,now,pick,colors={'No color':'',...palette}) {
  const set=el(parent,'span','colors')
  set.mark=now=>{ for (const b of set.children) b.setAttribute('aria-pressed',b.value===(now||'')) }
  for (const [name,color] of Object.entries(colors)) {
    const b=button(set,'',name,()=>{ pick(color||undefined); set.mark(color) },'swatch')
    b.value=color
    b.style.color=color||'transparent'
  }
  set.mark(now)
  return set
}
export function starter(parent,title,text,samples,add,key) {
  const box=el(parent,'div','starter'), row=el(null,'div')
  el(box,'strong','',title)
  el(box,'p','muted',text)
  box.append(row)
  for (const name of samples) button(row,name,'Add '+name,()=>add(name)).dataset.key=mobile.matches?'':key
}
export function reorder(items,id,next) {
  const [it]=items.splice(items.findIndex(i=>i.id===id),1), at=items.findIndex(i=>i.id===next)
  items.splice(at<0?items.length:at,0,it)
}
