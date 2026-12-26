import { PanelLeft, Menu, Settings, Plus, Check, SquareCheckBig, FileText, CalendarDays, PanelsTopLeft, CalendarCheck2, Layers, Maximize2, Minimize2 } from 'lucide'
import { $, el, button, drag, sortable, mobile } from './ui'
import { edit, toolbar, dispose, sync } from './editor'
import { board } from './board'
import { calendar, quickTask } from './calendar'
import { tracker } from './tracker'
import { projects } from './projects'
import { refresh } from './dates'
import { theme, pref, settings } from './settings'
import { sidebar, rename, removal, search } from './sidebar'

export const views = {
  Doc:{icon:FileText,mount(body) {
    body.dataset.key=page.id
    edit(body,Store.getDoc(page.id),html=>Store.setDoc(page.id,html))
    body.scrollTop=Number(Local.get(page.id+':scroll'))||0
  }},
  Calendar:{icon:CalendarDays,shared:true,mount:body=>calendar(body)},
  Whiteboard:{icon:PanelsTopLeft,mount:(body,tools)=>board(body,tools,page.id)},
  Tracker:{icon:CalendarCheck2,mount:(body,tools)=>tracker(body,tools,page.id)},
  Projects:{icon:Layers,mount:(body,tools)=>projects(body,tools,page.id)}
}
const main=$('main'), side=$('aside'), status=$('#sync')
const head=el(main,'header'), panes=el(main,'div','panes'), dock=el(document.body,'div','dock')
const title=button(head,Menu,'',()=>mobile.matches?side.classList.toggle('compact'):configuring||rename(title,page,write),'title')
const name=el(title,'span'), toggles=el(head,'div','toggles'), format=el(head,'div','tools format')
toolbar(format)
export let pages, page, configuring
let solo, order
export const save=()=>Store.setPages(pages)
export const write=()=>$('.doc .editor')?.editor.commands.focus('end')
export const compact=()=>side.classList.toggle('compact',mobile.matches||pref('collapsed')==='true')
const collapse=()=>{
  const small=side.classList.toggle('compact')
  if (!mobile.matches) Store.setPref('collapsed',small)
}
export const arrange=p=>[...p.modes,...Object.keys(views).filter(m=>!p.modes.includes(m))]
function load() {
  const last=Local.get('active'), start=pref('start')
  pages = Store.getPages().map(p=>({...p}))
  if (!pages.length) {
    pages = [{id:'planner',name:'Notes',modes:['Doc','Calendar']},{id:'vision-default',name:'Vision Board',modes:['Whiteboard']}]
    Store.seedPages(pages)
  }
  for (const p of pages) p.modes ??= ['Doc']
  page = pages.find(p=>p.id===page?.id) || !page&&pages.find(p=>p.id===start) || pages.find(p=>p.id===last) || pages[0]
  order=arrange(page)
}
export function openPage(p,mode) {
  if (!p) return toast('That page was deleted.')
  document.activeElement.blur()
  if (mobile.matches) compact()
  const same=p.id===page.id&&!configuring
  if (!same) order=arrange(p)
  page=p
  configuring=false
  solo=mode&&(mobile.matches||!p.modes.includes(mode))?mode:null
  Local.set('active',p.id)
  same?arrive():render()
}
export function configure() {
  if (mobile.matches) compact()
  configuring=true
  render()
}
export function toggle(p,m) {
  const on=p.modes.includes(m), alone=p===page&&solo
  if (!alone||!on) {
    if (on&&p.modes.length===1) return
    p.modes=on?p.modes.filter(o=>o!==m):[...p.modes.slice(0,2),m]
    if (p===page) p.modes.sort((a,b)=>order.indexOf(a)-order.indexOf(b))
    save()
  }
  if (p!==page) return sidebar()
  if (!mobile.matches) solo=null
  arrive()
}
function header() {
  name.textContent=configuring?'Settings':page.name
  document.title=name.textContent+' · Todocal'
  title.title=mobile.matches?'Pages':configuring?'Settings':'Rename page'
  title.setAttribute('aria-label',title.title+': '+name.textContent)
  toggles.replaceChildren()
  if (!configuring) for (const m of order) {
    const b=button(toggles,views[m].icon,m,()=>toggle(page,m),'sort')
    el(b,'span','',m)
    b.setAttribute('aria-pressed',shown().includes(m))
  }
  dock.replaceChildren()
  if (mobile.matches) {
    for (const m of new Set([...page.modes,...shown(),'Calendar'])) {
      const b=button(dock,views[m].icon,m,()=>openPage(page,m))
      b.setAttribute('aria-pressed',!configuring&&shown().includes(m))
      b.append(m)
    }
    button(dock,Plus,'Add task',quickTask,'active').append('Task')
    dock.append(format)
    button(dock,Check,'Done',()=>document.activeElement.blur(),'done')
    head.append(status)
  } else {
    head.append(format)
    $('aside header').append(status)
  }
}
const shown=()=>mobile.matches?[solo||page.modes[0]]:solo?[solo]:page.modes
sortable(toggles,'x',(from,to)=>{
  order.splice(to,0,...order.splice(from,1))
  page.modes=order.filter(m=>page.modes.includes(m))
  save()
  arrive()
})
function close(pane) {
  const doc=pane.querySelector('.doc')
  if (doc?.clientHeight) Local.set(doc.dataset.key+':scroll',doc.scrollTop)
  dispose(pane)
  pane.remove()
}
function mount(m) {
  const pane=el(panes,'section'), bar=el(pane,'header'), tools=el(bar,'div','tools')
  pane.dataset.mode=m
  const body=el(pane,'div',m.toLowerCase())
  const state=views[m].shared?'ready':Store.pageState(page.id)
  if (state==='ready') views[m].mount(body,tools)
  else el(body,'p','notice muted',state==='loading'?'Loading…':'This shared page is no longer available.')
  return pane
}
function layout() {
  const now=shown(), all=[...new Set([...page.modes,...now,...mobile.matches?['Calendar']:[]])]
  const ratio=v=>panes.style.setProperty('--split',Math.min(v,now.length>2?60:82)+'%')
  for (const pane of [...panes.children]) if (!all.includes(pane.dataset.mode)) close(pane)
  for (const m of all) {
    const pane=[...panes.children].find(n=>n.dataset.mode===m)||mount(m), i=now.indexOf(m)
    pane.hidden=i<0
    pane.style.order=i*2
    pane.classList.toggle('first',!i&&now.length>1)
    pane.querySelector('.expand')?.remove()
    if (i>=0&&!mobile.matches&&(solo||now.length>1)) button(pane.firstChild,solo?Minimize2:Maximize2,solo?'Restore layout':'Expand '+m,()=>{
      solo=solo?null:m
      arrive()
    },'expand')
    if (i<1) continue
    const divider=el(panes,'div',i>1?'divider fixed':'divider')
    divider.style.order=i*2-1
    if (i>1) continue
    divider.title='Drag to resize · double-click to reset'
    divider.ondblclick=()=>{ ratio(page.split=50); save() }
    divider.onpointerdown=e=>{
      const rect=panes.getBoundingClientRect()
      drag(e,dx=>ratio(page.split=clamp((e.clientX+dx-rect.left)/rect.width*100,18,82)),save)
    }
  }
  ratio(page.split||(now.length>2?34:50))
}
function arrive() {
  layout()
  header()
  sidebar()
  sync()
  refresh()
}
export function render() {
  [...panes.children].forEach(close)
  if (!configuring) return arrive()
  settings(el(panes,'div','settings'))
  header()
  sidebar()
  sync()
}
export function step(n,move) {
  const i=pages.findIndex(p=>p.id===page.id), to=i+n
  if (!pages[to]) return
  if (!move) return openPage(pages[to])
  pages.splice(to,0,...pages.splice(i,1))
  save()
  sidebar()
}
theme()
mobile.onchange=()=>{
  compact()
  solo=null
  if (page) render()
}
compact()
$('aside header').prepend(button(null,PanelLeft,'Toggle sidebar',collapse))
button($('footer'),SquareCheckBig,'Add task',quickTask,'task').append(el(null,'span','','Add task'))
button($('footer'),Settings,'Settings',configure).append(el(null,'span','','Settings'))
document.addEventListener('click',e=>{
  if (!mobile.matches||side.classList.contains('compact')||side.contains(e.target)||e.target.closest('.title,#toast')||!e.isTrusted) return
  compact()
  e.stopPropagation()
  e.preventDefault()
},true)
let touch
document.addEventListener('touchstart',e=>{
  touch=null
  if (!mobile.matches||!page||e.touches.length>1) return
  for (let n=e.target;n&&n!==document.body;n=n.parentElement) {
    if (n.matches('.whiteboard,input,.calendar[data-zoom=month]')||n.scrollWidth>n.clientWidth+1&&/auto|scroll/.test(getComputedStyle(n).overflowX)) return
  }
  touch={x:e.touches[0].clientX,y:e.touches[0].clientY,t:e.timeStamp}
},{passive:true})
document.addEventListener('touchmove',e=>{
  if (touch&&e.cancelable&&Math.abs(e.touches[0].clientX-touch.x)>Math.abs(e.touches[0].clientY-touch.y)*2) e.preventDefault()
},{passive:false})
document.addEventListener('touchend',e=>{
  if (!touch) return
  const dx=e.changedTouches[0].clientX-touch.x, dy=e.changedTouches[0].clientY-touch.y
  if (Math.abs(dx)<60||Math.abs(dx)<Math.abs(dy)*2||e.timeStamp-touch.t>600||!getSelection().isCollapsed) return
  if (!side.classList.contains('compact')) return dx<0&&compact()
  const tabs=[...new Set([...page.modes,...shown(),'Calendar'])], next=tabs[tabs.indexOf(shown()[0])-Math.sign(dx)]
  if (next&&!configuring) openPage(page,next)
  else if (dx>0) side.classList.remove('compact')
})
const screen=window.visualViewport
screen.onresize=()=>{
  document.body.style.height=mobile.matches&&screen.scale<1.01?screen.height+'px':''
  scrollTo(0,0)
}
document.addEventListener('keydown',e=>{
  if (!page||e.isComposing) return
  const mod=(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey, arrow=e.altKey&&!e.ctrlKey&&{ArrowUp:-1,ArrowDown:1}[e.key]
  const act=mod&&e.key.toLowerCase()==='k'?search:mod&&(e.key==='\\'||e.code==='Backslash')?collapse:mod&&e.key==='.'?quickTask
    :arrow?()=>step(arrow,e.shiftKey):e.key==='F2'&&!configuring?()=>rename(title,page,write)
    :e.key==='Escape'&&configuring&&!e.target.closest('aside,.quick')?()=>openPage(page):null
  if (!act) return
  e.preventDefault()
  e.stopPropagation()
  act()
},true)
Store.init().then(()=>{
  load()
  theme()
  compact()
  $('#loading').hidden=true
  side.hidden=main.hidden=false
  render()
  const later=debounce(refresh,160)
  let seen
  Store.onChange(ev=>{
    later()
    const doc=page.id+Store.getDoc(page.id), same=doc===seen
    seen=doc
    if (!ev.remote) return
    if (same&&ev.type==='page'&&ev.id===page.id&&!configuring) {
      for (const pane of [...panes.children]) pane.lastChild?.sync?pane.lastChild.sync():['Tracker','Projects'].includes(pane.dataset.mode)&&close(pane)
      return arrive()
    }
    if (ev.type==='overview') theme()
    if (ev.pagesChanged) load()
    if (ev.pagesChanged||!configuring&&(ev.id===page.id||ev.type==='cal'&&document.querySelector('[id^="day-'+ev.id+'-"]'))) render()
  })
  Store.join().then(p=>{
    if (!p) return
    let item=pages.find(other=>other.id===p.id)
    if (!item) {
      while (pages.some(other=>other.name.toLowerCase()===p.name.toLowerCase())) p.name+=' (shared)'
      pages.push(item=p)
      save()
    }
    openPage(item)
  })
  addEventListener('pagehide',()=>{ removal(); Store.flushAll() })
  setInterval(()=>{
    refresh()
    const now=keyFor(today())
    for (const n of document.querySelectorAll('article,.day')) n.classList.toggle('now',(n.dataset.iso||n.id.slice(4))===now)
  },60000)
})
