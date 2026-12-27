import { createElement, Trash2 } from 'lucide'

export const $ = s => document.querySelector(s)
export function el(parent, tag, cls='', text='') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  parent?.append(e)
  return e
}
export function template(html) {
  const t=el(null,'template')
  t.innerHTML=html
  return t
}
export const icon=i=>createElement(i,{width:16,height:16,'stroke-width':1.7})
export function button(parent, sign, title, click, cls='') {
  const b = el(parent,'button',cls)
  b.type = 'button'
  b.title = title
  b.setAttribute('aria-label',title)
  if (typeof sign === 'string') b.textContent = sign
  else b.append(icon(sign))
  b.onclick = click
  return b
}
export function drag(e, move, end=()=>{}, target=e.currentTarget) {
  e.preventDefault()
  e.stopPropagation()
  target.setPointerCapture(e.pointerId)
  target.onpointermove = ev => move(ev.clientX-e.clientX,ev.clientY-e.clientY)
  target.onlostpointercapture = () => {
    target.onpointermove = target.onlostpointercapture = null
    end()
  }
}
function flip(root,change,from) {
  const nodes=()=>[...root.querySelectorAll('[data-id]')]
  const before={...Object.fromEntries(nodes().map(n=>[n.dataset.id,n.getBoundingClientRect()])),...from}
  nodes().forEach(n=>n.flip?.cancel())
  change()
  if (document.documentElement.matches('.still')) return
  for (const n of nodes()) {
    const a=before[n.dataset.id], b=n.getBoundingClientRect()
    if (a&&b.width&&(a.left!==b.left||a.top!==b.top)) n.flip=n.animate([{transform:'translate('+(a.left-b.left)+'px,'+(a.top-b.top)+'px)'},{transform:'none'}],{duration:200,easing:'cubic-bezier(.2,.7,.3,1)'})
  }
}
export let lifted
document.addEventListener('touchmove',e=>{ if (lifted&&e.cancelable) e.preventDefault() },{passive:false})
export function hold(e,wait,begin,finish) {
  const touch=e.pointerType==='touch', at={x:e.clientX,y:e.clientY,end}, stop=new AbortController()
  const listen=(type,fn)=>addEventListener(type,fn,{signal:stop.signal,capture:true})
  const mute=ev=>{ ev.stopPropagation(); ev.preventDefault() }
  const timer=touch&&setTimeout(start,wait)
  let on
  function start() {
    on=lifted=true
    getSelection().removeAllRanges()
    if (touch) navigator.vibrate?.(10)
    begin()
  }
  function end(done) {
    clearTimeout(timer)
    stop.abort()
    if (!on) return
    on=lifted=null
    addEventListener('click',mute,true)
    setTimeout(()=>removeEventListener('click',mute,true))
    finish(done)
  }
  listen('pointermove',ev=>{
    if (ev.pointerId!==e.pointerId) return
    Object.assign(at,{x:ev.clientX,y:ev.clientY})
    if (!on&&Math.hypot(at.x-e.clientX,at.y-e.clientY)>(touch?9:5)) touch?end():start()
  })
  listen('pointerup',ev=>{ if (ev.pointerId===e.pointerId) end(true) })
  listen('pointercancel',ev=>{ if (ev.pointerId===e.pointerId) end() })
  listen('keydown',ev=>{ if (on&&ev.key==='Escape') { mute(ev); end() } })
  for (const type of ['contextmenu','selectstart']) listen(type,ev=>{ if (touch||on) ev.preventDefault() })
  return at
}
export function sortable(list,axis,done,tapped=()=>{}) {
  const nodes=()=>[...list.querySelectorAll('.sort')]
  let order
  list.addEventListener('pointerdown',e=>{
    const item=e.target.closest('.sort')
    if (!item||e.button||!e.isPrimary||lifted||e.target.closest('input,.rename,.rowActions,.cell')) return
    order=nodes().map(n=>n.dataset.id||=n.title)
    const {id}=item.dataset, at=hold(e,260,start,end), find=()=>nodes().find(n=>n.dataset.id===id)
    let ghost, box
    function start() {
      if (!item.isConnected) return at.end()
      box=item.getBoundingClientRect()
      ghost=item.cloneNode(true)
      ghost.classList.add('ghost')
      Object.assign(ghost.style,{left:box.left+'px',top:box.top+'px',width:box.width+'px',height:box.height+'px'})
      ;(list.closest('aside')||document.body).append(ghost)
      step()
    }
    function step() {
      if (!ghost) return
      const node=find()
      if (!node) return at.end()
      node.classList.add('lifted')
      list.classList.add('dragging')
      const r=list.getBoundingClientRect(), edge=Math.min(56,r.height/5)
      Object.assign(at,axis==='x'?{x:clamp(at.x,r.left+1,r.right-1),y:e.clientY}:{x:e.clientX,y:clamp(at.y,r.top+1,r.bottom-1)})
      const {x,y}=at, target=document.elementFromPoint(x,y)?.closest('.sort')
      ghost.style.transform='translate('+(x-e.clientX)+'px,'+(y-e.clientY)+'px) scale(1.02)'
      list.scrollTop+=Math.round((Math.min(0,y-r.top-edge)+Math.max(0,y-r.bottom+edge))/4)
      if (list.contains(target)&&target!==node&&target.flip?.playState!=='running') {
        const t=target.getBoundingClientRect(), next=(axis==='x'?x>t.left+t.width/2:y>t.top+t.height/2)?target.nextElementSibling:target
        if (next!==node&&next!==node.nextElementSibling) flip(list,()=>list.insertBefore(node,next))
      }
      requestAnimationFrame(step)
    }
    function end(dropped) {
      if (dropped) step()
      if (!ghost) return
      const {left,top}=ghost.getBoundingClientRect(), node=find()
      ghost.remove()
      ghost=null
      list.classList.remove('dragging')
      node?.classList.remove('lifted')
      flip(list,()=>{
        const was=order.indexOf(id), to=nodes().indexOf(node)
        if (!dropped||!node) nodes()[0]?.before(...nodes().sort((a,b)=>order.indexOf(a.dataset.id)-order.indexOf(b.dataset.id)))
        else if (to!==was) done(was,to)
        else if (Math.hypot(at.x-e.clientX,at.y-e.clientY)<=9) tapped(node)
      },{[id]:{left,top}})
    }
  })
}
export function rename(node,value,save,remove,done=()=>{}) {
  const form=el(null,'span','rename'), input=field(form,'text',value,v=>v.trim()&&save(v.trim()),'Name')
  const finish=key=>{
    if (!node.hidden) return
    node.hidden=false
    form.remove()
    if (key) node.focus({preventScroll:true})
    done(key)
  }
  Object.assign(input,{maxLength:200,enterKeyHint:'done'})
  form.onmousedown=e=>{ if (e.target!==input) e.preventDefault() }
  input.onkeydown=e=>{
    e.stopPropagation()
    if (e.key!=='Escape'&&(e.key!=='Enter'||e.isComposing)) return
    e.preventDefault()
    if (e.key==='Escape') save(value)
    finish(e.key)
  }
  form.addEventListener('focusout',e=>{ if (document.hasFocus()&&!form.contains(e.relatedTarget)) finish() })
  if (remove) button(form,Trash2,'Delete',()=>{ finish(); remove() },'danger')
  node.hidden=true
  node.after(form)
  input.focus({preventScroll:true})
  input.select()
  return form
}
export function menu(anchor,fill) {
  const box=el(document.body,'div','menu')
  box.popover='auto'
  anchor.popoverTargetElement=box
  anchor.setAttribute('aria-expanded',false)
  box.addEventListener('beforetoggle',e=>{
    const open=e.newState==='open', {left,bottom}=anchor.getBoundingClientRect()
    anchor.setAttribute('aria-expanded',open)
    if (!open) return
    box.replaceChildren()
    fill(box)
    box.style.left='min('+left+'px,100vw - 13rem)'
    box.style.top=bottom+4+'px'
  })
  box.addEventListener('toggle',e=>{ if (e.newState==='closed') box.replaceChildren() })
  return box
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
export function toolbox(cls,label) {
  const bar=el(null,'div',cls)
  Object.assign(bar,{role:'toolbar',ariaLabel:label,onmousedown:e=>e.target.matches('input')||e.preventDefault()})
  return bar
}
export function pickFiles(accept,run,multiple=false) {
  const input=el(null,'input')
  Object.assign(input,{type:'file',accept,multiple,onchange:()=>run([...input.files])})
  input.click()
}
export function field(parent,type,value='',change=()=>{},label) {
  const input = el(parent,'input')
  input.spellcheck=false
  input.type = type
  input.value = value
  input.oninput = () => change(input.value)
  if (label) input.ariaLabel=label
  return input
}
export const json = (value,fallback) => {
  try { return JSON.parse(value) ?? fallback } catch { return fallback }
}
export function download(name,type,parts) {
  const a=el(null,'a')
  a.href=URL.createObjectURL(new Blob([parts],{type}))
  a.download=name
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
export function flash(n,block='center') {
  n?.scrollIntoView({block})
  n?.animate([{background:'var(--soft)'},{background:'transparent'}],{duration:700})
}
export const mobile=matchMedia('(max-width:760px)')
