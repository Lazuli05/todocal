import { Download } from 'lucide'
import { el, button, field, dialog } from './ui'

const accent=()=>Store.getPref('accent')||'#639afb', scale=()=>Number(Store.getPref('scale'))||100
export function theme() {
  const root = document.documentElement
  root.classList.toggle('light',Store.getPref('theme')==='light')
  root.style.setProperty('--accent',accent())
  root.style.fontSize = scale()*.14+'px'
}
export function settings() {
  const d = dialog('Settings')
  const row = el(d,'div','choices')
  for (const t of ['Dark','Light']) button(row,t,t,()=>{ Store.setPref('theme',t.toLowerCase()); theme(); settings() },document.documentElement.classList.contains('light')===(t==='Light')?'active':'')
  field(el(row,'label','','Accent '),'color',accent(),v=>{ Store.setPref('accent',v); theme() })
  const size = el(d,'label','scale')
  const value = el(size,'span','','UI scale '+scale()+'%')
  Object.assign(field(size,'range',scale(),v=>{ Store.setPref('scale',Number(v)); value.textContent='UI scale '+v+'%'; theme() }),{min:80,max:150,step:5})
  el(d,'h3','','Shortcuts')
  const help = el(d,'dl')
  for (const [keys,desc] of [
    ['#  ##  ###','Heading · click its chevron to fold'],['-  []  1.','Lists · press Space after a marker'],['---','Divider followed by Space'],['**bold**  *italic*  ~~strike~~','Wrap text to format'],['Backspace','Undo a shortcut immediately'],['Enter twice','Leave a list'],['Esc','Clear typing styles or exit a table'],['Ctrl B / I / U','Bold, italic, underline'],['Ctrl S','Strikethrough selection or current line'],['Tab / Shift Tab','Indent lists or move between cells and days'],['@today  @fri  @mon-fri','Link a line to dates in this week'],['@!2027-01-01','Countdown to a date'],['@@today  @@mon-fri','Show live entries · Space to finish'],['<Page name>','Link to a page'],['Ctrl + scroll','Zoom the board · scroll or hold Space and drag to pan'],['Shift + drag','Select several board items']
  ]) { el(help,'dt','',keys); el(help,'dd','',desc) }
  const actions = el(d,'div','choices')
  button(actions,Download,'Export backup',async()=>{
    const data = Store.exportAll()
    data.images = {}
    for (const id of new Set(JSON.stringify(data).match(/fbimg:[\w-]+/g))) data.images[id]=await imageDataUrl(id)
    const a = el(null,'a')
    a.href = URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
    a.download = 'todocal-'+keyFor(today())+'.json'
    a.click()
    setTimeout(()=>URL.revokeObjectURL(a.href),5000)
  }).append('Export')
  button(actions,'Sign out','Sign out',signOutNow)
}
