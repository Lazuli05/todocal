import { Plus, Search, Users, Ellipsis, Pencil, Link, CopyPlus, Trash2, CalendarDays, Download } from 'lucide'
import { $, el, button, field, sortable, download, flash, mobile } from './ui'
import { views, pages, page, configuring, save, compact, openPage, toggle, arrange, write, heading } from './app'
import { markdown } from './editor'
import { openDate } from './calendar'

const nav=$('nav'), side=$('aside'), found=el(null,'div','found')
const box=el(null,'label','search')
nav.before(box,found)
box.append(button(null,Search,'Search',()=>search()))
const query=field(box,'text','',find)
query.placeholder='Search'
query.enterKeyHint='go'
query.setAttribute('aria-label','Search pages and notes')
el(box,'kbd','','Ctrl K')
found.hidden=true
let open, lines=[], doomed, drawn

export const unique=(name,p)=>{
  const taken=n=>pages.some(o=>o.id!==p?.id&&o.name.toLowerCase()===n.toLowerCase())
  let next=name
  for (let i=2;taken(next);i++) next=name+' '+i
  return next
}
export function rename(host,p,after) {
  if (host.hidden) return
  const input=el(null,'input','rename')
  const finish=keep=>{
    input.onblur=null
    input.remove()
    host.hidden=false
    const target=pages.find(o=>o.id===p.id), name=input.value.trim()
    if (keep&&target&&name&&name!==target.name) {
      target.name=unique(name,target)
      save()
      heading()
    }
    sidebar()
  }
  input.value=p.name
  input.maxLength=80
  input.spellcheck=false
  input.enterKeyHint='done'
  input.setAttribute('aria-label','Page name')
  input.onblur=()=>finish(true)
  input.onkeydown=e=>{
    if (e.isComposing||!['Enter','Escape'].includes(e.key)) return
    e.preventDefault()
    finish(e.key==='Enter')
    if (e.key==='Enter') after?.()
  }
  host.hidden=true
  host.before(input)
  input.focus()
  input.select()
}
export function addPage(name,modes,{doc='',board=[],split}={},at=pages.length) {
  if (pages.length>199) return toast('200 pages is the limit. Delete one first.',true)
  const p={id:uid(),name:unique(name),modes,...split&&{split}}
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
  if (!doomed) return
  clearTimeout(doomed.timer)
  if (!Store.getPages().some(p=>p.id===doomed.id)) Store.deletePage(doomed.id)
  doomed=null
}
function remove(p) {
  removal()
  const i=pages.findIndex(o=>o.id===p.id), spare=pages.length===1&&{id:uid(),name:'Notes',modes:['Doc','Calendar']}
  if (i<0) return
  pages.splice(i,1)
  if (spare) pages.push(spare)
  save()
  p.id===page.id?openPage(pages[Math.min(i,pages.length-1)]):sidebar()
  doomed={id:p.id,timer:setTimeout(removal,9000)}
  toast((Store.isGuest(p.id)?'Removed “':'Deleted “')+p.name+'”',false,8000,'Undo',()=>{
    if (doomed?.id!==p.id) return
    clearTimeout(doomed.timer)
    doomed=null
    const extra=pages.findIndex(o=>o.id===spare.id&&!Store.getDoc(o.id))
    if (extra>=0) pages.splice(extra,1)
    pages.splice(i,0,p)
    save()
    openPage(p)
  })
}
function share(p) {
  const link=Store.share(p)
  navigator.clipboard.writeText(link).then(()=>toast('Link copied. Anyone who opens it and signs in can edit this page.'),()=>toast(link,false,0))
}
function actions(row,{id}) {
  const list=el(row,'div','rowActions'), guest=Store.isGuest(id), now=()=>pages.find(o=>o.id===id), p=now()
  if (mobile.matches) {
    const strip=el(list,'div','toggles')
    for (const m of arrange(p)) button(strip,views[m].icon,m,()=>toggle(now(),m)).setAttribute('aria-pressed',p.modes.includes(m))
  }
  const act=(icon,title,text,click,cls)=>button(list,icon,title,()=>{ open=null; sidebar(); click() },cls).append(text)
  act(Pencil,'Rename page','Rename',()=>edit(p.id))
  if (Store.pageState(p.id)==='ready') {
    act(Link,'Copy share link','Share',()=>share(now()))
    act(CopyPlus,'Duplicate page','Duplicate',()=>{
      const p=now(), copy=addPage(p.name,[...p.modes],{...Store.exportAll().pages[p.id],split:p.split},pages.findIndex(o=>o.id===p.id)+1)
      if (!copy) return
      save()
      openPage(copy)
    })
  }
  if (Store.getDoc(id)) act(Download,'Export as Markdown','Export',()=>download(now().name+'.md','text/markdown',markdown(Store.getDoc(id))))
  act(Trash2,guest?'Remove page':'Delete page',guest?'Remove':'Delete',()=>remove(now()),'danger')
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
  const now=JSON.stringify([open,mobile.matches,pages.map(p=>[p.id,p.modes,Store.pageState(p.id)])])
  if (now!==drawn) draw()
  drawn=now
  for (const p of pages) {
    const row=nav.querySelector('[data-id="'+p.id+'"]'), link=row.querySelector('.page')
    row.classList.toggle('current',p.id===page.id&&!configuring)
    link.title=link.ariaLabel=link.lastChild.textContent=p.name
  }
}
function draw() {
  nav.replaceChildren()
  for (const p of pages) {
    const row=el(nav,'div','sort')
    row.dataset.id=p.id
    el(button(row,Store.isGuest(p.id)?Users:views[p.modes[0]].icon,'',()=>openPage(pages.find(o=>o.id===p.id)),'page'),'span')
    button(row,Ellipsis,'Page actions',()=>expand(p.id),'more').setAttribute('aria-expanded',open===p.id)
    if (open===p.id) actions(row,p)
  }
  button(nav,Plus,'New page',create,'add').append(el(null,'span','','New page'))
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
  const t=el(null,'template')
  t.innerHTML=html
  const blocks=[...t.content.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre,div,figcaption')].filter(n=>!n.querySelector('p,div,h1,h2,h3,h4,h5,h6,pre'))
  for (const n of blocks.length?blocks:[t.content]) if (n.textContent.trim()) lines.push({...at,text:n.textContent.trim()})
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
      for (const k of ['html','text','caption','title','name','notes']) {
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
function reveal({p,mode,id,date,text}) {
  if (date) openDate(date)
  else openPage(pages.find(o=>o.id===p.id),mode)
  const find=()=>id&&(document.getElementById('box-'+id)||$('[data-mode="'+mode+'"] [data-id="'+id+'"]'))
  find()?.querySelector('[aria-expanded=false]')?.click()
  const item=find(), root=date?document.getElementById('day-'+date):item||$('section[data-mode="'+mode+'"]')
  item?.reveal?.()
  item?.closest('details')?.setAttribute('open','')
  let line=[...root?.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre,figcaption,td,button,span')||[]].find(n=>n.textContent.trim()===text)
  if (line?.closest('[data-checked=true]')) document.documentElement.classList.remove('hideDone')
  while (line?.matches('.folded')) line=line.previousElementSibling
  flash(line||item)
}
