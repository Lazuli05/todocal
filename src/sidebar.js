import { Plus, Search, Users, Ellipsis, Pencil, Link, CopyPlus, Trash2, CalendarDays, Download, Printer, Undo2 } from 'lucide'
import { $, el, template, button, field, sortable, download, mobile, rename as retitle } from './ui'
import { views, pages, page, configuring, save, compact, openPage, toggle, filled, write, heading } from './app'
import { markdown } from './editor'
import { print } from './print'
import { plain, reveal, counter } from './dates'

const nav=$('nav'), side=$('aside'), found=el(null,'div','found'), gone=el(null,'div','gone')
const box=el(null,'label','search')
nav.before(box,found)
nav.after(gone)
gone.role='status'
box.append(button(null,Search,'Search',()=>search()))
const query=field(box,'text','',find,'Search pages and notes')
query.placeholder='Search'
query.enterKeyHint='go'
el(box,'kbd','','Ctrl K')
found.hidden=true
let open, lines=[], doomed=[], timer, drawn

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

function read(html,at) {
  const {content}=template(html), count=counter(), blocks=[...content.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre,div,figcaption')].filter(n=>!n.querySelector('p,div,h1,h2,h3,h4,h5,h6,pre'))
  for (const n of blocks.length?blocks:[content]) if (n.textContent.trim()) lines.push({...at,text:n.textContent.trim(),plain:plain(n),nth:count(plain(n))})
}
export function search() {
  side.classList.remove('compact')
  query.focus()
  query.select()
}
query.onfocus=()=>{
  lines=[]
  for (const p of pages) {
    read(Store.getDoc(p.id),{p,mode:'Doc'})
    for (const mode in views) for (const item of mode==='Doc'?[]:Store.getItems(p.id,mode)) {
      for (const k of ['html','text','caption','name']) {
        if (typeof item[k]==='string'&&!(k==='text'&&item.html!=null)) read(k==='html'?item[k]:textToHtml(item[k]),{p,mode,id:item.id})
      }
    }
  }
  for (const date of Store.dayKeys().sort().reverse()) read(Store.getDay(date),{date})
  if (query.value) find(query.value)
}
Store.onChange(()=>query===document.activeElement&&query.value&&query.onfocus())
function leave() {
  query.value=''
  lines=[]
  find('')
  compact()
}
query.onblur=()=>{ if (!query.value) leave() }
function find(text) {
  const words=text.toLowerCase().split(/\s+/).filter(Boolean), hit=s=>words.every(w=>s.toLowerCase().includes(w))
  found.hidden=!words.length
  nav.hidden=!!words.length
  found.replaceChildren()
  if (!words.length) return
  const result=(icon,label,source,go)=>{
    const b=button(found,icon,label,()=>{ leave(); go() }), body=el(b,'span')
    const at=label.toLowerCase().indexOf(words[0]), from=at>28?at-20:0
    body.append(from?'…':'',label.slice(from,at),el(null,'mark','',label.slice(at,at+words[0].length)),label.slice(at+words[0].length,from+160))
    if (source) el(b,'small','',source)
  }
  for (const p of pages) if (hit(p.name)) result(views[p.modes[0]].icon,p.name,'',()=>openPage(p))
  for (const l of lines.filter(l=>hit(l.text)).slice(0,60)) result(l.date?CalendarDays:views[l.mode].icon,l.text,l.date?fmtDay(l.date):l.p.name,()=>reveal(l))
  if (!found.children.length) el(found,'p','notice muted','Nothing found')
  found.firstChild.classList.add('active')
}
query.onkeydown=e=>{
  const active=found.querySelector('.active'), move={ArrowDown:'nextElementSibling',ArrowUp:'previousElementSibling'}[e.key]
  if (e.isComposing) return
  if (e.key==='Escape') { leave(); query.blur() }
  else if (e.key==='Enter') active?.click()
  else if (move) {
    const next=active?.[move]
    if (next) {
      active.classList.remove('active')
      next.classList.add('active')
      next.scrollIntoView({block:'nearest'})
    }
  } else return
  e.preventDefault()
}
