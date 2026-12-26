import { Node, InputRule } from '@tiptap/core'
import { pages, page, openPage } from './app'
import { openDate } from './calendar'
import { legacy } from './editor'
import { Selection, TextSelection } from '@tiptap/pm/state'
import { DOMParser } from '@tiptap/pm/model'
import { $, json, el, button, field, flash } from './ui'
import { starts } from './suggest'

const week=['sunday','monday','tuesday','wednesday','thursday','friday','saturday']
const weekday=word=>week.findIndex(d=>word===d||word===d.slice(0,3))
const near=(date,i,way)=>addDays(date,way*((way*(i-date.getDay())+7)%7))
function day(word) {
  if (/^\d{4}-\d\d-\d\d$/.test(word)) return isDay(word) ? parseKey(word) : null
  if (['today','day','tomorrow','yesterday'].includes(word)) return addDays(today(),word==='tomorrow'?1:word==='yesterday'?-1:0)
  const i=weekday(word)
  if (i>=0) return near(today(),i,1)
}
const part='(\\d{4}-\\d{2}-\\d{2}|[a-z]+)'
export const pattern=new RegExp('(?<![\\w@])(@@|@!|@)'+part+'(?:-'+part+')?\\s$','i')
export function token([,prefix,a,b]) {
  const from=weekday(a.toLowerCase()), end=day((b||a).toLowerCase())
  const start=end&&b&&from>=0&&!/\d/.test(b)?near(end,from,-1):day(a.toLowerCase())
  if (start&&end>=start) return {kind:prefix,date:keyFor(start),until:keyFor(end)}
}
export function choose(editor) {
  editor.chain().focus().command(({tr})=>{
    if (!(tr.selection instanceof TextSelection)) tr.setSelection(TextSelection.near(tr.selection.$to))
    const {$from,from,to}=tr.selection
    tr.insertText(/[\w@]/.test($from.nodeBefore?.text?.at(-1)||'')?' @':'@',from,to)
    return true
  }).run()
}
const chip=attrs=>c=>c.insertContent([{type:'reference',attrs},{type:'text',text:' '}])
const link=attrs=>({name:label(attrs),run:chip(attrs)})
const targets=q=>pages.filter(p=>starts(p.name,q)).map(p=>link({kind:'page',target:p.id}))
const words=['today','tomorrow','monday','tuesday','wednesday','thursday','friday','saturday','sunday','yesterday']
function upcoming(q) {
  if (!/^\d+(-\d+){0,2}$/.test(q)) return
  const now=today(), parts=q.split('-').map(Number)
  const [y,m,d]=parts[0]>999?[parts[0],parts[1]||1,parts[2]||1]:[null,parts.length>1?parts[0]:null,parts.at(-1)]
  let date=new Date(y??now.getFullYear(),(m??now.getMonth()+1)-1,d)
  if (!y&&date<now) date=new Date(now.getFullYear()+(m?1:0),m?m-1:now.getMonth()+1,d)
  if (date.getDate()===d&&(!m||date.getMonth()===m-1)) return keyFor(date)
}
export const dates={find:/(?<![\w@])(@@|@!|@)([\w-]*)$/,items([,kind,text]) {
  const q=text.toLowerCase(), next=upcoming(q), typed=pattern.exec(kind+q+' ')
  const out=words.filter(w=>w.startsWith(q)).map(w=>{
    const date=keyFor(day(w))
    return {name:w[0].toUpperCase()+w.slice(1),hint:fmtDay(date),run:chip({kind,date,until:date})}
  })
  const exact=!out.length&&(typed&&token(typed)||next&&{kind,date:next,until:next})
  if (exact) out.push({...link(exact),name:fmtDay(exact.date)+(exact.until>exact.date?' – '+fmtDay(exact.until):''),hint:relDay(exact.date)})
  if (kind!=='@') return out
  const more=[['Countdown','@!'],['Live list','@@']].filter(([name])=>starts(name,q)).map(([name,hint])=>({name,hint,run:c=>c.insertContent(hint)}))
  out.splice(q?out.length:2,0,...more)
  return [...out,...targets(q)]
}}
export const links={find:/(?<!\S)<(|[^<>\s][^<>]*)$/,items:([,q])=>targets(q.toLowerCase())}
const http=/^https?:\/\//i
export function web(text) {
  const [,address,name]=text.trim().match(/^(\S+?)(?:\((.+)\))?$/s)||[]
  if (/^(https?:\/\/)?(localhost|([\w-]+\.)+[a-z]{2,})(:\d+)?([/?#]\S*)?$/i.test(address)) return {kind:'url',url:http.test(address)?address:'https://'+address,name:name?.trim()||null}
}
function isDone(block) {
  return !!(block?.closest?.('li')?.matches('.done,[data-checked=true]') || block?.querySelector('s,strike'))
}
function label({kind,target,date,until,time,url,name}) {
  if (kind==='url') return '↗ '+(name||url.replace(http,'').replace(/\/$/,''))
  if (target) return '↗ '+(pages.find(p=>p.id===target)?.name||'Deleted page')
  if (kind==='@!') {
    if (time) {
      const mins=Math.ceil((new Date(date+'T'+time)-Date.now())/60000)
      if (mins>0 && mins<1440) return Math.floor(mins/60)+'h '+mins%60+'m'
    }
    return relDay(date)
  }
  return fmtDay(date)+(until&&until!==date?' – '+fmtDay(until):'')
}
export const Reference=Node.create({
  name:'reference',group:'inline',inline:true,atom:true,
  addAttributes:()=>Object.fromEntries(['kind','date','until','time','target','url','name'].map(k=>[k,{default:null,parseHTML:e=>e.dataset[k]||(k==='kind'?(e.hasAttribute('data-cd')?'@!':'@'):null),renderHTML:a=>a[k]?{['data-'+k]:a[k]}:{}}])),
  parseHTML:()=>[{tag:'span[data-kind]'},{tag:'span[data-dt]'},{tag:'span[data-cd]'}],
  renderHTML:({node,HTMLAttributes})=>['span',HTMLAttributes,label(node.attrs)],
  addInputRules() {
    return [pattern,/<([^<>\n]+)>$/].map((find,i)=>new InputRule({find,handler:({state,range,match})=>{
      const target=i&&pages.find(p=>p.name.toLowerCase()===match[1].trim().toLowerCase())
      const attrs=i?target?{kind:'page',target:target.id}:web(match[1]):token(match)
      if (!attrs) return null
      state.tr.replaceWith(range.from,range.to,[this.type.create(attrs),state.schema.text(' ')])
    }}))
  },
  addNodeView:()=>({node})=>{
    const a=node.attrs, dom=el(null,'span','token')
    dom.contentEditable='false'
    const b=button(dom,label(a),a.url||(a.target?'Open page':fmtDay(a.date)),()=>a.url?http.test(a.url)&&window.open(a.url,'_blank','noopener'):a.target?openPage(pages.find(p=>p.id===a.target)):openDate(a.date),'chip')
    if (a.kind==='@@') references(el(dom,'span','refs query'),a.date,a.until||a.date)
    if (a.kind==='@!') {
      b.update=()=>{
        const text=isDone(dom.closest('p,h1,h2,h3,h4,h5,h6,pre'))?'done':label(a)
        if (b.textContent!==text) b.textContent=text
      }
      queueMicrotask(b.update)
    }
    return {dom,stopEvent:()=>true,ignoreMutation:()=>true}
  }
})

const cache=new Map()
let lines, names, unfolded
const items=root=>[...root.querySelectorAll('li[data-type=taskItem]')]
export function plain(node) {
  const copy=node.cloneNode(true)
  for (const n of copy.querySelectorAll('[data-kind],[data-dt],[data-cd],.token')) n.remove()
  return copy.textContent.trim()
}
export const counter=(seen={})=>key=>(seen[key]=(seen[key]??-1)+1)
function scan(k,raw,p,mode,date) {
  if (!raw) return []
  if (cache.get(k)?.raw===raw) return cache.get(k).rows
  const rows=[]
  function read(html,it) {
    const tpl=el(null,'template')
    tpl.innerHTML=legacy(html)
    const root=tpl.content, stamps=[...root.querySelectorAll('[data-date]')], tasks=items(root), count=counter()
    for (const n of root.querySelectorAll('[data-kind="@@"]')) n.remove()
    for (const n of root.querySelectorAll('[data-target]')) n.textContent=label(n.dataset)
    const blocks=root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,div,pre')
    for (const block of blocks.length?blocks:[root]) {
      if (block.querySelector('p,li,div,h1,h2,h3,pre')) continue
      const chips=[...block.querySelectorAll('[data-date]')], marks=chips.map(n=>[stamps.indexOf(n),n.dataset.date,n.dataset.until||n.dataset.date])
      const dates=marks.map(([,a,b])=>[a,b])
      if (date) dates.push([date,date])
      const key=plain(block), nth=count(key)
      if (!dates.length) continue
      const n=tasks.indexOf(block.closest?.('li'))
      for (const chip of chips) chip.remove()
      const text=block.textContent.trim()
      if (text) rows.push({k,p:p?.id,mode,date,id:it?.id,card:it?.title,dates,marks,text,plain:key,nth,n,checked:n>=0&&tasks[n].dataset.checked==='true',done:!!it?.done||isDone(block)})
    }
  }
  if (!mode||mode==='Doc') read(raw)
  else for (const it of json(raw,[])) {
    if (it.type==='text') read(it.html??textToHtml(it.text),it)
    if (it.type!=='card') continue
    read(it.html||'',it)
    const at=rows.length
    read(escapeHtml(it.title).replace(/@!?(\d{4}-\d\d-\d\d)(?!\d)/g,'<span data-date="$1"></span>'),it)
    for (const row of rows.slice(at)) Object.assign(row,{marks:[],card:null})
  }
  cache.set(k,{raw,rows})
  return rows
}
function index() {
  const out=[], current=pages.map(p=>p.name).join('\n')
  if (names!==current) cache.clear()
  names=current
  for (const p of pages) {
    out.push(...scan('doc:'+p.id,Store.getDoc(p.id),p,'Doc'))
    for (const mode of ['Whiteboard','Projects']) {
      const own=Store.getItems(p.id,mode)
      if (own.length) out.push(...scan(mode+':'+p.id,JSON.stringify(own),p,mode))
    }
  }
  for (const iso of Store.dayKeys()) out.push(...scan('cal:'+iso,Store.getDay(iso),null,null,iso))
  return out
}

function patch(ed,root,quiet) {
  const {doc,schema,tr}=ed.state, next=DOMParser.fromSchema(schema).parse(root,{preserveWhitespace:'full'})
  const from=doc.content.findDiffStart(next.content), end=doc.content.findDiffEnd(next.content)
  if (from===null) return
  const extra=Math.max(0,from-Math.min(end.a,end.b)), to=end.a+extra, {selection}=tr
  tr.replace(from,to,next.slice(from,end.b+extra))
  const seat=$p=>{
    let at
    if ($p.pos>=from&&$p.pos<=to) tr.doc.descendants((node,pos)=>{ if (at==null&&node.isTextblock&&node.eq($p.parent)) at=pos+1+$p.parentOffset })
    return tr.doc.resolve(at??tr.mapping.map($p.pos))
  }
  if (tr.doc.content.size===doc.content.size) tr.setSelection(Selection.fromJSON(tr.doc,selection.toJSON()))
  else if (selection instanceof TextSelection) tr.setSelection(TextSelection.between(seat(selection.$anchor),seat(selection.$head)))
  if (quiet) tr.setMeta('addToHistory',false).setMeta('preventUpdate',true)
  ed.view.dispatch(tr)
}
export function receive(ed,html) {
  const t=el(null,'template')
  t.innerHTML=legacy(html)
  patch(ed,t.content,true)
}
const editor=l=>l.date||l.p===page.id?$(l.date?'[id="day-'+l.date+'"] .editor':l.mode==='Doc'?'.doc[data-key="'+l.p+'"] .editor':l.mode==='Projects'?'.projects [data-id="'+l.id+'"] .editor':'[id="box-'+l.id+'"] .editor')?.editor:null
function source(l) {
  const it=l.id&&Store.getItems(l.p,l.mode).find(i=>i.id===l.id), t=el(null,'template')
  t.innerHTML=legacy(editor(l)?.getHTML()??(l.date?Store.getDay(l.date):l.id?it?.html??textToHtml(it?.text):Store.getDoc(l.p)))
  return t
}
export function rewrite(l,fn) {
  const t=source(l), ed=editor(l)
  fn(t.content)
  if (ed) patch(ed,t.content)
  else if (l.date) Store.setDay(l.date,t.innerHTML)
  else if (!l.id) Store.setDoc(l.p,t.innerHTML)
  else {
    const change={html:t.innerHTML,...l.mode==='Projects'&&{worked:keyFor(today())}}
    Store.setItems(l.p,Store.getItems(l.p,l.mode).map(i=>i.id===l.id?{...i,...change}:i),l.mode)
    const view=$('.'+l.mode.toLowerCase())
    ;(view?.sync||view?.draw)?.()
  }
  refresh()
}
function current(l) {
  const own=index().filter(o=>o.k===l.k&&o.id===l.id&&o.text===l.text)
  return own.find(o=>o.n===l.n&&(l.n>=0||o.nth===l.nth))||own.at(-1)
}
export const taskOn=(iso,n)=>index().find(l=>l.date===iso&&l.n===n)
export const movable=(l,day)=>l.date===day?l.n>=0:l.marks.some(([,a,b])=>a<=day&&b>=day)
function toggle(l) {
  const now=current(l)
  if (now) rewrite(now,root=>{
    const li=items(root)[now.n]
    li.dataset.checked=!l.checked
    li.querySelector('input')?.toggleAttribute('checked',!l.checked)
  })
  refresh()
}
export function append(root,item) {
  let last=root.lastElementChild
  while (last?.matches('p:empty')) last=last.previousElementSibling
  if (last?.matches('ul[data-type=taskList]')) return last.append(item)
  const list=el(null,'ul')
  list.dataset.type='taskList'
  list.append(item)
  last?last.after(list):root.prepend(list)
}
function take(root,n) {
  const li=items(root)[n], list=li.parentNode
  li.remove()
  if (!list.children.length) list.remove()
  return li
}
export function move(l,day,to) {
  const now=current(l), by=daysBetween(parseKey(day),parseKey(to)), own=now?.date===day
  if (!now||!by) return
  const hit=now.marks.map(([,a,b],i)=>a<=day&&b>=day?i:-1).filter(i=>i>=0)
  const slide=(root,row,by)=>{
    const all=root.querySelectorAll('[data-date]')
    for (const {dataset:d} of hit.map(i=>all[row.marks[i]?.[0]]).filter(Boolean)) for (const k of ['date','until']) if (d[k]) d[k]=keyFor(addDays(parseKey(d[k]),by))
    for (const n of all) n.textContent=label(n.dataset)
  }
  const bare=()=>source(now).innerHTML.replace(/(<p><\/p>)+$/,''), before=source(now).innerHTML
  let li
  rewrite(now,root=>{ slide(root,now,by); if (own) li=take(root,now.n) })
  if (own) rewrite({date:to},root=>append(root,li))
  const after=bare()
  return ()=>{
    const row=current(own?{...now,k:'cal:'+to,n:null}:now)
    if (!row) return toast('That task was edited, so it stays where it is.')
    if (own) rewrite(row,root=>{ li=take(root,row.n) })
    const same=bare()===after
    rewrite(now,root=>{
      if (same) root.replaceChildren(document.createRange().createContextualFragment(before))
      else if (own) append(root,li)
      else slide(root,row,-by)
    })
  }
}
export function reschedule(list,to) {
  const undo=list.map(([l,day])=>move(l,day,to)).filter(Boolean)
  if (undo.length) toast('Moved '+(undo.length>1?undo.length+' tasks':'“'+list[0][0].text.slice(0,40)+'”')+' to '+(relDay(to).includes(' ')?fmtDay(to):relDay(to)),false,8000,'Undo',()=>undo.reverse().forEach(back=>back()))
}

export function reveal({p,mode,id,date,text,plain:key,nth=0}) {
  document.querySelectorAll('.shown[data-checked]').forEach(n=>n.classList.remove('shown'))
  if (date) openDate(date)
  else openPage(pages.find(o=>o.id===p?.id),mode)
  const find=()=>date?$('[id="day-'+date+'"]'):id?$(mode==='Projects'?'.projects .details[data-id="'+id+'"]':mode==='Tracker'?'.habit[data-id="'+id+'"]>.name':'[id="box-'+id+'"]'):$('section[data-mode="'+mode+'"]')
  find()?.reveal?.()
  if (mode==='Projects'&&!find()) $('.projects .card[data-id="'+id+'"]')?.click()
  const root=find(), shelf=root?.closest('details')
  if (shelf) shelf.open=true
  const seek=()=>{
    const all=[...root?.querySelectorAll('p,h1,h2,h3,h4,h5,h6,pre,figcaption,button,span')||[]].filter(n=>!n.closest('.refs')&&(key?plain(n)===key:n.textContent.trim()===text)&&!n.parentNode.closest('p,h1,h2,h3,h4,h5,h6,pre'))
    return all[nth]||all[0]
  }
  for (let i=0;i<6;i++) {
    let head=seek()?.closest('.folded')
    while (head?.matches('.folded')) head=head.previousElementSibling
    head?.querySelector('.fold')?.click()
  }
  const line=seek()
  for (let li=line?.closest('li');li;li=li.parentNode.closest('li')) {
    const {domObserver}=li.closest('.editor').editor.view
    domObserver.stop()
    li.classList.add('shown')
    domObserver.start()
  }
  flash(line||id&&root)
}
function paint(root,now,draw) {
  const state=JSON.stringify([names,now])
  if (root.state===state) return
  const stops=()=>[...root.querySelectorAll('input,button,summary,[tabindex]')], at=stops().indexOf(document.activeElement)
  root.state=state
  root.replaceChildren()
  draw()
  if (at>=0) stops()[at]?.focus({preventScroll:true})
}
function entry(root,l,day,prefix='') {
  const p=pages.find(p=>p.id===l.p), from=l.date?fmtDay(l.date):l.card||p?.name||''
  const li=el(root,'li',l.done?'done':'')
  Object.assign(li,{line:l,day})
  if (l.n>=0) {
    li.dataset.checked=l.checked
    const box=field(el(li,'label'),'checkbox','on',()=>toggle(l))
    box.checked=l.checked
    box.ariaLabel=l.text
  }
  const body=el(li,'div')
  el(body,'p','',l.text)
  button(body,prefix+from,'Open '+from)
  body.onclick=()=>reveal({...l,p})
}
export function references(root,start,end,skip) {
  root.update=()=>{
    const hits=[]
    for (const l of lines??=index()) {
      if (l.k===skip) continue
      const dates=l.dates.filter(([a,b])=>a<=end&&b>=start)
      if (dates.length) hits.push({...l,first:dates.sort()[0][0]})
    }
    if (!skip) hits.sort((a,b)=>a.first.localeCompare(b.first))
    paint(root,hits,()=>{
      if (root.classList.contains('previewLines')) {
        root.parentElement.title=fmtDay(start)+hits.map(l=>'\n'+l.text).join('')
        if (hits.length) el(root,'b','',hits.length)
        for (const l of hits.slice(0,3)) Object.assign(el(root,'span',l.done?'done':'',l.text),{line:l,day:start,...movable(l,start)&&{tabIndex:0}})
        return
      }
      if (!hits.length&&!skip) el(root,'span','muted','No entries')
      for (const l of hits) entry(root,l,skip&&start,!skip&&start!==end&&!l.date?fmtDay(l.first)+' · ':'')
    })
  }
  if (root.isConnected) root.update()
  else queueMicrotask(()=>{ if(root.isConnected) root.update() })
}
export function overdue(root,iso,host) {
  root.ontoggle=()=>unfolded=root.open
  root.update=()=>{
    const now=keyFor(today()), last=l=>l.dates.reduce((a,[,b])=>b>a?b:a,'')
    const to=host()===now?now:keyFor(near(today(),1,1)), name=to===now?'today':'Monday'
    const late=![now,host()].includes(iso)?[]:(lines??=index()).filter(l=>l.n>=0&&!l.done&&last(l)<now).sort((a,b)=>last(a).localeCompare(last(b)))
    root.hidden=!late.length
    paint(root,[to,late],()=>{
      if (!late.length) return
      el(root,'summary','',late.length+' overdue')
      root.open=!!unfolded
      for (const l of late) entry(root,l,last(l),l.date?'':fmtDay(last(l))+' · ')
      button(root,'Move all to '+name,'Move all to '+name,()=>reschedule(late.map(l=>[l,last(l)]),to))
    })
  }
  root.update()
}
export function refresh() {
  lines=null
  document.querySelectorAll('.refs,.chip').forEach(n=>n.update?.())
}
