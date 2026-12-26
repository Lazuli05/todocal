import { InputRule } from '@tiptap/core'
import { Table, TableView } from '@tiptap/extension-table'
import { BubbleMenu } from '@tiptap/extension-bubble-menu'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'
import { CellSelection, TableMap, addColumn, addRow, moveTableColumn, moveTableRow, selectedRect } from '@tiptap/pm/tables'
import { BetweenHorizontalStart, BetweenHorizontalEnd, BetweenVerticalStart, BetweenVerticalEnd, Heading, TextAlignCenter, TableCellsMerge, Trash2, Grid2x2X } from 'lucide'
import { el, button, drag } from './ui'

const least=42
let picked
const cellsOf=node=>{
  const map=TableMap.get(node)
  return [...new Set(map.map)].map(pos=>({pos,attrs:node.nodeAt(pos).attrs,...map.findCell(pos)}))
}
function widthsOf(node) {
  const widths=Array(TableMap.get(node).width).fill(0)
  for (const c of cellsOf(node)) c.attrs.colwidth?.forEach((w,i)=>widths[c.left+i]||=w)
  return widths
}
function insert(ed,axis,start,at,count=1) {
  const {tr}=ed.state
  let {state}=ed
  for (;count--;) {
    const step=state.tr, table=state.doc.nodeAt(start-1)
    ;(axis==='col'?addColumn:addRow)(step,{table,tableStart:start,map:TableMap.get(table)},at)
    step.steps.forEach(s=>tr.step(s))
    state=state.apply(step)
  }
  if (axis==='col'&&widthsOf(ed.state.doc.nodeAt(start-1)).every(Boolean)) for (const {pos,attrs} of cellsOf(tr.doc.nodeAt(start-1)))
    tr.setNodeAttribute(start+pos,'colwidth',(attrs.colwidth||Array(attrs.colspan).fill(0)).map(w=>w||120))
  ed.view.dispatch(closeHistory(tr))
}
class Grid extends TableView {
  constructor(node,ed,getPos) {
    super(node,64)
    Object.assign(this,{ed,getPos,scroll:this.dom,dom:el(null,'div','grid')})
    this.dom.append(this.scroll)
    const layer=parent=>Object.assign(el(parent,'div','layer'),{contentEditable:'false'})
    const inner=layer(this.scroll), outer=layer(this.dom)
    this.col={edges:el(inner,'div'),handles:el(inner,'div')}
    this.row={edges:el(outer,'div'),handles:el(outer,'div')}
    this.drop=el(inner,'i','drop')
    this.more(inner,'col')
    this.more(outer,'row')
    this.paint()
    let wide
    this.sized=new ResizeObserver(()=>{
      this.layout()
      if (wide&&wide!==this.scroll.clientWidth) this.follow()
      wide=this.scroll.clientWidth
    })
    this.scroll.onscroll=()=>this.fade()
    this.sized.observe(this.table)
    this.sized.observe(this.scroll)
  }
  get start() { return this.getPos()+1 }
  follow(i) {
    const cell=active(this.ed)
    if (cell&&this.table.contains(cell)&&(i==null||cell.cellIndex===i)) show(cell)
  }
  get zoom() { return this.table.getBoundingClientRect().width/this.table.offsetWidth||1 }
  paint() {
    const widths=widthsOf(this.node)
    widths.forEach((w,i)=>this.colgroup.children[i].style.cssText=w?'width:'+w+'px':'')
    if (!widths.every(Boolean)) this.table.style.minWidth='calc('+widths.reduce((sum,w)=>sum+w,0)+'px + '+widths.filter(w=>!w).length+'*(10ch + 1rem))'
  }
  update(node) {
    if (!super.update(node)) return false
    this.paint()
    requestAnimationFrame(()=>this.layout())
    return true
  }
  destroy() { this.sized.disconnect() }
  stopEvent(e) { return !!e.target.closest?.('.layer') }
  ends(table=this.table) {
    const x=[0], y=[0], map=TableMap.get(this.node)
    this.node.forEach((row,offset,r)=>{
      const tr=table.rows[r]
      y.push(tr.offsetTop+tr.offsetHeight)
      row.forEach((cell,o,c)=>x[map.findCell(offset+1+o).right]=tr.cells[c].offsetLeft+tr.cells[c].offsetWidth)
    })
    for (let i=1;i<=map.width;i++) x[i]??=x[i-1]+9
    return {col:x,row:y}
  }
  fade() {
    const {style,scrollLeft:x,scrollWidth,clientWidth}=this.scroll
    style.setProperty('--before',clamp(x,0,24)+'px')
    style.setProperty('--after',clamp(scrollWidth-clientWidth-x,0,24)+'px')
  }
  layout() {
    if (!this.table.offsetWidth||this.table.rows.length!==this.node.childCount) return
    this.at=this.ends()
    this.dom.style.setProperty('--w',this.table.offsetWidth+'px')
    this.dom.style.setProperty('--h',this.table.offsetHeight+'px')
    this.fade()
    for (const axis of ['col','row']) {
      const at=this.at[axis], {handles,edges}=this[axis]
      while (handles.children.length>=at.length) { handles.lastChild.remove(); edges.lastChild.remove() }
      while (handles.children.length<at.length-1) this.track(axis,handles.children.length)
      for (let i=0;i<at.length-1;i++) {
        handles.children[i].style.cssText='--at:'+at[i]+'px;--size:'+(at[i+1]-at[i])+'px'
        edges.children[i].style.cssText='--at:'+at[i+1]+'px'
      }
    }
  }
  track(axis,i) {
    const col=axis==='col', name=col?'column':'row'
    const handle=el(this[axis].handles,'i','track '+axis), edge=el(this[axis].edges,'i','edge '+axis)
    handle.title='Select '+name+' · drag to move'
    edge.title='Drag to resize · double-click to '+(col?'fit':'reset')
    handle.onpointerdown=e=>{
      this.pick(axis,i,e.shiftKey)
      const box=this.table.getBoundingClientRect(), z=this.zoom, at=this.at[axis]
      const from=(col?e.clientX-box.left:e.clientY-box.top)/z
      let to=i
      drag(e,(dx,dy)=>{
        const d=(col?dx:dy)/z, found=at.findIndex((end,k)=>k&&from+d<end)
        to=Math.abs(d)<5?i:found<0?at.length-2:found-1
        this.drop.className='drop '+(to===i?'':axis)
        this.drop.style.setProperty('--at',at[to>i?to+1:to]+'px')
      },()=>{
        this.drop.className='drop'
        if (to!==i&&!this.ed.isDestroyed) (col?moveTableColumn:moveTableRow)({from:i,to})(this.ed.state,this.ed.view.dispatch)
      })
    }
    edge.onpointerdown=e=>{
      const at=this.at[axis], z=this.zoom, widths=widthsOf(this.node), old=cellsOf(this.node)
      let size=0
      const value=c=>{
        if (!col) return c.top===i&&c.bottom===i+1?size:c.attrs.height
        const next=widths.map((w,k)=>k===i?size:k<i?w||at[k+1]-at[k]:w).slice(c.left,c.right)
        return next.some(Boolean)?next:null
      }
      drag(e,(dx,dy)=>{
        size=Math.round(clamp(at[i+1]-at[i]+(col?dx:dy)/z,col?least:24,col?2000:1200))
        this.set(col?'colwidth':'height',value,true)
      },()=>{
        if (!size) return
        this.set(col?'colwidth':'height',c=>old.find(o=>o.pos===c.pos)?.attrs[col?'colwidth':'height'],true)
        this.set(col?'colwidth':'height',value)
        if (col) this.follow(i)
      })
    }
    edge.ondblclick=()=>{
      if (!col) return this.set('height',c=>c.top===i?null:c.attrs.height)
      const copy=this.scroll.appendChild(this.table.cloneNode(true))
      copy.querySelector('colgroup').remove()
      copy.style.cssText='position:absolute;visibility:hidden;table-layout:auto;width:max-content;min-width:0'
      const {col:x}=this.ends(copy)
      copy.remove()
      const fit=clamp(x[i+1]-x[i]+2,least,600), widths=widthsOf(this.node)
      widths[i]=widths[i]===fit?0:fit
      this.set('colwidth',c=>{ const next=widths.slice(c.left,c.right); return next.some(Boolean)?next:null })
    }
  }
  set(name,value,live) {
    if (this.ed.isDestroyed) return
    const {tr}=this.ed.state, start=this.start
    for (const c of cellsOf(this.node)) {
      const v=value(c)
      if (String(v)!==String(c.attrs[name])) tr.setNodeAttribute(start+c.pos,name,v)
    }
    if (live) tr.setMeta('addToHistory',false).setMeta('preventUpdate',true)
    else closeHistory(tr)
    if (tr.docChanged) this.ed.view.dispatch(tr)
  }
  pick(axis,i,extend) {
    const {state,view}=this.ed, map=TableMap.get(this.node)
    const cell=state.doc.resolve(this.start+map.map[axis==='col'?i:i*map.width])
    const anchor=extend&&state.selection.$anchorCell
    picked=axis
    view.focus()
    view.dispatch(state.tr.setSelection(CellSelection[axis+'Selection'](anchor&&anchor.start(-1)===this.start?anchor:cell,cell)))
  }
  more(parent,axis) {
    const col=axis==='col', bar=el(parent,'i','grow '+axis,'+')
    bar.title='Add '+(col?'column':'row')+' · drag to add several'
    bar.onpointerdown=e=>{
      const z=this.zoom
      let count=1
      drag(e,(dx,dy)=>{
        const d=(col?dx:dy)/z
        count=clamp(Math.round(d/(col?70:32)),1,30)
        bar.style.setProperty('--grow',Math.max(0,d)+'px')
        bar.textContent='+'+(count>1?count:'')
      },()=>{
        bar.style.removeProperty('--grow')
        bar.textContent='+'
        if (this.ed.isDestroyed) return
        insert(this.ed,axis,this.start,this.at[axis].length-1,count)
        if (col) requestAnimationFrame(()=>this.scroll.scrollLeft=1e6)
      })
    }
  }
}

