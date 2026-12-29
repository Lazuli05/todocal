import { InputRule } from '@tiptap/core'
import { Table, TableView } from '@tiptap/extension-table'
import { BubbleMenu } from '@tiptap/extension-bubble-menu'
import { Fragment } from '@tiptap/pm/model'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'
import { CellSelection, TableMap, addColumn, addRow, moveTableColumn, moveTableRow, selectedRect } from '@tiptap/pm/tables'
import { BetweenHorizontalStart, BetweenHorizontalEnd, BetweenVerticalStart, BetweenVerticalEnd, Columns2, Rows2, Heading, TextAlignCenter, TableCellsMerge, Trash2, Grid2x2X } from 'lucide'
import { el, button, drag, toolbox } from './ui'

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
const spanned=(widths,c)=>{
  const own=widths.slice(c.left,c.right)
  return own.some(Boolean)?own:null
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
function subdivide(ed,axis) {
  const {state,view}=ed, rect=selectedRect(state), {table,tableStart:start,map}=rect, col=axis==='col'
  const [from,to]=col?['left','right']:['top','bottom'], picked=new Set(map.cellsInRect(rect)), cells=cellsOf(table)
  const twice=new Set(cells.filter(c=>picked.has(c.pos)&&c[to]-c[from]===1).map(c=>c[from]))
  const at=i=>i+[...twice].filter(n=>n<i).length
  const old=widthsOf(table), widths=[], wide=[]
  if (col) for (const c of cells) if (c.right-c.left===1) wide[c.left]??=view.nodeDOM(start+c.pos)?.offsetWidth
  old.forEach((w,i)=>widths.push(...col&&twice.has(i)?Array(2).fill(Math.max(least,Math.round((w||wide[i]||120)/2))):[w]))
  const {paragraph}=state.schema.nodes, rows=Array.from({length:map.height+(col?0:twice.size)},()=>[]), parts=[]
  for (const c of cells) {
    const box={left:c.left,right:c.right,top:c.top,bottom:c.bottom}, node=table.nodeAt(c.pos)
    box[from]=at(c[from])
    box[to]=at(c[to])
    const put=(box,content,height)=>{
      const part={box,chosen:picked.has(c.pos),node:node.type.create({...node.attrs,height,colspan:box.right-box.left,rowspan:box.bottom-box.top,colwidth:spanned(widths,box)},content,node.marks)}
      rows[box.top].push(part)
      parts.push(part)
    }
    if (!picked.has(c.pos)) { put(box,node.content,node.attrs.height); continue }
    const mid=c[to]-c[from]===1?box[from]+1:at(c[from]+((c[to]-c[from])>>1)), height=node.attrs.height&&!col?Math.max(24,Math.round(node.attrs.height/2)):node.attrs.height
    put({...box,[to]:mid},node.content,height)
    put({...box,[from]:mid},paragraph.create(),height)
  }
  const next=table.copy(Fragment.from(rows.map(row=>state.schema.nodes.tableRow.create(null,row.sort((a,b)=>a.box.left-b.box.left).map(p=>p.node)))))
  const {tr}=state, grid=TableMap.get(next), chosen=parts.filter(p=>p.chosen).map(p=>p.box)
  tr.replaceWith(start,start+table.content.size,next.content)
  const cell=(row,column)=>tr.doc.resolve(start+grid.map[row*grid.width+column])
  const first=cell(Math.min(...chosen.map(b=>b.top)),Math.min(...chosen.map(b=>b.left)))
  if (!(state.selection instanceof CellSelection)) tr.setSelection(TextSelection.near(tr.doc.resolve(first.pos+1)))
  else tr.setSelection(new CellSelection(first,cell(Math.max(...chosen.map(b=>b.bottom))-1,Math.max(...chosen.map(b=>b.right))-1)))
  view.dispatch(closeHistory(tr))
  view.focus()
}
const coarse=matchMedia('(pointer:coarse)')
const inserts={
  row:[[BetweenHorizontalStart,'above','top'],[BetweenHorizontalEnd,'below','bottom']],
  col:[[BetweenVerticalStart,'left','left'],[BetweenVerticalEnd,'right','right']]
}
const nameOf=axis=>axis==='col'?'column':'row'
const countOf=(rect,axis)=>axis==='col'?rect.right-rect.left:rect.bottom-rect.top
const spansAll=(rect,axis)=>countOf(rect,axis)===rect.map[axis==='col'?'width':'height']
function insertAt(ed,axis,side) {
  const rect=selectedRect(ed.state), {table,tableStart:start,map}=rect, at=rect[side]
  if (whole(ed.state.selection,axis)) return insert(ed,axis,start,at)
  const col=axis==='col', [from,to]=col?['left','right']:['top','bottom']
  const index=side===to?at-1:at
  const cells=cellsOf(table).filter(c=>c[from]<=index&&index<c[to])
  // At the outer edge of a subdivision, its enclosing cells end here too.
  const enclosing=c=>c[from]<=rect[from]&&c[to]>=rect[to]&&(c[from]<rect[from]||c[to]>rect[to])
  if (!cells.some(enclosing)) return insert(ed,axis,start,at)
  const extend=c=>enclosing(c)||c[from]<at&&at<c[to]
  const {tr}=ed.state
  if (col) {
    const widths=widthsOf(table), width=widths.every(Boolean)?120:0
    widths.splice(at,0,width)
    // Work from the bottom up so inserts leave earlier positions unchanged.
    for (const c of cells.reverse()) {
      if (extend(c)) {
        const colwidth=spanned(widths,{left:c.left,right:c.right+1})
        tr.setNodeMarkup(start+c.pos,null,{...c.attrs,colspan:c.attrs.colspan+1,colwidth})
      } else {
        const blank=table.nodeAt(c.pos).type.createAndFill({rowspan:c.attrs.rowspan,colwidth:width?[width]:null})
        tr.insert(start+map.positionAt(c.top,at,table),blank)
      }
    }
  } else {
    const blanks=[]
    let pos=start
    for (let i=0;i<at;i++) pos+=table.child(i).nodeSize
    for (const c of cells.sort((a,b)=>a.left-b.left)) {
      const {rowspan,colspan,colwidth}=c.attrs
      if (extend(c)) {
        tr.setNodeAttribute(start+c.pos,'rowspan',rowspan+1)
        // Inserting above a cell that starts here moves its origin to the new row.
        if (c.top===at) blanks.push(tr.doc.nodeAt(start+c.pos))
      } else blanks.push(table.nodeAt(c.pos).type.createAndFill({colspan,colwidth}))
    }
    for (const c of cells.reverse()) if (enclosing(c)&&c.top===at)
      tr.delete(start+c.pos,start+c.pos+table.nodeAt(c.pos).nodeSize)
    tr.insert(pos,ed.state.schema.nodes.tableRow.create(null,blanks))
  }
  ed.view.dispatch(closeHistory(tr))
}
const splits=[[Columns2,'Split into columns','col'],[Rows2,'Split into rows','row']]
function cellDeletion(ed,rect) {
  const {table,tableStart:start,map,left,right,top,bottom}=rect
  const pos=map.map[top*map.width+left], cell=map.findCell(pos)
  if (cell.right!==right||cell.bottom!==bottom||cell.left!==left||cell.top!==top) return
  // Only a neighbor sharing the entire edge can fill the gap without splitting.
  for (const [x,y,horizontal] of [[left-1,top,true],[right,top,true],[left,top-1,false],[left,bottom,false]]) {
    if (x<0||x>=map.width||y<0||y>=map.height) continue
    const other=map.map[y*map.width+x], box=map.findCell(other)
    if (horizontal ? box.top!==top||box.bottom!==bottom : box.left!==left||box.right!==right) continue
    // Collapse a redundant row when every other cell already spans both rows.
    if (!horizontal&&bottom-top===1&&map.map.slice(top*map.width,bottom*map.width)
      .every((p,i)=>p===pos||p===map.map[y*map.width+i])) return ()=>remove(ed,'row')
    return ()=>{
      const {tr}=ed.state, neighbor=table.nodeAt(other)
      const bounds={left:Math.min(left,box.left),right:Math.max(right,box.right)}
      const attrs={...neighbor.attrs,colspan:bounds.right-bounds.left,
        rowspan:Math.max(bottom,box.bottom)-Math.min(top,box.top),colwidth:spanned(widthsOf(table),bounds)}
      const first=Math.min(pos,other), last=Math.max(pos,other)
      tr.delete(start+last,start+last+table.nodeAt(last).nodeSize)
      tr.replaceWith(start+first,start+first+table.nodeAt(first).nodeSize,neighbor.type.create(attrs,neighbor.content,neighbor.marks))
      tr.setSelection(TextSelection.near(tr.doc.resolve(start+first+1)))
      ed.view.dispatch(closeHistory(tr))
      ed.view.focus()
    }
  }
}
function cellMenu(ed,e) {
  const {view}=ed, cell=e.target.closest?.('td,th')
  if (!cell||!view.dom.contains(cell)||e.pointerType==='touch') return false
  const {selection,doc}=ed.state
  if (selection instanceof TextSelection&&!selection.empty&&cell.contains(view.domAtPos(selection.from).node)) return false
  e.preventDefault()
  if (!cell.matches('.selectedCell')&&active(ed)!==cell||selection instanceof CellSelection&&!cell.matches('.selectedCell')) view.dispatch(ed.state.tr.setSelection(TextSelection.near(doc.resolve(view.posAtDOM(cell,0)))))
  openMenu(ed,e)
  return true
}
function openMenu(ed,e) {
  const open=()=>{
    if (ed.isDestroyed) return
    const box=el(document.body,'div','menu')
    box.popover='auto'
    box.onmousedown=e=>e.preventDefault()
    box.addEventListener('toggle',e=>e.newState==='closed'&&box.remove())
    const act=(icon,title,run)=>{
      const item=button(box,icon,title,()=>{ box.hidePopover(); run() })
      item.append(el(null,'span','',title))
      return item
    }
    const rect=selectedRect(ed.state), picked=['row','col'].filter(axis=>whole(ed.state.selection,axis)), axes=picked.length===1?picked:['row','col']
    for (const axis of axes) for (const [icon,where,side] of inserts[axis]) act(icon,'Insert '+nameOf(axis)+' '+where,()=>{ insertAt(ed,axis,side); ed.view.focus() })
    el(box,'hr')
    for (const [icon,title,axis] of splits) act(icon,title,()=>subdivide(ed,axis))
    if (ed.can().mergeCells()) act(TableCellsMerge,'Merge cells',()=>ed.chain().focus().mergeCells().run())
    el(box,'hr')
    const deleteCell=!picked.length&&cellDeletion(ed,rect)
    if (deleteCell) act(Trash2,'Delete cell',deleteCell).classList.add('danger')
    for (const axis of axes) if (!spansAll(rect,axis)) {
      const count=countOf(rect,axis)
      act(Trash2,'Delete '+(count>1?count+' '+nameOf(axis)+'s':nameOf(axis)),()=>remove(ed,axis)).classList.add('danger')
    }
    if (axes.some(axis=>spansAll(rect,axis))) act(Grid2x2X,'Delete table',()=>removeTable(ed)).classList.add('danger')
    box.showPopover()
    box.style.left=clamp(e.clientX,8,innerWidth-box.offsetWidth-8)+'px'
    box.style.top=clamp(e.clientY,8,innerHeight-box.offsetHeight-8)+'px'
  }
  e.buttons?addEventListener('pointerup',()=>setTimeout(open),{once:true}):open()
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
    const col=axis==='col', name=col?'column':'row', attr=col?'colwidth':'height'
    const handle=el(this[axis].handles,'i','track '+axis), edge=el(this[axis].edges,'i','edge '+axis)
    handle.title='Select '+name+' · drag to move'
    edge.title='Drag to resize · double-click to '+(col?'fit':'reset')
    handle.oncontextmenu=e=>{
      e.preventDefault()
      if (e.pointerType!=='touch') openMenu(this.ed,e)
    }
    handle.onpointerdown=e=>{
      if (e.button===2) {
        e.preventDefault()
        if (!this.holds(axis,i)) this.pick(axis,i)
        return
      }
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
        return spanned(widths.map((w,k)=>k===i?size:k<i?w||at[k+1]-at[k]:w),c)
      }
      drag(e,(dx,dy)=>{
        size=Math.round(clamp(at[i+1]-at[i]+(col?dx:dy)/z,col?least:24,col?2000:1200))
        this.set(attr,value,true)
      },()=>{
        if (!size) return
        this.set(attr,c=>old.find(o=>o.pos===c.pos)?.attrs[attr],true)
        this.set(attr,value)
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
      this.set('colwidth',c=>spanned(widths,c))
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
  holds(axis,i) {
    const {state}=this.ed
    if (!whole(state.selection,axis)) return false
    const rect=selectedRect(state), [from,to]=axis==='col'?['left','right']:['top','bottom']
    return rect.tableStart===this.start&&rect[from]<=i&&i<rect[to]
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
function removeSubdivision(ed,rect,axis) {
  const {table,tableStart:start,map}=rect, col=axis==='col'
  const [from,to,low,high]=col?['left','right','top','bottom']:['top','bottom','left','right']
  const cells=cellsOf(table), band=cells.filter(c=>c[from]<rect[to]&&c[to]>rect[from])
  // A cell crossing the deletion boundary separates independently split groups.
  let lo=0, hi=col?map.height:map.width
  const crosses=c=>c[from]<rect[from]||c[to]>rect[to]
  for (const c of band) if (crosses(c)) {
    if (c[high]<=rect[low]) lo=Math.max(lo,c[high])
    if (c[low]>=rect[high]) hi=Math.min(hi,c[low])
  }
  const inside=c=>lo<=c[low]&&c[high]<=hi
  // The native command already shrinks spans correctly if nothing else would be lost.
  if (!band.some(c=>!inside(c)&&!crosses(c))) return false
  const removed=new Set(band.filter(c=>inside(c)&&!crosses(c)))
  const widths=widthsOf(table), rows=Array.from({length:map.height},()=>[])
  // Extend the adjacent strip into the gap. Its own splits may differ from the deleted ones.
  const adjacent=cells.filter(c=>inside(c)&&(c[to]===rect[from]||c[from]===rect[to]))
  // Find a complete cover before editing so an irregular merge cannot leave holes.
  const next=new Map()
  for (const c of adjacent.sort((a,b)=>b[low]-a[low]))
    if (c[high]===hi||next.has(c[high])) next.set(c[low],c)
  const expanded=new Set()
  for (let c=next.get(lo);c;c=next.get(c[high])) expanded.add(c)
  if (!expanded.size||band.some(c=>inside(c)&&crosses(c))) {
    toast('Split the neighboring merged cells before deleting this '+nameOf(axis))
    return true
  }
  for (const c of cells) {
    if (removed.has(c)) continue
    let node=table.nodeAt(c.pos), box=c
    if (expanded.has(c)) {
      box={...c,[from]:Math.min(rect[from],c[from]),[to]:Math.max(rect[to],c[to])}
      const attrs={...node.attrs,rowspan:box.bottom-box.top,colspan:box.right-box.left,colwidth:spanned(widths,box)}
      node=node.type.create(attrs,node.content,node.marks)
    }
    rows[box.top].push({left:box.left,node})
  }
  const content=Fragment.from(rows.map((row,i)=>table.child(i).copy(Fragment.from(row.sort((a,b)=>a.left-b.left).map(c=>c.node)))))
  const {tr}=ed.state
  tr.replaceWith(start,start+table.content.size,content)
  const grid=TableMap.get(tr.doc.nodeAt(start-1))
  tr.setSelection(TextSelection.near(tr.doc.resolve(start+grid.map[rect.top*grid.width+rect.left]+1)))
  ed.view.dispatch(closeHistory(tr))
  ed.view.focus()
  return true
}
function remove(ed,axis) {
  const rect=selectedRect(ed.state)
  if (spansAll(rect,axis)) return removeTable(ed)
  if (!whole(ed.state.selection,axis)&&removeSubdivision(ed,rect,axis)) return true
  return ed.chain().focus()[axis==='col'?'deleteColumn':'deleteRow']().run()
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
    },props:{handlePaste:pasteSheet,handleDOMEvents:{
      mousedown:(view,e)=>{ if (e.button===2&&e.target.closest?.('.selectedCell')) { e.preventDefault(); return true } return false },
      contextmenu:(view,e)=>cellMenu(ed,e)
    },decorations:({doc,selection:{$from}})=>{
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
  const bar=toolbox('selectionBar tableBar','Table')
  function draw(ed) {
    const axis=axisOf(ed.state.selection)
    bar.replaceChildren()
    if (axis) for (const [icon,where,side] of inserts[axis]) button(bar,icon,'Insert '+where,()=>insertAt(ed,axis,side))
    button(bar,Heading,'Header',()=>ed.commands.toggleHeaderCell())
    for (const [title,color] of Object.entries(fills)) button(bar,'',title,()=>ed.commands.setCellAttribute('background',color),'swatch').style.color=color?color.replace(/[^,]+\)$/,'1)'):'transparent'
    button(bar,TextAlignCenter,'Align',()=>{
      const sides=['left','center','right'], now=sides.findIndex(textAlign=>ed.isActive({textAlign}))
      ed.commands.setTextAlign(sides[(Math.max(0,now)+1)%3])
    })
    if (ed.can().mergeOrSplit()) button(bar,TableCellsMerge,'Merge or split',()=>ed.commands.mergeOrSplit())
    if (coarse.matches) for (const [icon,title,axis] of splits) button(bar,icon,title,()=>subdivide(ed,axis))
    button(bar,Grid2x2X,'Delete table',()=>removeTable(ed),'danger')
    if (axis) button(bar,Trash2,'Delete '+nameOf(axis),()=>remove(ed,axis),'danger')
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
