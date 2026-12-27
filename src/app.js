import { PanelLeft, Menu, ArrowLeft, Settings, Plus, Check, SquareCheckBig, FileText, CalendarDays, PanelsTopLeft, CalendarCheck2, Maximize2, Minimize2 } from 'lucide'
import { $, el, icon, button, drag, sortable, json, lifted, menu, mobile } from './ui'
import { edit, toolbar, dispose, sync } from './editor'
import { board } from './board'
import { calendar, quickTask } from './calendar'
import { tracker } from './tracker'
import { refresh, receive } from './dates'
import { theme, pref, settings } from './settings'
import { sidebar, rename, removal, search, unique, full, pageMenu } from './sidebar'

export const views = {
  Doc:{icon:FileText,mount(body) {
    body.dataset.key=page.id
    const ed=edit(body,Store.getDoc(page.id),html=>Store.setDoc(page.id,html),'Write, or type / for blocks, @ for dates')
    body.sync=()=>receive(ed,Store.getDoc(page.id))
    body.scrollTop=Number(Local.get(page.id+':scroll'))||0
  }},
  Calendar:{icon:CalendarDays,shared:true,mount:body=>calendar(body)},
  Whiteboard:{icon:PanelsTopLeft,mount:(body,tools)=>board(body,tools,page.id)},
  Tracker:{icon:CalendarCheck2,mount:(body,tools)=>tracker(body,tools,page.id)}
}
const main=$('main'), side=$('aside'), status=$('#sync')
const head=el(main,'header'), panes=el(main,'div','panes'), dock=el(document.body,'div','dock')
const title=button(head,Menu,'',e=>{
  if (!configuring&&!mobile.matches) return
  e.preventDefault()
  configuring?openPage(page):side.classList.toggle('compact')
},'title')
const name=el(title,'span'), toggles=el(head,'div','toggles'), plus=button(head,Plus,'Choose views',null,'plus'), format=el(head,'div','tools format'), history=el(head,'div','history')
toolbar(format,history)
menu(title,box=>pageMenu(box,title))
const picker=menu(plus,box=>{
  for (const m in views) {
    const b=button(box,views[m].icon,m,()=>{
      toggle(page,m)
      if (mobile.matches&&page.modes.includes(m)) openPage(page,m)
    })
    b.append(el(null,'span','',m),icon(Check))
  }
  mark()
})
const mark=()=>{
  for (const b of picker.children) {
    const on=page.modes.includes(b.title)
    b.setAttribute('aria-pressed',on)
    b.disabled=on&&page.modes.length===1
  }
}
head.after($('#toast'))
status.onclick=()=>{
  Store.flushAll()
  if (status.matches('.error')) toast(status.title,true)
}
export let pages, page, configuring
let solo, pressed, recent=[]
export const save=()=>Store.setPages(pages)
export const write=()=>$('.doc .editor')?.editor.commands.focus('end')
export const filled=id=>Object.keys(views).filter(m=>m==='Doc'?Store.getDoc(id):Store.getItems(id,m).length)
const least=()=>23*parseFloat(getComputedStyle(document.documentElement).fontSize)
const room=width=>Math.max(1,Math.floor((innerWidth/least()*23-width)/23))
export const compact=()=>side.classList.toggle('compact',mobile.matches||pref('collapsed')==='true'||!!page&&!configuring&&!solo&&Math.min(3,page.modes.length)>room(14))
const collapse=()=>{
  const small=side.classList.toggle('compact')
  if (mobile.matches) return
  Store.setPref('collapsed',small)
  if (configuring) return
  layout()
  header()
}
function load() {
  const last=Local.get('active')
  pages = Store.getPages().map(p=>({...p}))
  if (!pages.length) {
    pages = [{id:'planner',name:'Notes',modes:['Doc','Calendar']},{id:'vision-default',name:'Vision Board',modes:['Whiteboard']}]
    Store.seedPages(pages)
  }
  page = pages.find(p=>p.id===page?.id) || pages.find(p=>p.id===last) || pages[0]
}
export function openPage(p,mode) {
  if (!p) return toast('That page was deleted.')
  document.activeElement.blur()
  if (mobile.matches) compact()
  const same=p.id===page.id&&!configuring
  if (!same) recent=[]
  page=p
  configuring=false
  solo=mode&&(mobile.matches||!p.modes.includes(mode))?mode:null
  if (mode&&!solo&&!shown().includes(mode)) show(mode)
  Local.set('active',p.id)
  if (same) return arrive()
  render()
  if (!mobile.matches) $('nav .current')?.scrollIntoView({block:'nearest'})
}
export function configure() {
  if (mobile.matches) compact()
  configuring=true
  render()
}
export function toggle(p,m) {
  const on=p.modes.includes(m), here=p===page
  if (on&&p.modes.length===1) return
  p.modes=on?p.modes.filter(o=>o!==m):[...p.modes,m]
  save()
  if (!here) return sidebar()
  if (on&&solo===m) solo=null
  if (!on&&!mobile.matches) show(m)
  arrive()
}
const hidden=()=>json(Local.get(page.id+':hidden'),[])
const hide=list=>Local.set(page.id+':hidden',JSON.stringify(list))
function show(m) {
  hide(hidden().filter(o=>o!==m))
  recent=[m,...recent.filter(o=>o!==m)]
  solo=null
}
function press(m,e) {
  if (e.detail>1) {
    if (e.detail>2||pressed?.m!==m) return
    hide(pressed.hidden)
    recent=pressed.recent
    solo=pressed.solo===m||page.modes.length<2?null:m
    return arrive()
  }
  pressed={m,solo,recent,hidden:hidden()}
  const now=shown()
  if (solo&&page.modes.includes(solo)) solo=solo===m?null:m
  else if (solo||!now.includes(m)) show(m)
  else if (now.length>1) hide(page.modes.filter(o=>o===m||!now.includes(o)))
  else return
  arrive()
}
export function heading() {
  name.textContent=configuring?'Settings':page.name
  document.title=name.textContent+' · Todocal'
  title.title=title.ariaLabel=configuring?'Back to '+page.name:(mobile.matches?'Pages: ':'Page menu: ')+page.name
  title.classList.toggle('back',!!configuring)
  title.replaceChildren(icon(configuring?ArrowLeft:Menu),name)
}
function header() {
  heading()
  const list=configuring?[]:page.modes
  plus.hidden=!!configuring
  for (const b of [...toggles.children]) if (!list.includes(b.title)) b.remove()
  list.forEach((m,i)=>{
    let b=[...toggles.children].find(n=>n.title===m)
    if (!b) {
      b=button(null,views[m].icon,m,e=>press(m,e),'sort')
      el(b,'span','',m)
    }
    if (toggles.children[i]!==b) toggles.insertBefore(b,toggles.children[i]||null)
    b.setAttribute('aria-pressed',shown().includes(m))
  })
  mark()
  dock.replaceChildren()
  if (mobile.matches) {
    for (const m of tabs()) {
      const b=button(dock,views[m].icon,m,()=>openPage(page,m))
      b.setAttribute('aria-pressed',!configuring&&shown().includes(m))
      b.append(m)
    }
    button(dock,Plus,'Add task',quickTask,'active').append('Task')
    dock.append(format)
    button(dock,Check,'Done',()=>document.activeElement.blur(),'done')
    history.before(status)
  } else {
    plus.after(format)
    $('aside header').append(status)
  }
}
const shown=()=>{
  if (mobile.matches||solo) return [solo||page.modes[0]]
  const off=hidden(), on=page.modes.filter(m=>!off.includes(m)), open=on.length?on:page.modes
  const top=[...new Set([...recent,...open])].filter(m=>open.includes(m)).slice(0,Math.min(3,room(side.matches('.compact')?3.5:14)))
  return page.modes.filter(m=>top.includes(m))
}
const tabs=()=>[...new Set([...page.modes,...shown(),...mobile.matches?['Calendar']:[]])]
sortable(toggles,'x',(from,to)=>{
  page.modes.splice(to,0,...page.modes.splice(from,1))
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
  const now=shown(), all=tabs()
  const cols=[], bars=[], three=now.length>2, held=[...panes.querySelectorAll('[role=separator]')].indexOf(document.activeElement)
  const min=()=>least()/panes.clientWidth*100, tight=100-min()*now.length<2
  const size=(a=page.split||(three?34:50),b=page.split2)=>{
    const first=clamp(a,min(),100-min()*bars.length), sizes=[first,clamp(b||(100-first)/2,min(),100-first-min())]
    cols.forEach((pane,i)=>{
      pane.style.flex=bars[i]?'0 1 '+sizes[i]+'%':''
      bars[i]?.setAttribute('aria-valuenow',Math.round(sizes[i]))
    })
  }
  const split=(a,b)=>{
    Object.assign(page,{split:a},three&&{split2:b})
    save()
    size()
  }
  const widths=()=>cols.map(n=>n.offsetWidth/panes.clientWidth*100)
  const nudge=(was,at,by)=>{
    const next=[...was]
    for (let i=by>0?at+1:at,left=Math.abs(by);next[i]&&left>0;i+=Math.sign(by)) {
      const d=clamp(next[i]-min(),0,left)
      next[i]-=d
      next[by>0?at:at+1]+=d
      left-=d
    }
    if (next[0]===was[0]) next[0]=page.split
    return next
  }
  for (const pane of [...panes.children]) if (!all.includes(pane.dataset.mode)) close(pane)
  for (const m of all) {
    const pane=[...panes.children].find(n=>n.dataset.mode===m)||mount(m), i=now.indexOf(m)
    pane.hidden=i<0
    pane.style.order=i*2
    if (i>=0) cols[i]=pane
    else pane.style.flex=''
    pane.querySelector('.expand')?.remove()
    if (i>=0&&!mobile.matches&&(solo||now.length>1)) button(pane.firstChild,solo?Minimize2:Maximize2,solo?'Restore layout':'Expand '+m,()=>{
      solo=solo?null:m
      arrive()
    },solo?'expand solo':'expand')
    if (i<1) continue
    const at=i-1, divider=bars[at]=el(panes,'div',tight?'divider fixed':'divider')
    divider.style.order=i*2-1
    if (tight) continue
    Object.assign(divider,{role:'separator',tabIndex:0,ariaLabel:'Resize panes',ariaOrientation:'vertical',title:'Drag or use the arrow keys to resize · double-click to reset'})
    divider.ondblclick=()=>split(at?page.split:undefined)
    divider.onkeydown=e=>{
      const by={ArrowLeft:-2,ArrowRight:2}[e.key]
      if (!by&&e.key!=='Enter') return
      e.preventDefault()
      by?split(...nudge(widths(),at,by)):divider.ondblclick()
    }
    divider.onpointerdown=e=>{
      const was=widths()
      let next
      drag(e,dx=>size(...next=nudge(was,at,dx/panes.clientWidth*100)),()=>next&&split(...next))
    }
  }
  size()
  bars[held]?.focus()
}
function arrive() {
  if (!mobile.matches&&!side.contains(document.activeElement)) compact()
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
addEventListener('resize',debounce(()=>{ if (page&&!configuring&&!mobile.matches) arrive() },120))
let touch
const selecting=()=>!getSelection().isCollapsed&&document.activeElement.matches('.ProseMirror')
const beside=dx=>!configuring&&tabs()[tabs().indexOf(shown()[0])-Math.sign(dx)]
const slide=x=>Object.assign(side.style,x==null?{transform:'',transition:'',visibility:'',boxShadow:''}
  :{transform:'translateX('+x+'px)',transition:'none',visibility:'visible',boxShadow:'0 0 0 100vmax rgb(0 0 0/'+.45*(1+x/side.offsetWidth)+')'})
document.addEventListener('touchstart',e=>{
  if (touch) slide()
  touch=null
  if (!mobile.matches||!page||e.touches.length>1) return
  for (let n=e.target;n&&n!==document.body;n=n.parentElement) {
    if (n.matches('input,.calendar[data-zoom=month]')||getComputedStyle(n).touchAction==='none'||n.scrollWidth>n.clientWidth+1&&/auto|scroll/.test(getComputedStyle(n).overflowX)) return
  }
  touch={x:e.touches[0].clientX,y:e.touches[0].clientY,t:e.timeStamp,shut:side.matches('.compact')}
},{passive:true})
document.addEventListener('touchmove',e=>{
  if (lifted) touch=null
  if (!touch) return
  const dx=e.touches[0].clientX-touch.x, dy=e.touches[0].clientY-touch.y, across=Math.abs(dx)>Math.abs(dy)*2, wide=side.offsetWidth
  if (touch.pull==null&&Math.hypot(dx,dy)>8) touch.pull=across&&!selecting()&&(touch.shut?dx>0&&!beside(dx):dx<0)
  if (e.cancelable&&(touch.pull||across)) e.preventDefault()
  if (touch.pull) slide(clamp(dx-(touch.shut?wide:0),-wide,0))
},{passive:false})
document.addEventListener('touchcancel',()=>{ touch=null; slide() })
document.addEventListener('touchend',e=>{
  if (!touch) return
  const {x,y,t,pull,shut}=touch, dx=e.changedTouches[0].clientX-x, dy=e.changedTouches[0].clientY-y, quick=e.timeStamp-t<600
  touch=null
  slide()
  if (pull) {
    const way=shut?dx:-dx
    if (way>side.offsetWidth*.4||way>40&&quick) side.classList.toggle('compact')
  } else if (shut&&quick&&Math.abs(dx)>=60&&Math.abs(dx)>=Math.abs(dy)*2&&!selecting()&&beside(dx)) openPage(page,beside(dx))
})
const screen=window.visualViewport
screen.onresize=()=>{
  document.body.style.height=mobile.matches&&screen.scale<1.01?screen.height+'px':''
  scrollTo(0,0)
}
document.addEventListener('keydown',e=>{
  if (!page||e.isComposing) return
  const mod=(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey, arrow=e.altKey&&!e.ctrlKey&&!e.target.closest?.('.ProseMirror,.calendar .refs :is(li,span)')&&{ArrowUp:-1,ArrowDown:1}[e.key]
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
  const later=debounce(()=>{ refresh(); sidebar() },160)
  Store.onChange(ev=>{
    later()
    if (!ev.remote) return
    if (ev.type==='page') {
      if (ev.id!==page.id||configuring) return
      const ready=Store.pageState(page.id)==='ready', all=[...panes.querySelectorAll('section')], live=all.filter(n=>ready&&n.lastChild.sync||views[n.dataset.mode].shared)
      for (const n of all) live.includes(n)?n.lastChild.sync():close(n)
      return live.length<all.length&&arrive()
    }
    if (ev.type==='cal') return $('.calendar')?.sync?.()
    theme()
    if (!ev.pagesChanged) return
    const shape=()=>JSON.stringify([page.id,page.modes,page.split,page.split2]), was=page.id, before=shape()
    load()
    if (!configuring&&page.id!==was) return render()
    if (!configuring&&shape()!==before) return arrive()
    heading()
    sidebar()
  })
  const lost=Store.lost(), gone=json(Local.get('doomed'),[])
  setTimeout(()=>{
    if (!Store.synced()) return
    Local.set('doomed',JSON.stringify(json(Local.get('doomed'),[]).filter(id=>!gone.includes(id))))
    const back=Store.lost().filter(id=>lost.includes(id)&&(!gone.includes(id)||Store.deletePage(id))).slice(0,200-pages.length)
    if (!back.length) return
    for (const id of back) pages.push({id,name:unique('Recovered page'),modes:filled(id).length?filled(id):['Doc']})
    save()
    sidebar()
    toast('Put back '+(back.length>1?back.length+' pages that were':'a page that was')+' missing from your list')
  },15000)
  Store.join().then(p=>{
    if (!p) return
    let item=pages.find(other=>other.id===p.id)
    if (!item) {
      if (full()) return
      while (pages.some(other=>other.name.toLowerCase()===p.name.toLowerCase())) p.name+=' (shared)'
      pages.push(item=p)
      save()
    }
    openPage(item)
  })
  addEventListener('pagehide',()=>{ document.activeElement?.blur(); removal(); Store.flushAll() })
  let day=keyFor(today())
  setInterval(()=>{
    refresh()
    const now=keyFor(today())
    if (day!==(day=now)) $('.tracker')?.sync()
    for (const n of document.querySelectorAll('article,.day')) n.classList.toggle('now',(n.dataset.iso||n.id.slice(4))===now)
  },60000)
})