export const inside=$p=>{ for (let d=$p.depth;d;d--) if ($p.node(d).type.name==='table') return d }
function active({view,state:{selection:{$headCell,$from}}}) {
  const d=inside($from)
  return d?view.nodeDOM($headCell?.pos??$from.before(d+2)):null
}
function show(cell) {
  const box=cell.closest('.tableWrapper'), {offsetLeft:left,offsetWidth:width}=cell
  box.scrollLeft=Math.min(left-24,Math.max(left+width+24-box.clientWidth,box.scrollLeft))
}
const whole=(sel,axis)=>sel instanceof CellSelection&&sel[axis==='col'?'isColSelection':'isRowSelection']()
function axisOf(sel) {
  const both=['col','row'].filter(axis=>whole(sel,axis))
  return both.includes(picked)?picked:both[0]
}
function removeTable(ed) {
  const {$from}=ed.state.selection, at=$from.before(inside($from)), table=ed.state.doc.nodeAt(at)
  ed.view.dispatch(closeHistory(ed.state.tr))
  toast('Table deleted',false,8000,'Undo',()=>{
    let back=ed.isDestroyed
    if (!back) ed.state.doc.descendants(n=>{ back||=n.eq(table) })
    if (!back) ed.chain().focus().insertContentAt(Math.min(at,ed.state.doc.content.size),table.toJSON()).run()
  })
  return ed.chain().focus().deleteTable().run()
}
function remove(ed,axis) {
  const rect=selectedRect(ed.state), col=axis==='col'
  if (col?rect.right-rect.left===rect.map.width:rect.bottom-rect.top===rect.map.height) return removeTable(ed)
  return ed.chain().focus()[col?'deleteColumn':'deleteRow']().run()
}
const quote=text=>/[\t\n"]/.test(text)?'"'+text.replaceAll('"','""')+'"':text
export function sheet(slice,{state}) {
  if (!(state.selection instanceof CellSelection)) return ''
  const rows=[]
  slice.content.descendants(n=>{
    if (n.type.name==='tableRow') rows.push(n.children.map(c=>quote(c.textBetween(0,c.content.size,'\n','\n'))).join('\t'))
    return n.type.name==='table'
  })
  return rows.join('\n')
}
function pasteSheet(view,e) {
  const data=e.clipboardData, text=data?.getData('text/plain').replace(/\r\n?/g,'\n').replace(/\n+$/,'')
  if (!text||data.getData('text/html')||/^\t/.test(text)||view.state.selection.$from.parent.type.spec.code) return false
  const rows=[[]]
  for (const [,cell,end] of text.matchAll(/("(?:[^"]|"")*"|[^\t\n]*)(\t|\n|$)/g)) {
    rows.at(-1).push(cell.replace(/^"([^]*)"$/,(_,text)=>text.replaceAll('""','"')))
    if (end==='\n') rows.push([])
    if (!end) break
  }
  if (rows[0].length<2||rows.some(r=>r.length!==rows[0].length)) return false
  const cell=text=>'<td>'+text.split('\n').map(line=>'<p>'+escapeHtml(line)+'</p>').join('')+'</td>'
  return view.pasteHTML('<table>'+rows.map(r=>'<tr>'+r.map(cell).join('')+'</tr>').join('')+'</table>',new ClipboardEvent('paste',{clipboardData:new DataTransfer()}))
}
export const DataTable=Table.extend({
  addNodeView:()=>({node,editor,getPos})=>new Grid(node,editor,getPos),
  addProseMirrorPlugins() {
    const ed=this.editor
    return [...this.parent(),new Plugin({view({dom}) {
      let keyed, was
      for (const type of ['keydown','pointerdown']) dom.addEventListener(type,()=>keyed=type==='keydown',true)
      return {update() {
        const cell=active(ed)
        if (cell&&cell!==was&&keyed) show(cell)
        was=cell
      }}
    },props:{handlePaste:pasteSheet,decorations:({doc,selection:{$from}})=>{
      const d=inside($from)
      return d&&DecorationSet.create(doc,[Decoration.node($from.before(d),$from.after(d),{class:'on'})])
    }}})]
  },
  addKeyboardShortcuts() {
    const erase=()=>{ const axis=axisOf(this.editor.state.selection); return !!axis&&remove(this.editor,axis) }
    return {...this.parent(),Backspace:erase,Delete:erase}
  },
  addInputRules() {
    const {nodes}=this.editor.schema
    const cell=(type,text)=>type.create(null,nodes.paragraph.create(null,text?this.editor.schema.text(text):null))
    return [/^\|\|\|$/,/^\|(.+)\|\s*\n$/].map((find,typed)=>new InputRule({find,handler:({state,range,match})=>{
      const {tr}=state, $p=state.doc.resolve(range.from), i=$p.index(-1)
      if (inside($p)||range.to<$p.end()||!$p.node(-1).canReplaceWith(i,i+1,nodes.table)) return null
      const head=typed?match[1].split('|').map(t=>t.trim()):['','','']
      const rows=[head.map(t=>cell(typed?nodes.tableHeader:nodes.tableCell,t)),...Array(typed?1:2).fill(head.map(()=>cell(nodes.tableCell)))]
      const table=nodes.table.create(null,rows.map(r=>nodes.tableRow.create(null,r)))
      const at=$p.before()
      tr.replaceWith(at,$p.after(),table)
      tr.setSelection(TextSelection.near(tr.doc.resolve(at+2+(typed?table.firstChild.nodeSize:0)))).scrollIntoView()
    }}))
  }
})

const fills={'No fill':null,'Blue fill':'rgba(99,154,251,.25)','Green fill':'rgba(80,190,120,.25)','Yellow fill':'rgba(230,180,60,.28)','Red fill':'rgba(240,100,100,.25)','Purple fill':'rgba(165,115,245,.25)'}
export function tableMenu() {
  const bar=el(null,'div','selectionBar tableBar')
  bar.setAttribute('role','toolbar')
  bar.setAttribute('aria-label','Table')
  bar.onmousedown=e=>e.preventDefault()
  function draw(ed) {
    const axis=axisOf(ed.state.selection), col=axis==='col', name=col?'column':'row'
    const add=after=>()=>{
      const r=selectedRect(ed.state)
      insert(ed,axis,r.tableStart,col?after?r.right:r.left:after?r.bottom:r.top)
    }
    bar.replaceChildren()
    if (axis) {
      button(bar,col?BetweenVerticalStart:BetweenHorizontalStart,col?'Insert left':'Insert above',add(false))
      button(bar,col?BetweenVerticalEnd:BetweenHorizontalEnd,col?'Insert right':'Insert below',add(true))
    }
    if (axis) button(bar,Trash2,'Delete '+name,()=>remove(ed,axis),'danger')
    button(bar,Heading,'Header',()=>ed.commands.toggleHeaderCell())
    for (const [title,color] of Object.entries(fills)) button(bar,'',title,()=>ed.commands.setCellAttribute('background',color),'swatch').style.color=color?color.replace(/[^,]+\)$/,'1)'):'transparent'
    button(bar,TextAlignCenter,'Align',()=>{
      const sides=['left','center','right'], now=sides.findIndex(textAlign=>ed.isActive({textAlign}))
      ed.commands.setTextAlign(sides[(Math.max(0,now)+1)%3])
    })
    if (ed.can().mergeOrSplit()) button(bar,TableCellsMerge,'Merge or split',()=>ed.commands.mergeOrSplit())
    button(bar,Grid2x2X,'Delete table',()=>removeTable(ed),'danger')
  }
  let current
  return BubbleMenu.extend({name:'tableMenu'}).configure({
    getReferencedVirtualElement:()=>{
      const cells=[...current.view.dom.querySelectorAll('.selectedCell')].map(c=>c.getBoundingClientRect())
      const box=current.view.dom.querySelector('.grid.on')?.getBoundingClientRect()
      if (!box||!cells.length) return null
      const left=Math.max(box.left,Math.min(...cells.map(c=>c.left))), right=Math.min(box.right,Math.max(...cells.map(c=>c.right)))
      const near=box.top<48, top=near?Math.min(...cells.map(c=>c.top)):box.top, bottom=near?Math.max(...cells.map(c=>c.bottom)):box.bottom
      return {getBoundingClientRect:()=>new DOMRect(left,top,Math.max(0,right-left),bottom-top)}
    },
    element:bar,pluginKey:'tableMenu',updateDelay:80,appendTo:()=>document.body,
    shouldShow:({editor,view,state})=>{
      const show=state.selection instanceof CellSelection&&view.hasFocus()
      if (show) draw(current=editor)
      return show
    },
    options:{strategy:'fixed',placement:'top',offset:4,flip:true,shift:{padding:8,crossAxis:true}}
  })
}
export function addTable(ed) {
  const d=inside(ed.state.selection.$from)
  if (!d) return ed.chain().focus().insertTable({rows:3,cols:3,withHeaderRow:false}).run()
  const {$from}=ed.state.selection
  ed.chain().focus().setCellSelection({anchorCell:$from.before(Math.min($from.depth,d+2))}).run()
}
