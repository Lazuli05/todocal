import { Node, InputRule } from '@tiptap/core'
import { pages, openPage } from './app'
import { openDate } from './calendar'
import { TextSelection } from '@tiptap/pm/state'
import { json, el, button } from './ui'
import { starts } from './suggest'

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
  editor.chain().focus().command(({tr})=>{
    if (!(tr.selection instanceof TextSelection)) tr.setSelection(TextSelection.near(tr.selection.$to))
    const {$from,from,to}=tr.selection
    tr.insertText(/[\w@]/.test($from.nodeBefore?.text?.at(-1)||'')?' @':'@',from,to)
    return true
  }).run()
}
const chip=attrs=>c=>c.insertContent([{type:'reference',attrs},{type:'text',text:' '}])
const entry=attrs=>({name:label(attrs),run:chip(attrs)})
const targets=q=>pages.filter(p=>starts(p.name,q)).map(p=>entry({kind:'page',target:p.id}))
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
  const q=text.toLowerCase(), near=upcoming(q), typed=pattern.exec(kind+q+' ')
  const out=words.filter(w=>w.startsWith(q)).map(w=>{
    const date=keyFor(day(w))
    return {name:w[0].toUpperCase()+w.slice(1),hint:fmtDay(date),run:chip({kind,date,until:date})}
  })
  const exact=!out.length&&(typed&&token(typed)||near&&{kind,date:near,until:near})
  if (exact) out.push({...entry(exact),name:fmtDay(exact.date)+(exact.until>exact.date?' – '+fmtDay(exact.until):''),hint:relDay(exact.date)})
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
