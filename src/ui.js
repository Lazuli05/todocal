import { createElement, X } from 'lucide'

export const $ = s => document.querySelector(s)
export function el(parent, tag, cls='', text='') {
  const e = document.createElement(tag)
  e.className = cls
  e.textContent = text
  parent?.append(e)
  return e
}
export function button(parent, icon, title, click, cls='') {
  const b = el(parent,'button',cls)
  b.type = 'button'
  b.title = title
  b.setAttribute('aria-label',title)
  if (typeof icon === 'string') b.textContent = icon
  else b.append(createElement(icon,{attrs:{width:16,height:16,'stroke-width':1.7}}))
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
export function field(parent,type,value,change) {
  const input = el(parent,'input')
  input.spellcheck=false
  input.type = type
  input.value = value
  input.oninput = () => change(input.value)
  return input
}
export function dialog(title) {
  const d = $('dialog')
  d.replaceChildren()
  const h = el(d,'h2','',title)
  button(h,X,'Close',()=>d.close())
  d.showModal()
  return d
}
export const json = (value,fallback) => {
  try { return JSON.parse(value) ?? fallback } catch { return fallback }
}
export const mobile=matchMedia('(max-width:760px)')
