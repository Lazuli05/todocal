import { index, label, styled } from './dates'
import { legacy } from './editor'
import { template } from './ui'
import { pages } from './app'
import { pref } from './settings'
import { done } from './tracker'

const HOUR=3600000, AHEAD=92, BACK=60, ROOM=16000, DOC_ROOM=10000, BLOCKS=300
const number=date=>daysBetween(new Date(1970,0,1),date)
const at=id=>{ const {api,db}=Store.fb(); return api.doc(db,'feeds',id) }
export function feed() {
  const [owner,id]=String(Store.getPref('feed')||'').split('/')
  return owner===Store.fb().uid?id:null
}
function zone() {
  const offset=ms=>-new Date(ms).getTimezoneOffset(), now=Math.floor(Date.now()/HOUR)*HOUR, out=[[0,offset(now)]]
  for (let ms=now;ms<now+400*24*HOUR;ms+=HOUR) if (offset(ms)!==out.at(-1)[1]) out.push([ms/1000,offset(ms)])
  return out
}
const SIGNS='[\u0002-\u0006]*'
const neat=(text,size)=>[...text.replace(new RegExp('[^\\S\\n]+('+SIGNS+')[^\\S\\n]*','g'),' $1').replace(new RegExp('^('+SIGNS+')\\s+|\\s+('+SIGNS+')$','g'),'$1$2')].slice(0,size).join('')
function agenda(now) {
  const date=today(), start=number(new Date(date.getFullYear(),date.getMonth(),1))-6, rows=[]
  let room=ROOM
  for (const l of index()) {
    const all=l.dates.map(pair=>pair.map(k=>number(parseKey(k)))).sort((a,b)=>a[1]-b[1]), task=l.n>=0
    const days=all.filter(([,b])=>b>=start)
    if (!days.length&&task&&!l.done) days.push(all.at(-1))
    if (!days.length||days.every(([a])=>a>now+AHEAD)||l.done&&pref('hideDone')==='true') continue
    const text=neat(l.rich.replace(/\s/g,' '),300)
    rows.push({away:Math.min(...days.map(([a,b])=>a>now?a-now:b<now?now-b:0)),line:{t:text,s:(task?1:0)+(l.done?2:0),d:days.slice(0,8).flat()}})
  }
  return rows.sort((a,b)=>a.away-b.away).slice(0,200).filter(({line})=>(room-=JSON.stringify(line).length)>0).map(r=>r.line)
}
const TEXT=0, BULLET=4, OPEN=5, DONE=6, RULE=7
const words=node=>neat(styled(node),600)
function outline(html) {
  const root=template(legacy(html)).content, out=[], hide=pref('hideDone')==='true'
  const add=(kind,depth,text='')=>{ if (text||kind) out.push([kind,Math.min(depth,6),text]) }
  for (const n of root.querySelectorAll('br')) n.replaceWith('\n')
  for (const n of root.querySelectorAll('[data-kind]')) n.textContent=n.dataset.kind==='@!'?'\u0001'+number(parseKey(n.dataset.date))+'\u0001':label(n.dataset)
  function item(li,depth,sign) {
    const task=li.dataset.checked, body=li.querySelector(':scope>div')||li, [first,...rest]=body.children
    if (task==='true'&&hide) return
    const whole=!first?.matches('p,h1,h2,h3,h4,h5,h6,pre,ul,ol'), lead=whole||first.matches('p,h1,h2,h3,h4,h5,h6,pre')
    add(sign?TEXT:task?task==='true'?DONE:OPEN:BULLET,depth,sign+(lead?words(whole?body:first):''))
    if (!whole) walk(lead?rest:body.children,depth+1)
  }
  function walk(nodes,depth) {
    let closed=7
    for (const n of nodes) {
      const level=+n.tagName.match(/^H([1-6])$/)?.[1]
      if (level<=closed) closed=7
      if (closed<7) continue
      if (level) {
        if (n.dataset.closed) closed=level
        add(Math.min(level,3),depth,words(n)+(n.dataset.closed?' ...':''))
      } else if (n.matches('ul,ol')) [...n.children].forEach((li,i)=>item(li,depth,n.matches('ol')?(n.start||1)+i+'. ':''))
      else if (n.matches('hr')) add(RULE,depth)
      else if (n.matches('figure')) add(TEXT,depth,'['+(n.getAttribute('caption')||'Image')+']')
      else if (n.matches('table')) for (const row of n.rows) add(TEXT,depth,[...row.cells].map(c=>words(c).replace(/\n/g,' ')).join(' | ').slice(0,600))
      else if (n.matches('blockquote,div')) walk(n.children,depth+1)
      else add(TEXT,depth,words(n))
    }
  }
  walk(root.children,0)
  let room=DOC_ROOM
  const fits=out.slice(0,BLOCKS-1).filter(b=>(room-=JSON.stringify(b).length+1)>0)
  const cut=fits.findIndex((b,i)=>b!==out[i]), list=cut<0?fits:fits.slice(0,cut)
  return list.length<out.length?[...list,[TEXT,0,'The rest is in Todocal.']]:list
}
export const shownPage=()=>pages.find(p=>p.id===pref('feedPage'))||pages.find(p=>/planner/i.test(p.name))||pages.find(p=>p.id==='planner')||pages[0]
export function city() {
  const [name,latitude,longitude]=String(Store.getPref('feedCity')||'').split('|')
  return longitude?{name,at:[+latitude,+longitude]}:null
}
export async function locate(name) {
  try {
    const reply=await fetch('https://geocoding-api.open-meteo.com/v1/search?count=1&name='+encodeURIComponent(name))
    const [found]=(await reply.json()).results||[]
    if (found) Store.setPref('feedCity',[found.name.replaceAll('|',' '),found.latitude.toFixed(2),found.longitude.toFixed(2)].join('|'))
    return !!found
  } catch {}
}
let guessed
async function guessCity() {
  const [,...place]=Intl.DateTimeFormat().resolvedOptions().timeZone.split('/')
  if (guessed||city()||!place.length) return
  guessed=true
  await locate(place.at(-1).replaceAll('_',' '))
}
function habits() {
  const days=Array.from({length:BACK},(_,i)=>keyFor(addDays(today(),i-BACK+1)))
  return pages.flatMap(p=>Store.getItems(p.id,'Tracker')).slice(0,12).map(h=>({n:h.name.slice(0,60),s:days.map(iso=>done(h,iso)?1:0).join('')}))
}
export function snapshot() {
  const day=number(today()), page=shownPage()
  return JSON.stringify({
    day,zone:zone(),sunday:pref('weekStart')==='sun',
    h12:!!new Intl.DateTimeFormat(undefined,{hour:'numeric'}).resolvedOptions().hour12,
    place:city()?.at,
    lines:agenda(day),habits:habits(),doc:{n:page.name,b:outline(Store.getDoc(page.id))}
  })
}
async function send() {
  const id=feed(), {api,uid}=Store.fb()
  if (!id||!Store.synced()||!navigator.onLine) return
  await guessCity()
  const v=snapshot()
  if (Local.get('fed')===id+v) return true
  try {
    await api.setDoc(at(id),{uid,v,t:api.serverTimestamp()})
    Local.set('fed',id+v)
    return true
  } catch {}
}
export const publish=debounce(send,3000)
export async function disconnect() {
  const id=feed()
  Store.setPref('feed','')
  Local.remove('fed')
  if (id) await Store.fb().api.deleteDoc(at(id)).catch(()=>{})
}
export function connect() {
  const id=Local.get('pair')
  Local.remove('pair')
  if (!/^[0-9a-f]{32}$/.test(id)) return
  toast('Show your tasks and habits on display '+id.slice(0,4).toUpperCase()+'?',false,0,'Connect',async()=>{
    if (feed()!==id) await disconnect()
    Local.remove('fed')
    Store.setPref('feed',Store.fb().uid+'/'+id)
    await Store.flushAll()
    const sent=await send()
    toast(sent?'Connected. The display updates within a few seconds.':"Couldn't connect the display. Check your connection and scan its code again.",!sent)
  })
}
