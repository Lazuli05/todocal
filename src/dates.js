import { Node, InputRule } from '@tiptap/core'
import { pages, openPage } from './app'
import { openDate } from './calendar'
import { json, el, button, field, dialog } from './ui'

function day(word) {
  if (/^\d{4}-\d\d-\d\d$/.test(word)) return keyFor(parseKey(word))===word ? parseKey(word) : null
  if (['today','day','tomorrow','yesterday'].includes(word)) return addDays(today(),word==='tomorrow'?1:word==='yesterday'?-1:0)
  const i=['monday','tuesday','wednesday','thursday','friday','saturday','sunday'].findIndex(d=>word===d||word===d.slice(0,3))
  if (i>=0) return addDays(getMondayOfWeek(today()),i)
}
const part='(\\d{4}-\\d{2}-\\d{2}|[a-z]+)'
export const pattern=new RegExp('(?<![\\w@])(@@|@!|@)'+part+'(?:-'+part+')?\\s$','i')
export function token([,prefix,a,b]) {
  const start=day(a.toLowerCase()), end=b?day(b.toLowerCase()):start
  if (!start||!end) return
  if (end<start && !b.includes('-')) end.setDate(end.getDate()+7)
  if (end>=start) return {kind:prefix,date:keyFor(start),until:keyFor(end)}
}
export function choose(editor) {
  const d=dialog('Insert link')
  const row=el(d,'div','choices')
  const start=field(row,'date',keyFor(today()),v=>{ if(end.value<v) end.value=v })
  const end=field(row,'date',start.value,()=>{})
  start.setAttribute('aria-label','Start date')
  end.setAttribute('aria-label','End date')
  const add=attrs=>{
    d.close()
    editor.chain().focus().insertContent([{type:'reference',attrs},{type:'text',text:' '}]).run()
  }
  const actions=el(d,'div','choices')
  for (const [kind,label] of [['@','Date or range'],['@!','Countdown'],['@@','Live list']]) button(actions,label,label,()=>{
    if (!start.value || (kind!=='@!' && end.value<start.value)) return toast('Choose a valid date range.')
    add({kind,date:start.value,until:kind==='@!'?start.value:end.value})
  })
  el(d,'h3','','Pages')
  for (const p of pages) button(d,p.name,'Link to '+p.name,()=>add({kind:'page',target:p.id}),'page')
}
const http=/^https?:\/\//i
function web(text) {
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
let lines, names
function scan(k,raw,p,mode,date) {
  if (!raw) return []
  if (cache.get(k)?.raw===raw) return cache.get(k).rows
  const rows=[]
  function read(html,id) {
    const tpl=document.createElement('template')
    tpl.innerHTML=html
    const root=tpl.content
    for (const n of root.querySelectorAll('[data-kind="@@"]')) n.remove()
    for (const n of root.querySelectorAll('[data-target]')) n.textContent=label(n.dataset)
    const blocks=root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,div,pre')
    for (const block of blocks.length?blocks:[root]) {
      if (block.querySelector('p,li,div,h1,h2,h3,pre')) continue
      const dates=Array.from(block.querySelectorAll('[data-date]'),n=>[n.dataset.date,n.dataset.until||n.dataset.date])
      if (date) dates.push([date,date])
      if (!dates.length) continue
      for (const chip of block.querySelectorAll('[data-date]')) chip.remove()
      const text=block.textContent.trim()
      if (!text) continue
      rows.push({k,p:p?.id,mode,date,id,dates,text,done:isDone(block)})
    }
  }
  if (mode==='Whiteboard') json(raw,[]).forEach(it=>{ if(it.type==='text') read(it.html??textToHtml(it.text),it.id) })
  else read(raw)
  cache.set(k,{raw,rows})
  return rows
}
function index() {
  const out=[], current=pages.map(p=>p.name).join('\n')
  if (names!==current) cache.clear()
  names=current
  for (const p of pages) {
    out.push(...scan('doc:'+p.id,Store.getDoc(p.id),p,'Doc'))
    const boardItems=Store.getItems(p.id)
    if (boardItems.length) out.push(...scan('board:'+p.id,JSON.stringify(boardItems),p,'Whiteboard'))
  }
  for (const iso of Store.dayKeys()) out.push(...scan('cal:'+iso,Store.getDay(iso),null,null,iso))
  return out
}
export function references(root,start,end,skip) {
  root.update=()=>{
    root.replaceChildren()
    const hits=[]
    for (const l of lines??=index()) {
      if (l.k===skip) continue
      const dates=l.dates.filter(([a,b])=>a<=end&&b>=start)
      if (dates.length) hits.push({...l,first:dates.sort()[0][0]})
    }
    if (root.classList.contains('previewLines')) {
      if (hits.length) {
        el(root,'b','',hits.length)
        for (const l of hits.slice(0,3)) el(root,'span',l.done?'done':'',l.text)
        root.parentElement.title=fmtDay(start)+'\n'+hits.map(l=>l.text).join('\n')
      }
      return
    }
    if (!skip) hits.sort((a,b)=>a.first.localeCompare(b.first))
    if (!hits.length&&!skip) el(root,'span','muted','No entries')
    for (const l of hits) {
      const p=pages.find(p=>p.id===l.p)
      const source=l.date?fmtDay(l.date):p?.name
      const b=button(root,l.text,'Open '+source,()=>{
        if (l.date) return openDate(l.date)
        openPage(p,l.mode)
        const dest=l.id?document.getElementById('box-'+l.id):document.querySelector('.doc')
        dest?.reveal?.()
        const line=[...dest?.querySelectorAll('p,h1,h2,h3')||[]].find(n=>n.textContent.includes(l.text))
        line?.scrollIntoView({block:'center'})
        line?.animate([{background:'var(--soft)'},{background:'transparent'}],{duration:1600})
      },l.done?'done':'')
      el(b,'small','',!skip&&start!==end&&!l.date?fmtDay(l.first)+' · '+source:source)
    }
  }
  queueMicrotask(()=>{ if(root.isConnected) root.update() })
}
export function refresh() {
  lines=null
  document.querySelectorAll('.refs,.chip').forEach(n=>n.update?.())
}
