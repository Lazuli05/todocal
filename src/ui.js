import { createElement } from 'lucide'

export const $ = s => document.querySelector(s)
export function el(parent, tag, cls='', text='') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  parent?.append(e)
  return e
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
export function drag(e, move, end=()=>{}) {
  e.preventDefault()
  e.stopPropagation()
  const target = e.currentTarget
  target.setPointerCapture(e.pointerId)
  target.onpointermove = ev => move(ev.clientX-e.clientX,ev.clientY-e.clientY)
  target.onlostpointercapture = () => {
    target.onpointermove = target.onlostpointercapture = null
    end()
  }
}
export function sortable(list,axis,done,hold=()=>{}) {
  const [side,length,client,scroll]=axis==='x'?['left','width','clientX','scrollLeft']:['top','height','clientY','scrollTop']
  let armed
  list.addEventListener('touchmove',e=>{ if (armed) e.preventDefault() },{passive:false})
  list.addEventListener('pointerdown',e=>{
    const item=e.target.closest('.sort')
    if (!item||e.button||!e.isPrimary||e.target.closest('input,.rowActions')) return
    const items=[...list.querySelectorAll('.sort')], from=items.indexOf(item), start=list[scroll], ended=new AbortController(), {signal}=ended
    const lift=()=>{ armed=true; item.classList.add('held') }
    const timer=e.pointerType==='mouse'?armed=false:setTimeout(()=>{ lift(); navigator.vibrate?.(10) },350)
    let rects, to=from
    addEventListener('pointermove',ev=>{
      if (!rects) {
        const far=Math.hypot(ev.clientX-e.clientX,ev.clientY-e.clientY)>6
        if (!far) return
        if (timer&&!armed) return end()
        rects=items.map(n=>n.getBoundingClientRect())
        list.classList.add('sorting')
        lift()
      }
      const area=list.getBoundingClientRect(), edge=ev[client]-area[side]
      if (axis==='y') list[scroll]+=edge<32?-9:edge>area[length]-32?9:0
      const by=ev[client]-e[client]+list[scroll]-start, own=rects[from], middle=r=>r[side]+r[length]/2
      const passed=rects.map((r,i)=>i>from?own[side]+own[length]+by>middle(r):i<from&&own[side]+by<middle(r))
      to=from+passed.reduce((n,on,i)=>n+(on?i>from?1:-1:0),0)
      items.forEach((n,i)=>n.style.translate=(v=>axis==='x'?v+'px':'0 '+v+'px')(i===from?by:passed[i]?(i>from?-1:1)*(own[length]+4):0))
    },{signal})
    const end=ev=>{
      ended.abort()
      clearTimeout(timer)
      list.classList.remove('sorting')
      item.classList.remove('held')
      items.forEach(n=>n.style.translate='')
      if (armed) {
        const quiet=e=>{ e.stopPropagation(); e.preventDefault() }
        list.addEventListener('click',quiet,{capture:true,once:true})
        setTimeout(()=>list.removeEventListener('click',quiet,true))
        if (ev?.type==='pointerup') to!==from?done(from,to):rects||hold(item)
      }
      armed=false
    }
    addEventListener('pointerup',end,{signal})
    addEventListener('pointercancel',end,{signal})
  })
}
export function field(parent,type,value,change) {
  const input = el(parent,'input')
  input.spellcheck=false
  input.type = type
  input.value = value
  input.oninput = () => change(input.value)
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
