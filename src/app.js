import { createElement, PanelLeft, Settings, Plus, FileText, CalendarDays, PanelsTopLeft, CalendarCheck2, Layers, Trash2, Maximize2, Minimize2, ArrowLeftRight, Users, Link } from 'lucide'
import { $, el, button, drag, field, dialog, mobile } from './ui'
import { edit, toolbar, dispose } from './editor'
import { board } from './board'
import { calendar, quickTask } from './calendar'
import { tracker } from './tracker'
import { projects } from './projects'
import { refresh } from './dates'
import { theme, settings } from './settings'

const views = {
  Doc:{icon:FileText,mount(body,tools) {
    toolbar(tools)
    body.dataset.key=page.id
    edit(body,Store.getDoc(page.id),html=>Store.setDoc(page.id,html))
    body.scrollTop=Number(Local.get(page.id+':scroll'))||0
  }},
  Calendar:{icon:CalendarDays,shared:true,mount(body,tools) {
    toolbar(tools)
    tools.before(el(null,'div','calendarZoom'))
    calendar(body)
  }},
  Whiteboard:{icon:PanelsTopLeft,mount:(body,tools)=>board(body,tools,page.id)},
  Tracker:{icon:CalendarCheck2,mount:(body,tools)=>tracker(body,tools,page.id)},
  Projects:{icon:Layers,mount:(body,tools)=>projects(body,tools,page.id)}
}
const main = $('main'), side = $('aside'), nav = $('nav')
const dock=el(document.body,'div','dock')
let phoneMode
export let pages, page
let solo, temporary, moving
const save = () => Store.setPages(pages)
const compact=()=>side.classList.toggle('compact',mobile.matches||String(Store.getPref('collapsed'))==='true')
function load() {
  moving=null
  pages = Store.getPages().map(p=>({...p}))
  if (!pages.length) {
    pages = [{id:'planner',name:'Notes',modes:['Doc','Calendar']},{id:'vision-default',name:'Vision Board',modes:['Whiteboard']}]
    Store.seedPages(pages)
  }
  for (const p of pages) p.modes ??= ['Doc']
  page = pages.find(p=>p.id===(page?.id||Local.get('active'))) || pages[0]
}
function sidebar() {
  nav.replaceChildren()
  for (const p of pages) {
    const row = el(nav,'div',p===page?'current':'')
    const link = button(row,Store.isGuest(p.id)?Users:views[p.modes[0]].icon,p.name,()=>openPage(p),'page')
    el(link,'span','',p.name)
    button(row,'•••','Page settings',()=>configure(p),'more')
    row.draggable = true
    row.ondragstart = e => { moving=p; e.dataTransfer.setData('text/plain',p.name) }
    row.ondragover = e => { if (moving) e.preventDefault() }
    row.ondragend = () => moving=null
    row.ondrop = e => {
      if (!moving) return
      e.preventDefault()
      const i = pages.indexOf(p)
      pages.splice(pages.indexOf(moving),1)
      pages.splice(i,0,moving)
      moving=null
      save()
      sidebar()
    }
  }
  button(nav,Plus,'New page',()=>configure(),'add').append(el(null,'span','','New page'))
}
function configure(p) {
  const d = dialog(p?'Page settings':'New page')
  const form = el(d,'form')
  const name = field(form,'text',p?.name||'',()=>name.setCustomValidity(''))
  name.placeholder = 'Page name'
  name.required = true
  name.maxLength = 80
  name.select()
  el(form,'p','muted','Choose one or two views. The calendar is shared across pages.')
  const modes = [...(p?.modes||['Doc'])]
  const choices = el(form,'div','choices')
  function draw() {
    choices.replaceChildren()
    for (const m in views) {
      const active = modes.includes(m)
      const b = button(choices,views[m].icon,m,()=>{
        if (active) modes.splice(modes.indexOf(m),1)
        else modes.push(m)
        draw()
      },active?'active':'')
      b.append(m)
      b.disabled = active ? modes.length===1 : modes.length===2
    }
    if (modes.length===2) button(choices,ArrowLeftRight,'Swap sides',()=>{ modes.reverse(); draw() }).append(modes.join('  /  '))
  }
  draw()
  const actions = el(form,'div','actions')
  const guest = p&&Store.isGuest(p.id)
  if (p) button(actions,Trash2,guest?'Remove page':'Delete page',async()=>{
    d.close()
    if (!await (guest?askConfirm('Remove “'+p.name+'” from your pages? The owner keeps it, and the share link adds it back.','Remove'):askConfirm('Delete “'+p.name+'” and its document and whiteboard? Shared calendar entries will stay.'))) return
    pages = pages.filter(other=>other.id!==p.id)
    Store.deletePage(p.id)
    if (!pages.length) pages.push({id:uid(),name:'Notes',modes:['Doc','Calendar']})
    save()
    openPage(page.id===p.id?pages[0]:page)
  },'danger').append(guest?'Remove':'Delete')
  if (p&&Store.pageState(p.id)==='ready') button(actions,Link,'Copy share link',()=>{
    d.close()
    const link = Store.share(p)
    navigator.clipboard.writeText(link).then(()=>toast('Link copied. Anyone who opens it and signs in can edit this page.'),()=>toast(link,false,0))
  }).append('Share')
  el(actions,'button','primary',p?'Save':'Create page')
  form.onsubmit = e => {
    e.preventDefault()
    if (!name.value.trim()||pages.some(other=>other.id!==p?.id&&other.name.toLowerCase()===name.value.trim().toLowerCase())) {
      name.setCustomValidity('Choose a unique page name.')
      return name.reportValidity()
    }
    const item = pages.find(other=>other.id===p?.id) || {id:p?.id||uid()}
    if (!pages.includes(item)) pages.push(item)
    Object.assign(item,{name:name.value.trim(),modes})
    d.close()
    save()
    openPage(item)
  }
}
export function openPage(p,mode) {
  if (!p) return toast('That page was deleted.')
  if (mobile.matches) side.classList.add('compact')
  page=p
  phoneMode=mode||p.modes[0]
  temporary=mode && !p.modes.includes(mode) ? mode : null
  solo=null
  Local.set('active',p.id)
  render()
}
export function showMode(mode) {
  phoneMode=mode
  for (const pane of main.querySelectorAll('section')) pane.classList.toggle('visible',pane.dataset.mode===mode)
  for (const b of dock.children) if (b.dataset.mode) b.setAttribute('aria-pressed',b.dataset.mode===mode)
}
function render() {
  const previous=main.querySelector('.doc')
  if (previous?.clientHeight) Local.set(previous.dataset.key+':scroll',previous.scrollTop)
  solo=null
  dispose(main)
  main.replaceChildren()
  sidebar()
  const modes = mobile.matches?[...new Set([...page.modes,temporary,'Calendar'].filter(Boolean))]:temporary?[temporary]:page.modes
  dock.replaceChildren()
  main.classList.toggle('split',!mobile.matches&&modes.length===2)
  const ratio = v=>main.style.setProperty('--split',v+'%')
  ratio(page.split||50)
  for (const [i,m] of modes.entries()) {
    if (i&&!mobile.matches) {
      const divider=el(main,'div','divider')
      divider.title='Drag to resize · double-click to reset'
      divider.ondblclick=()=>{ ratio(page.split=50); save() }
      divider.onpointerdown=e=>{
        const rect=main.getBoundingClientRect()
        drag(e,dx=>{
          const portion=(e.clientX+dx-rect.left)/rect.width
          ratio(page.split=clamp(portion*100,18,82))
        },save)
      }
    }
    const pane=el(main,'section')
    pane.dataset.mode=m
    const bar=el(pane,'header')
    const title=button(bar,views[m].icon,'Page settings',()=>configure(page),'title')
    el(title,'span','',m==='Doc'?page.name:m)
    const tools=el(bar,'div','tools')
    if (mobile.matches) {
      const b=button(dock,views[m].icon,m,()=>showMode(m))
      b.dataset.mode=m
      b.append(m)
    } else if (page.modes.length===2||temporary) {
      const expand=button(bar,temporary?Minimize2:Maximize2,temporary?'Restore layout':'Expand '+m,()=>{
        if (temporary) return openPage(page)
        solo=solo?null:m
        for (const child of main.children) child.hidden=!!solo&&child!==pane
        main.classList.toggle('split',!solo)
        const title=solo?'Restore layout':'Expand '+m
        expand.title=title
        expand.setAttribute('aria-label',title)
        expand.replaceChildren(createElement(solo?Minimize2:Maximize2))
      })
    }
    const body=el(pane,'div',m.toLowerCase())
    const state=views[m].shared?'ready':Store.pageState(page.id)
    if (state==='ready') views[m].mount(body,tools)
    else el(body,'p','notice muted',state==='loading'?'Loading…':'This shared page is no longer available.')
  }
  if (mobile.matches) {
    button(dock,Plus,'Add task',quickTask,'active').append('Task')
    showMode(modes.includes(phoneMode)?phoneMode:modes[0])
  }
  refresh()
}
theme()
mobile.onchange=()=>{
  compact()
  if (page) render()
}
compact()
$('aside header').prepend(button(null,PanelLeft,'Toggle sidebar',()=>{
  side.classList.toggle('compact')
  if (!mobile.matches) Store.setPref('collapsed',side.classList.contains('compact'))
}))
main.addEventListener('click',e=>{
  if (!mobile.matches||side.classList.contains('compact')) return
  side.classList.add('compact')
  e.stopPropagation()
},true)
button($('footer'),Settings,'Settings',settings).append(el(null,'span','','Settings'))
Store.init().then(()=>{
  load()
  theme()
  compact()
  $('#loading').hidden=true
  side.hidden=main.hidden=false
  render()
  const later=debounce(refresh,160)
  let shown
  Store.onChange(ev=>{
    later()
    const doc=page.id+Store.getDoc(page.id), same=doc===shown
    shown=doc
    if (!ev.remote) return
    if (same&&ev.type==='page'&&ev.id===page.id&&main.querySelector('.whiteboard')?.sync) return main.querySelector('.whiteboard').sync()
    if (ev.type==='overview') theme()
    if (ev.pagesChanged) load()
    if (ev.pagesChanged||ev.id===page.id||ev.type==='cal'&&document.querySelector('[id^="day-'+ev.id+'-"]')) render()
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
  setInterval(()=>{
    refresh()
    const now=keyFor(today())
    for (const n of document.querySelectorAll('article,.day')) n.classList.toggle('now',(n.dataset.iso||n.id.slice(4))===now)
  },60000)
})
