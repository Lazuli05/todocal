import { Plus, Users, Ellipsis, Pencil, Link, CopyPlus, Trash2, Download, Printer, Undo2 } from 'lucide'
import { $, el, button, sortable, download, mobile, rename as retitle } from './ui'
import { views, pages, page, configuring, save, openPage, toggle, filled, write, heading } from './app'
import { markdown } from './editor'
import { print } from './print'

const nav=$('nav'), side=$('aside'), gone=el(null,'div','gone')
nav.after(gone)
gone.role='status'
let open, doomed=[], timer, drawn

export const unique=(name,p)=>{
  const taken=n=>pages.some(o=>o.id!==p?.id&&o.name.toLowerCase()===n.toLowerCase())
  let next=name
  for (let i=2;taken(next);i++) next=name+' '+i
  return next
}
export function rename(host,p,after) {
  if (host.hidden) return
  const form=retitle(host,p.name,name=>{
    const target=pages.find(o=>o.id===p.id)
    if (!target) return
    target.name=unique(name,target)
    save()
    heading()
  },null,key=>{
    sidebar()
    if (key==='Enter') after?.()
  })
  Object.assign(form.firstChild,{maxLength:80,ariaLabel:'Page name'})
}
export const full=()=>pages.length+doomed.length>199&&(toast('200 pages is the limit. Delete one first.',true),true)
export function addPage(name,modes,{doc='',board=[],split,split2}={},at=pages.length) {
  if (full()) return
  const p={id:uid(),name:unique(name),modes,split,split2}
  Store.setDoc(p.id,doc)
  for (const view of new Set(board.map(i=>i.view||'Whiteboard'))) Store.setItems(p.id,board.filter(i=>(i.view||'Whiteboard')===view),view)
  pages.splice(at,0,p)
  return p
}
function create() {
  const p=addPage('Untitled',['Doc'])
  if (!p) return
  save()
  openPage(p)
  rename($('.title'),p,write)
}
export function removal() {
  for (const {p} of forget()) if (!pages.some(o=>o.id===p.id)) Store.deletePage(p.id)
}
function forget() {
  const all=doomed
  clearTimeout(timer)
  doomed=[]
  gone.replaceChildren()
  return all
}
function restore() {
  const all=forget().reverse()
  Local.set('doomed','[]')
  for (const {p,i,spare} of all) {
    const extra=pages.findIndex(o=>o.id===spare.id&&!filled(o.id).length)
    if (extra>=0) pages.splice(extra,1)
    if (!pages.some(o=>o.id===p.id)) pages.splice(i,0,p)
  }
  save()
  openPage(pages.find(o=>o.id===all[0].p.id))
}
function remove(p) {
  const i=pages.findIndex(o=>o.id===p.id), spare=pages.length===1&&{id:uid(),name:'Notes',modes:['Doc','Calendar']}
  if (i<0) return
  pages.splice(i,1)
  if (spare) pages.push(spare)
  save()
  p.id===page.id?openPage(pages[Math.min(i,pages.length-1)]):sidebar()
  if (mobile.matches) side.classList.remove('compact')
  doomed.push({p,i,spare})
  Local.set('doomed',JSON.stringify(doomed.map(({p})=>p.id)))
  clearTimeout(timer)
  timer=setTimeout(removal,9000)
  gone.replaceChildren(el(null,'span','',doomed.length>1?doomed.length+' pages deleted':(Store.isGuest(p.id)?'Removed “':'Deleted “')+p.name+'”'))
  button(gone,Undo2,'Undo delete',restore).append(el(null,'span','','Undo'))
}
function share(p) {
  const link=Store.share(p)
  navigator.clipboard.writeText(link).then(()=>toast('Link copied. Anyone who opens it and signs in can edit this page.'),()=>toast(link,false,0))
}
function exports(act,now) {
  const {id}=now()
  if (!Store.getDoc(id)) return
  act(Printer,'Export as PDF','PDF',()=>print(now().name,Store.getDoc(id)))
  act(Download,'Export as Markdown','Markdown',()=>download(now().name+'.md','text/markdown',markdown(Store.getDoc(id))))
}
function erase(act,now) {
  const word=Store.isGuest(now().id)?'Remove':'Delete'
  act(Trash2,word+' page',word,()=>remove(now()),'danger')
}
export function pageMenu(box,host) {
  const act=(icon,title,text,click,cls)=>button(box,icon,title,()=>{ box.hidePopover(); click() },cls).append(text)
  act(Pencil,'Rename page','Rename',()=>rename(host,page,write))
  exports(act,()=>page)
  erase(act,()=>page)
}
function actions(row,{id}) {
  const list=el(row,'div','rowActions'), now=()=>pages.find(o=>o.id===id), p=now()
  if (mobile.matches) {
    const strip=el(list,'div','toggles')
    for (const m in views) button(strip,views[m].icon,m,()=>toggle(now(),m)).setAttribute('aria-pressed',p.modes.includes(m))
  }
  const act=(icon,title,text,click,cls)=>button(list,icon,title,()=>{ open=null; sidebar(); click() },cls).append(text)
  act(Pencil,'Rename page','Rename',()=>edit(p.id))
  if (Store.pageState(p.id)==='ready') {
    act(Link,'Copy share link','Share',()=>share(now()))
    act(CopyPlus,'Duplicate page','Duplicate',()=>{
      const p=now(), copy=addPage(p.name,[...p.modes],{...Store.exportAll().pages[p.id],split:p.split,split2:p.split2},pages.findIndex(o=>o.id===p.id)+1)
      if (!copy) return
      save()
      openPage(copy)
    })
  }
  exports(act,now)
  erase(act,now)
}
const edit=id=>rename(nav.querySelector('[data-id="'+id+'"] .page'),pages.find(p=>p.id===id))
const expand=id=>{
  open=open===id?null:id
  if (open) side.classList.remove('compact')
  sidebar()
  nav.querySelector('.rowActions')?.scrollIntoView({block:'nearest'})
}
export function sidebar() {
  side.querySelector('[title=Settings]').classList.toggle('active',!!configuring)
  if (nav.querySelector('.rename')) return
  const now=JSON.stringify([open,mobile.matches,pages.map(p=>[p.id,p.modes,Store.pageState(p.id),Store.isShared(p.id)])])
  if (now!==drawn) draw()
  drawn=now
  for (const p of pages) {
    const row=nav.querySelector('[data-id="'+p.id+'"]'), link=row.querySelector('.page')
    row.classList.toggle('current',p.id===page.id&&!configuring)
    link.title=link.ariaLabel=p.name
    link.lastChild.textContent=p.name
  }
}
function draw() {
  const at=nav.contains(document.activeElement)&&document.activeElement, id=at&&at.closest('[data-id]')?.dataset.id
  nav.replaceChildren()
  for (const p of pages) {
    const row=el(nav,'div','sort')
    row.dataset.id=p.id
    el(button(row,Store.isShared(p.id)?Users:views[p.modes[0]].icon,'',()=>openPage(pages.find(o=>o.id===p.id)),'page'),'span')
    button(row,Ellipsis,'Page actions',()=>expand(p.id),'more').setAttribute('aria-expanded',open===p.id)
    if (open===p.id) actions(row,p)
  }
  button(nav,Plus,'New page',create,'add').append(el(null,'span','','New page'))
  if (at) (nav.querySelector('[data-id="'+id+'"] .'+at.classList[0])||nav.lastChild).focus({preventScroll:true})
}
sortable(nav,'y',(from,to)=>{
  pages.splice(to,0,...pages.splice(from,1))
  save()
  sidebar()
},row=>expand(row.dataset.id))
nav.oncontextmenu=e=>{
  const row=e.target.closest('[data-id]')
  if (!row||e.target.matches('input')) return
  e.preventDefault()
  if (e.pointerType!=='touch') expand(row.dataset.id)
}
nav.ondblclick=e=>{
  const row=e.target.closest('.page')?.closest('[data-id]')
  if (row&&!side.classList.contains('compact')&&!mobile.matches) edit(row.dataset.id)
}
