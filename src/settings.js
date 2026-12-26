import { Download, Upload, LogOut } from 'lucide'
import { $, el, button, field, download, mobile } from './ui'
import { pages, views, save, render, configuring } from './app'
import { addPage, sidebar } from './sidebar'

const defaults={
  accent:'#639afb',scale:100,collapsed:'false',calendarZoom:0,start:'last',still:'false',spellcheck:'false',hideDone:'false',
  docFont:'mono',docSize:100,docSpacing:165,docWidth:'full',weekStart:'mon',weekend:'true',zoom:'last'
}
export const pref=name=>String(Store.getPref(name)??defaults[name])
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
  root.classList.toggle('still',pref('still')==='true'||calm.matches)
  root.classList.toggle('hideDone',pref('hideDone')==='true')
  root.classList.toggle('readable',pref('docWidth')==='readable')
  root.dataset.look=look
  root.style.setProperty('--accent',pref('accent'))
  root.style.setProperty('--doc','var(--'+pref('docFont')+')')
  root.style.setProperty('--docSize',pref('docSize')/100+'em')
  root.style.setProperty('--leading',pref('docSpacing')/100)
  root.style.fontSize=pref('scale')*.14+'px'
  $('meta[name=theme-color]').content=getComputedStyle(root).getPropertyValue('--side')
}
const shortcuts=[
  ['Ctrl K','Search pages and notes'],['Ctrl .','Add a task'],['Ctrl \\','Show or hide the sidebar'],['Alt ↑ / ↓','Move the block or list item · outside text, previous or next page · with Shift, move the page'],['F2','Rename the page'],
  ['#  ##  ###','Heading · click its chevron to fold'],['-  []  1.','Lists · press Space after a marker'],['---','Divider followed by Space'],['**bold**  *italic*  ~~strike~~','Wrap text to format'],['Backspace','Undo a shortcut immediately'],['Enter twice','Leave a list'],['Esc','Clear typing styles or exit a table'],['Ctrl B / I / U','Bold, italic, underline'],['Ctrl S','Strikethrough selection or current line'],['Ctrl Enter','Check a task · fold a heading'],['Ctrl V','Pasted Markdown is formatted · with Shift, plain text'],['Tab / Shift Tab','Indent lists or move between cells and days'],['@today  @fri  @mon-fri','Link a line to dates in this week'],['@!2027-01-01','Countdown to a date'],['@@today  @@mon-fri','Show live entries · Space to finish'],['<Page name>','Link to a page'],['/','Insert a block at the start of a line'],['| a | b |  |||','Table'],['==text==','Highlight'],['Ctrl + scroll','Zoom the board · scroll or hold Space and drag to pan'],['Shift + drag','Select several board items']
]
export function settings(body) {
  let group
  const section=title=>{ group=el(body,'section'); el(group,'h2','',title) }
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
    const box=row(label), input=field(box,'range',pref(name),()=>{})
    const value=button(box,pref(name)+'%','Reset '+label.toLowerCase(),()=>{ input.value=defaults[name]; input.oninput(); input.onchange() },'value')
    Object.assign(input,{min,max,step:5,value:pref(name),ariaLabel:label})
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
  const own=()=>{ for (const b of accent.children) b.setAttribute('aria-pressed',b.value===pref('accent')); custom.value=pref('accent') }
  for (const [title,color] of Object.entries({Blue:'#639afb',Violet:'#8b7cf6',Pink:'#d879c9',Coral:'#ef7b6c',Amber:'#e0a03c',Green:'#4fb286',Teal:'#3bb0c9',Grey:'#8a94a6'})) {
    const b=button(accent,'',title,()=>{ set('accent',color); own() },'swatch')
    b.value=color
    b.style.color=color
  }
  const custom=field(accent,'color',pref('accent'),v=>{ set('accent',v); own() })
  custom.title=custom.ariaLabel='Custom accent'
  own()
  slide('UI scale','scale',80,150,true)
  onoff('Reduce motion','still')
  section('Text')
  pick('Font','docFont',{mono:'Mono',sans:'Sans',serif:'Serif'})
  slide('Text size','docSize',80,160)
  slide('Line spacing','docSpacing',120,220)
  pick('Line width','docWidth',{full:'Full',readable:'Readable'})
  onoff('Spellcheck','spellcheck')
  onoff('Hide completed tasks','hideDone')
  const sample=el(group,'div','sample')
  sample.inert=true
  sample.innerHTML='<div class="ProseMirror"><h2>Weekend plan</h2><p>Pack light and check the forecast before leaving.</p><ul data-type="taskList"><li data-checked="true"><label><input type="checkbox" checked></label><div><p>Charge the bike lights</p></div></li><li data-checked="false"><label><input type="checkbox"></label><div><p>Book the cabin <span class="chip">'+fmtDay(keyFor(addDays(today(),2)))+'</span></p></div></li></ul></div>'
  section('Calendar')
  pick('Week starts on','weekStart',{mon:'Monday',sun:'Sunday'})
  onoff('Show weekends','weekend')
  pick('Open at','zoom',{last:'Last used',0:'Detail',1:'Week',2:'Month'},'From the next start')
  section('General')
  const start=el(row('Open on','From the next start'),'select')
  start.ariaLabel='Open on'
  const list=()=>{
    start.replaceChildren()
    for (const p of [{id:'last',name:'Last page'},...pages]) el(start,'option','',p.name).value=p.id
    start.value=pref('start')
    if (!start.value) start.value='last'
  }
  list()
  start.onchange=()=>set('start',start.value)
  const data=row('Backup','Imported pages are added next to yours'), note=data.parentNode.querySelector('small')
  note.role='status'
  button(data,Download,'Export backup',backup).append('Export')
  button(data,Upload,'Import backup',()=>{
    const f=el(null,'input')
    f.type='file'
    f.accept='.json,application/json'
    f.onchange=()=>f.files[0].text().then(restore).catch(()=>'That file is not a Todocal backup.').then(text=>{ if (text) note.textContent=text; list() })
    f.click()
  }).append('Import')
  button(row('Account'),LogOut,'Sign out',signOutNow).append('Sign out')
  const keys=el(el(body,'section','wide'),'details')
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
  const added=overview.pages.map(({id,name,modes,views:wide,split})=>{
    const known=(wide||modes).filter(m=>views[m])
    const p=addPage(String(name),known.length?known:['Doc'],{split})
    ids[id]=p.id
    return [p,docs[id]]
  })
  for (const [p,page] of added) if (page) {
    const {doc='',board=[]}=fix({doc:page.doc,board:page.board})
    Store.setDoc(p.id,doc)
    for (const m in views) Store.setItems(p.id,board.filter(i=>i&&(i.view||'Whiteboard')===m),m)
  }
  for (const days of Object.values(cal)) for (const [iso,html] of Object.entries(fix(days))) {
    const mine=Store.getDay(iso)
    if (/^\d{4}-\d\d-\d\d$/.test(iso)&&!mine.includes(html)) Store.setDay(iso,mine+html)
  }
  save()
  configuring?sidebar():render()
  return 'Imported '+added.length+(added.length===1?' page.':' pages.')
}
