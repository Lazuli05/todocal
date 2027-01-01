import { Download, Upload, LogOut, Unplug } from 'lucide'
import { $, el, button, field, download, pickFiles, mobile, palette, swatches } from './ui'
import { pages, views, save, render, configuring } from './app'
import { addPage, sidebar, removal } from './sidebar'
import { feed, disconnect, publish, shownPage, city, locate } from './display'

const defaults={
  accent:'#639afb',scale:100,collapsed:'false',calendarZoom:0,spellcheck:'false',hideDone:'false',
  docFont:'mono',docSize:100,docSpacing:165,docWidth:'full',weekStart:'mon',weekend:'true'
}
export const pref=name=>String(Store.getPref(name)??defaults[name])
const fonts={mono:'Mono',sans:'Sans',trebuchet:'Trebuchet'}, font=()=>pref('docFont') in fonts?pref('docFont'):'trebuchet'
const looks={dark:'Dark',light:'Light',black:'Black',forest:'Forest',paper:'Paper',rose:'Rose'}
const bright=['light','paper','rose'], sun=matchMedia('(prefers-color-scheme:light)'), calm=matchMedia('(prefers-reduced-motion:reduce)')
const base=look=>bright.includes(look)?'light':'dark'
const system=()=>sun.matches?'light':'dark'
function current() {
  const plain=pref('theme')==='light'?'light':'dark', look=pref('look')
  return look==='system'||look in looks&&base(look)===plain?look:plain
}
sun.onchange=calm.onchange=()=>theme()
export function theme() {
  const root=document.documentElement, look=current()==='system'?system():current()
  root.classList.toggle('light',base(look)==='light')
  root.classList.toggle('still',calm.matches)
  root.classList.toggle('hideDone',pref('hideDone')==='true')
  root.classList.toggle('readable',pref('docWidth')==='readable')
  root.dataset.look=look
  root.style.setProperty('--accent',pref('accent'))
  root.style.setProperty('--doc','var(--'+font()+')')
  root.style.setProperty('--docSize',pref('docSize')/100+'em')
  root.style.setProperty('--leading',pref('docSpacing')/100)
  root.style.fontSize=pref('scale')*.14+'px'
  $('meta[name=theme-color]').content=getComputedStyle(root).getPropertyValue('--side')
}
const shortcuts=[
  ['Ctrl .','Add a task'],['Ctrl \\','Show or hide the sidebar'],['Alt ↑ / ↓','Move the block, or change page outside text'],['Alt + arrows','Move a calendar task to another day'],['F2','Rename the page'],['Click a view','Show or hide it'],['Double-click a view','Fill the window with it'],
  ['#  ##  ###','Heading'],['-  []  1.','Lists'],['---','Divider'],['**bold**  *italic*  ~~strike~~','Wrap text to format'],['Backspace','Undo the last shortcut'],['Enter twice','Leave a list'],['Esc','Clear typing styles or exit a table'],['Ctrl B / I / U','Bold, italic, underline'],['Ctrl S','Strikethrough selection or current line'],['Ctrl Enter','Check a task · fold a heading'],['Ctrl V','Paste Markdown · with Shift, plain text'],['Tab / Shift Tab','Indent lists or move between cells and days'],['@today  @fri  @mon-fri','Link a line to days'],['@!2027-01-01','Countdown to a date'],['@@today  @@mon-fri','List everything on those days'],['<Page name>','Link to a page'],['/','Insert a block at the start of a line'],['| a | b |  |||','Table'],['==text==','Highlight'],['Ctrl + scroll','Zoom the board'],['Shift + drag','Select several board items']
]
export function settings(body) {
  const sheet=el(body,'div','sheet')
  let group
  const section=(title,cls)=>{ group=el(sheet,'section',cls); el(group,'h2','',title) }
  const row=(label,hint)=>{
    const r=el(group,'div','row'), text=el(r,'span','',label)
    if (hint) el(text,'small','',hint)
    return el(r,'div','control')
  }
  const set=(name,value)=>{ Store.setPref(name,value); theme() }
  function pick(label,name,options,hint,now=()=>pref(name),change=v=>set(name,v)) {
    const box=row(label,hint)
    box.classList.add('pick')
    box.role='group'
    box.ariaLabel=label
    const mark=()=>[...box.children].forEach(b=>b.setAttribute('aria-pressed',b.value===now()))
    for (const value in options) button(box,options[value],options[value],()=>{ change(value); mark() }).value=value
    mark()
    return box
  }
  const onoff=(label,name,hint)=>pick(label,name,{true:'On',false:'Off'},hint)
  function slide(label,name,min,max,late) {
    const box=row(label), input=field(box,'range',undefined,undefined,label)
    const value=button(box,pref(name)+'%','Reset '+label.toLowerCase(),()=>{ input.value=defaults[name]; input.oninput(); input.onchange() },'value')
    Object.assign(input,{min,max,step:5,value:pref(name)})
    input.oninput=()=>{ value.textContent=input.value+'%'; late||set(name,Number(input.value)) }
    input.onchange=()=>set(name,Number(input.value))
  }
  section('Appearance')
  const theming=pick('Theme','look',{system:'System',...looks},'',current,v=>{
    Store.setPref('look',v)
    set('theme',v==='system'?system():base(v))
  })
  for (const b of theming.children) if (b.value!=='system') { b.dataset.look=b.value; b.classList.add('look',base(b.value)) }
  const accent=row('Accent')
  const colors=swatches(accent,pref('accent'),color=>{ set('accent',color); custom.value=color },palette)
  const custom=field(accent,'color',pref('accent'),v=>{ set('accent',v); colors.mark(v) },'Custom accent')
  custom.title='Custom accent'
  slide('UI scale','scale',80,150,true)
  section('Calendar')
  pick('Week starts on','weekStart',{mon:'Monday',sun:'Sunday'})
  onoff('Show weekends','weekend')
  section('Text')
  for (const b of pick('Font','docFont',fonts,'',font).children) b.style.fontFamily='var(--'+b.value+')'
  el(group,'p','sample','The quick brown fox jumps over the lazy dog. Pay rent on Friday, water the plants and call home at 10:45.')
  slide('Text size','docSize',80,160)
  slide('Line spacing','docSpacing',120,220)
  pick('Line width','docWidth',{full:'Full',readable:'Readable'})
  onoff('Spellcheck','spellcheck')
  onoff('Hide completed tasks','hideDone')
  section('General','wide')
  const data=row('Backup','Imported pages are added next to yours'), note=data.parentNode.querySelector('small')
  note.role='status'
  button(data,Download,'Export backup',backup).append('Export')
  button(data,Upload,'Import backup',()=>pickFiles('.json,application/json',([f])=>f.text().then(restore).catch(()=>'That file is not a Todocal backup.').then(text=>{ if (text) note.textContent=text }))).append('Import')
  const desk=row('Desk display',feed()?'Shows your tasks and habits':'Scan the code on a Todocal display to connect it')
  if (feed()) {
    const off=button(desk,Unplug,'Disconnect display',()=>{ disconnect(); off.remove(); extra.forEach(r=>r.parentNode.remove()); desk.parentNode.querySelector('small').textContent='Disconnected' })
    off.append('Disconnect')
    const extra=[row('Page on the display'),row('City for the weather','Used by the display only')], [shown,place]=extra
    const choice=el(shown,'select')
    choice.ariaLabel='Page on the display'
    for (const p of pages) el(choice,'option','',p.name).value=p.id
    choice.value=shownPage().id
    choice.onchange=()=>{ Store.setPref('feedPage',choice.value); publish() }
    const town=field(place,'text',city()?.name,undefined,'City for the weather'), note=place.parentNode.querySelector('small')
    town.onchange=async()=>{
      const name=town.value.trim(), found=name&&await locate(name)
      if (found) publish()
      note.textContent=found?'Saved':name?"Couldn't find that city":'Used by the display only'
      town.value=city()?.name||''
    }
  }
  button(row('Account'),LogOut,'Sign out',()=>{ removal(); signOutNow() }).append('Sign out')
  const keys=el(el(sheet,'section','wide'),'details')
  keys.open=!mobile.matches
  el(keys,'summary','','Shortcuts')
  const help=el(keys,'dl')
  for (const [keys,desc] of shortcuts) {
    const pair=el(help,'div')
    el(pair,'dt','',keys)
    el(pair,'dd','',desc)
  }
}
async function backup() {
  const data=Store.exportAll()
  data.images={}
  for (const id of new Set(JSON.stringify(data).match(/fbimg:[\w-]+/g))) data.images[id]=await imageDataUrl(id)
  download('todocal-'+keyFor(today())+'.json','application/json',JSON.stringify(data))
}
async function restore(text) {
  const {overview,pages:docs,cal={},images={}}=JSON.parse(text), ids={}, moved={}
  if (pages.length+overview.pages.length>200) return 'That would go over the limit of 200 pages.'
  for (const ref in images) {
    if (!images[ref].startsWith('data:image/')||await imageUrl(ref)) continue
    const copy=await uploadImage(dataUrlToBlob(images[ref]))
    if (!copy) return
    moved[ref]=copy
  }
  const fix=v=>JSON.parse(JSON.stringify(v).replace(/fbimg:[\w-]+/g,ref=>moved[ref]||ref).replace(/(data-target=\\")([^"\\]+)/g,(all,key,id)=>key+(ids[id]||id)))
  const added=overview.pages.map(({id,name,modes=[],views:wide,split,split2})=>{
    const known=(wide||modes).filter(m=>views[m])
    const p=addPage(String(name),known.length?known:['Doc'],{split,split2})
    ids[id]=p.id
    return [p,docs[id]]
  })
  for (const [p,page] of added) if (page) {
    const {doc='',board=[]}=fix({doc:page.doc,board:page.board})
    Store.setDoc(p.id,doc)
    for (const m of new Set(board.map(i=>i?.view||'Whiteboard'))) Store.setItems(p.id,board.filter(i=>i&&(i.view||'Whiteboard')===m),m)
  }
  for (const days of Object.values(cal)) for (const [iso,html] of Object.entries(fix(days))) {
    const mine=Store.getDay(iso)
    if (isDay(iso)&&!mine.includes(html)) Store.setDay(iso,mine+html)
  }
  save()
  configuring?sidebar():render()
  return 'Imported '+added.length+(added.length===1?' page.':' pages.')
}
