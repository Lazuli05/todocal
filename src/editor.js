import { Editor, Extension, Mark, InputRule, markInputRule, getHTMLFromFragment, getSchema, posToDOMRect } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import { Plugin, TextSelection, NodeSelection } from '@tiptap/pm/state'
import { closeHistory } from '@tiptap/pm/history'
import { DOMParser as Reader, Fragment, Slice } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Bold, Italic, Underline, Strikethrough, List, ListOrdered, ListChecks, AlignCenter, AlignLeft, AlignRight, ImagePlus, Table2, AtSign, RemoveFormatting, Minus, Plus, ChevronRight, Heading1, Heading2, Heading3, Palette, Undo2, Redo2, Ellipsis } from 'lucide'
import { Highlighter, TextQuote, Code, Link, Captions, Trash2, GripVertical, ArrowUp, ArrowDown } from 'lucide'
import { $, el, template, button, field, drag, toolbox, mobile } from './ui'
import { choose, Reference, dates, links, web } from './dates'
import { addImages, pickImage, Picture, Uploads } from './images'
import { DataTable, sheet, tableMenu, inside, addTable as table } from './table'
import { Suggest, suggest, starts } from './suggest'
import { blocks as write, copied, marked, tidy, toHtml } from './markdown'
export { picture, pickImage } from './images'

const Highlight=Mark.create({
  name:'highlight',
  parseHTML:()=>[{tag:'mark'}],
  renderHTML:()=>['mark',0],
  addInputRules() { return [markInputRule({find:/(?:^|\s)(==(?![\s=])([^=]+)(?<!\s)==)$/,type:this.type})] },
  addKeyboardShortcuts() { return {'Mod-Shift-h':()=>this.editor.commands.toggleMark('highlight')} }
})
function units(parent,start=0) {
  const out=[]
  let level=0
  parent.forEach((node,at)=>{
    const h=node.type.name==='heading'&&node.attrs.level, from=start+at, to=from+node.nodeSize
    if (h&&h<=level) level=0
    if (level) out.at(-1).to=to
    else {
      out.push({node,from,to})
      if (h&&node.attrs.closed) level=h
    }
  })
  return out
}
function siblings($p,max=$p.depth) {
  let depth=0
  for (let i=1;i<=max&&$p.node(i).type.name!=='table';i++) if (/List$/.test($p.node(i).type.name)) depth=i
  const list=units($p.node(depth),$p.start(depth))
  return {depth,list,at:list.findLastIndex(u=>u.from<=$p.pos)}
}
function shift(ed,list,a,b,goal) {
  const {tr,doc,selection}=ed.state, {from}=list[a], {to}=list[b], next=list[goal]?.from??list.at(-1).to, by=next>from?next-to:next-from
  const held=new Map(units(doc).map(u=>[u.node,u.to-u.from]))
  tr.delete(from,to).insert(from+by,doc.slice(from,to).content)
  for (let u;u=units(tr.doc).find(({node,from,to})=>node.attrs.closed&&held.get(node)!==to-from);) tr.setNodeAttribute(u.from,'closed',false)
  if (selection.from>=from&&selection.to<=to) tr.setSelection(selection.node?NodeSelection.create(tr.doc,selection.from+by):TextSelection.between(tr.doc.resolve(selection.anchor+by),tr.doc.resolve(selection.head+by)))
  ed.view.dispatch(tr.scrollIntoView())
  return true
}
function move(ed,dir) {
  const {$from,$to}=ed.state.selection
  for (let max=$from.sharedDepth($to.pos);max>=0;) {
    const {list,at,depth}=siblings($from,max), end=list.findIndex(u=>$to.pos<=u.to), goal=dir<0?at-1:end+2
    if (goal>=0&&goal<=list.length) return shift(ed,list,at,end,goal)
    if (list.length>1||!depth) break
    max=depth-1
  }
  return true
}
function mover(host,ed) {
  const grip=button(host,GripVertical,'Drag to move, click to select',()=>{},'move'), line=el(host,'i','dropLine'), {view}=ed, {dom}=view
  const box=u=>view.nodeDOM(u.from).getBoundingClientRect(), hide=()=>grip.classList.remove('shown')
  let now
  grip.tabIndex=-1
  host.addEventListener('pointerleave',()=>line.matches('.shown')||hide())
  ed.on('update',hide)
  host.addEventListener('pointermove',e=>{
    if (e.buttons||e.pointerType==='touch'||grip.contains(e.target)) return
    const area=dom.getBoundingClientRect(), left=parseFloat(getComputedStyle(dom).paddingLeft)
    const hit=view.posAtCoords({left:clamp(e.clientX,area.left+left+2,area.right-left),top:e.clientY})
    if (!hit) return hide()
    now=siblings(ed.state.doc.resolve(hit.inside<0?hit.pos:hit.inside))
    const u=now.list[now.at], r=u&&box(u)
    if (!r||!u.node.isLeaf&&!u.node.textContent&&now.list.length<2||e.clientY>r.bottom+9) return hide()
    const tall=u.node.type.name==='heading'?r.height:Math.min(r.height,parseFloat(getComputedStyle(dom).lineHeight))
    grip.classList.add('shown')
    grip.style.top=r.top-host.getBoundingClientRect().top+(tall-grip.offsetHeight)/2+'px'
    grip.style.left=dom.offsetLeft+left-34/14*parseFloat(getComputedStyle(document.documentElement).fontSize)+'px'
  })
  grip.onpointerdown=e=>{
    if (e.button) return
    const {doc}=ed.state, {list,at}=now, scroller=host.parentNode
    let goal
    drag(e,(dx,dy)=>{
      const y=e.clientY+dy, area=scroller.getBoundingClientRect(), base=host.getBoundingClientRect()
      if (ed.isDestroyed||doc!==ed.state.doc||goal==null&&Math.abs(dy)<4) return
      scroller.scrollTop+=y<area.top+32?-12:y>area.bottom-32?12:0
      const rects=list.map(box), first=rects[0]
      goal=rects.filter(r=>r.top+r.height/2<y).length
      line.classList.add('shown')
      Object.assign(line.style,{left:first.left-base.left+'px',width:first.width+'px',top:(rects[goal]?.top??rects.at(-1).bottom)-base.top+'px'})
    },()=>{
      line.classList.remove('shown')
      if (ed.isDestroyed||doc!==ed.state.doc) return
      const {from,to,node}=list[at]
      if (goal==null) {
        ed.view.dispatch(ed.state.tr.setSelection(node.isLeaf?NodeSelection.create(doc,from):TextSelection.between(doc.resolve(from+1),doc.resolve(to-1))))
        ed.commands.focus()
      } else if (goal!==at&&goal!==at+1) shift(ed,list,at,at,goal)
      hide()
    })
  }
}
function decorate(doc,hint) {
  const set=[]
  if (hint&&doc.childCount===1&&doc.firstChild.type.name==='paragraph'&&!doc.firstChild.content.size) set.push(Decoration.node(0,2,{'data-hint':hint}))
  for (const {node,from,to} of units(doc)) {
    if (to>from+node.nodeSize) doc.nodesBetween(from,to,(n,pos)=>{ if (pos>from) set.push(Decoration.node(pos,pos+n.nodeSize,{class:'folded'})); return false })
    if (node.type.name==='heading') set.push(Decoration.widget(from+1,(view,getPos)=>{
      const b=button(null,ChevronRight,node.attrs.closed?'Expand section':'Fold section',()=>{
        const p=getPos()-1
        const tr=view.state.tr.setNodeAttribute(p,'closed',!node.attrs.closed)
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc,p+1)))
      },node.attrs.closed?'fold closed':'fold')
      b.contentEditable='false'
      b.onmousedown=e=>e.preventDefault()
      return b
    },{side:-1,key:'fold'+node.attrs.closed,stopEvent:()=>true}))
  }
  return DecorationSet.create(doc,set)
}
const Controls=Extension.create({
  name:'controls',priority:1100,
  addOptions:()=>({hint:''}),
  addGlobalAttributes:()=>[
    {types:['heading'],attributes:{closed:{default:false,keepOnSplit:false,parseHTML:e=>e.hasAttribute('data-closed')||e.classList.contains('folded'),renderHTML:a=>a.closed?{'data-closed':'1'}:{}}}},
    {types:['tableCell','tableHeader'],attributes:{
      background:{default:null,parseHTML:e=>e.style.backgroundColor,renderHTML:a=>a.background?{style:'background-color:'+a.background}:{}},
      height:{default:null,parseHTML:e=>parseInt(e.style.height)||null,renderHTML:a=>a.height?{style:'height:'+Number(a.height)+'px'}:{}}
    }}
  ],
  addProseMirrorPlugins() {
    const {schema}=this.editor, {hint}=this.options
    return [new Plugin({appendTransaction(trs,old,{doc,tr,selection:{$from}}) {
      const was=old.selection.$from
      if (!trs.some(t=>t.docChanged)||trs.some(t=>t.getMeta('preventUpdate'))||$from.depth!==1||was.depth!==1||was.parent.type.name!=='heading'||was.before()!==$from.before()) return
      const fold=units(doc).find(u=>u.from<$from.before()&&u.to>$from.pos)
      if (fold) return tr.setNodeAttribute(fold.from,'closed',false)
    },props:{
      decorations:s=>decorate(s.doc,hint),
      clipboardTextSerializer:(slice,view)=>sheet(slice,view)||copied(slice),
      clipboardTextParser(text,$at,plain) {
        if (plain||!marked(text,$at.parent.content.size)) return
        return Slice.maxOpen(Reader.fromSchema(schema).parse(template(toHtml(text)).content,{preserveWhitespace:true}).content,true)
      },
      transformPastedHTML:tidy,
      handlePaste(view,e) {
        view.dispatch(closeHistory(view.state.tr))
        const {selection:{$from,$to,empty},schema,tr}=view.state, url=e.clipboardData.getData('text/plain').trim(), name=$from.parent.textBetween($from.parentOffset,$to.parentOffset)
        if (!empty&&$from.sameParent($to)&&!$from.parent.type.spec.code&&/^https?:\/\/\S+$/.test(url)&&name.trim()&&!web(name)) {
          view.dispatch(tr.replaceSelectionWith(schema.nodes.reference.create({kind:'url',url,name}),false))
          return true
        }
        return e.clipboardData.types.includes('vscode-editor-data')&&marked(e.clipboardData.getData('text/plain'))&&view.pasteText(e.clipboardData.getData('text/plain'),e)
      }
    }})]
  },
  addInputRules:()=>[new InputRule({find:/^---\s$/,handler:({state,range})=>{
    const {tr,schema}=state, pos=range.from-1
    tr.replaceWith(pos,range.to+1,[schema.nodes.horizontalRule.create(),schema.nodes.paragraph.create()])
    tr.setSelection(TextSelection.create(tr.doc,pos+2))
  }})],
  addKeyboardShortcuts() {
    const ed=this.editor
    function removeDivider(backward) {
      const {state,view}=ed
      const {$cursor}=state.selection
      if (!$cursor || $cursor.parentOffset!==(backward?0:$cursor.parent.content.size)) return false
      const edge=state.doc.resolve(backward?$cursor.before():$cursor.after())
      const node=backward?edge.nodeBefore:edge.nodeAfter
      if (node?.type!==state.schema.nodes.horizontalRule) return false
      const from=backward?edge.pos-node.nodeSize:edge.pos
      view.dispatch(state.tr.delete(from,from+node.nodeSize).scrollIntoView())
      return true
    }
    return {
      'Ctrl-s':()=>{
        const {$cursor}=ed.state.selection
        if (!$cursor) ed.commands.toggleStrike()
        else {
          let from=$cursor.start(), to=$cursor.end()
          $cursor.parent.forEach((node,offset)=>{
            if (node.type.name!=='hardBreak') return
            const pos=$cursor.start()+offset
            if (pos<$cursor.pos) from=pos+node.nodeSize
            else to=Math.min(to,pos)
          })
          if (from<to) ed.chain().setTextSelection({from,to}).toggleStrike().setTextSelection($cursor.pos).run()
        }
        return true
      },
      'Alt-ArrowUp':()=>move(ed,-1),
      'Alt-ArrowDown':()=>move(ed,1),
      'Mod-Enter':()=>{
        const {tr,doc,selection:{from,to,$from}}=ed.state, tasks=[]
        doc.nodesBetween(from,to,(n,pos)=>{ if (n.type.name==='taskItem'&&from<=pos+1+n.firstChild.nodeSize&&to>pos+1) tasks.push([pos,n]) })
        const checked=!tasks.every(([,n])=>n.attrs.checked)
        for (const [pos] of tasks) tr.setNodeAttribute(pos,'checked',checked)
        if (!tasks.length&&$from.depth===1&&$from.parent.type.name==='heading') tr.setNodeAttribute($from.before(),'closed',!$from.parent.attrs.closed)
        if (tr.docChanged) ed.view.dispatch(tr)
        return tr.docChanged
      },
      Backspace:()=>removeDivider(true)||ed.commands.undoInputRule(),
      Delete:()=>removeDivider(false),
      Escape:()=>{
        const {state}=ed, {$from}=state.selection
        for (let i=$from.depth;i;i--) if ($from.node(i).type.name==='table') {
          const pos=$from.after(i)
          const tr=state.tr
          if (!state.doc.resolve(pos).nodeAfter?.isTextblock) tr.insert(pos,state.schema.nodes.paragraph.create())
          ed.view.dispatch(tr.setSelection(TextSelection.create(tr.doc,pos+1)).scrollIntoView())
          return true
        }
        if (ed.isActive('taskItem')) return ed.commands.liftListItem('taskItem')
        if (ed.isActive('listItem')) return ed.commands.liftListItem('listItem')
        if (ed.isActive('picture')) return ed.commands.setTextSelection(state.selection.to+1)
        ed.view.dispatch(state.tr.setStoredMarks([]))
        return true
      },
      Enter:()=>{
        if (ed.isActive('codeBlock')) return false
        const {state:{tr,doc,schema,selection:{$from,empty}}}=ed, head=$from.parent
        if (empty&&$from.depth===1&&head.attrs.closed&&$from.parentOffset===head.content.size) {
          const {to}=units(doc).find(u=>u.from===$from.before())
          tr.insert(to,schema.nodes.heading.create({level:head.attrs.level}))
          ed.view.dispatch(tr.setSelection(TextSelection.create(tr.doc,to+1)).setStoredMarks([]).scrollIntoView())
          return true
        }
        if (ed.isActive('heading',{closed:true})) ed.commands.updateAttributes('heading',{closed:false})
        queueMicrotask(()=>{
          if (ed.isDestroyed) return
          const {state}=ed, {$from}=state.selection
          if (!$from.parentOffset) {
            const tr=state.tr
            if ($from.parent.attrs.textAlign) tr.setNodeAttribute($from.before(),'textAlign',null)
            ed.view.dispatch(tr.setStoredMarks([]))
          }
        })
        return false
      }
    }
  }
})
export function legacy(html) {
  if (!html) return ''
  if (!html.includes('checklist')&&!html.includes('<div')) return html
  const t=template(html)
  for (const list of t.content.querySelectorAll('ul.checklist')) {
    list.dataset.type='taskList'
    for (const li of list.children) {
      li.dataset.type='taskItem'
      li.dataset.checked=li.classList.contains('done')
      const div=el(null,'div')
      div.append(...li.childNodes)
      li.append(div)
    }
  }
  for (const div of [...t.content.children]) if(div.matches('div')&&!div.querySelector('ul,ol,p,div,table')) {
    const p=el(null,'p')
    p.style.textAlign=div.style.textAlign
    p.innerHTML=div.innerHTML==='<br>'?'':div.innerHTML
    div.replaceWith(p)
  }
  return t.innerHTML
}
const colors={Default:null,Blue:'#639afb',Green:'#45a86b',Yellow:'#c99a2e',Red:'#e0645f',Purple:'#a573f5'}
const paint=color=>c=>color?c.setColor(color):c.unsetColor()
const chain=run=>ed=>run(ed.chain().focus(),ed).run()
const chooseColor=ed=>suggest(ed,Object.entries(colors).map(([name,color])=>({name,color,run:paint(color)})))
const blocks=[
  ...[Heading1,Heading2,Heading3].map((icon,i)=>[icon,'Heading '+(i+1),'h'+(i+1),c=>c.setHeading({level:i+1})]),
  [ListChecks,'Checklist','todo task',c=>c.toggleTaskList()],[List,'Bullets','list',c=>c.toggleBulletList()],[ListOrdered,'Numbered','list',c=>c.toggleOrderedList()],
  [Table2,'Table','grid',c=>c.insertTable({rows:3,cols:3,withHeaderRow:false})],[ImagePlus,'Image','picture photo',(c,ed)=>pickImage(ed.insertImage)],
  [Minus,'Divider','line',c=>c.setHorizontalRule()],[TextQuote,'Quote','',c=>c.toggleBlockquote()],[Code,'Code','',c=>c.toggleCodeBlock()],[AtSign,'Date','page link',c=>c.insertContent('@')]
].map(([icon,name,keys,run])=>({icon,name,keys,run}))
const commands={find:/^\/([\w ]*)$/,items:([,q],{selection:{$from}})=>blocks.filter(b=>starts(b.name+' '+b.keys,q.toLowerCase())&&!(b.name==='Table'&&inside($from)))}
const marks=[
  [Bold,'Bold',chain(c=>c.toggleBold()),'bold'],[Italic,'Italic',chain(c=>c.toggleItalic()),'italic'],[Underline,'Underline',chain(c=>c.toggleUnderline()),'underline'],[Strikethrough,'Strike',chain(c=>c.toggleStrike()),'strike']
]
const lists=[[ListChecks,'Checklist',chain(c=>c.toggleTaskList()),'taskList'],[List,'Bullets',chain(c=>c.toggleBulletList()),'bulletList']]
const headings=[1,2,3].map((level,i)=>[[Heading1,Heading2,Heading3][i],'Heading '+level,chain(c=>c.toggleHeading({level})),'heading',{level}])
const aligns=run=>['left','center','right'].map((align,i)=>[[AlignLeft,AlignCenter,AlignRight][i],'Align '+align,run(align)])
const adjust=change=>chain((c,ed)=>c.command(({tr,state:{selection:{from,node}}})=>{
  if (node?.type.name!=='picture') return false
  for (const [k,v] of Object.entries(change(node.attrs,ed.view.nodeDOM(from)))) tr.setNodeAttribute(from,k,v)
  return true
}))
const resize=by=>adjust((_,{clientWidth:page,firstChild:frame})=>({size:clamp(Math.round(frame.offsetWidth/page*100+by),10,100),page}))
const caption=ed=>ask('Caption',ed.state.selection.node.attrs.caption||'',v=>adjust(()=>({caption:v||null}))(ed))
function link(ed) {
  const {from,to}=ed.state.selection, text=ed.state.doc.textBetween(from,to), known=web(text)
  const put=attrs=>ed.chain().focus().insertContentAt({from,to},{type:'reference',attrs}).run()
  if (known) return put(known)
  ask('Paste a link','',v=>web(v)?put({...web(v),name:text}):v&&toast('That is not a web address.',true))
}
const bars={
  text:[...marks,[Highlighter,'Highlight',chain(c=>c.toggleMark('highlight')),'highlight'],[Palette,'Text color',()=>draw('colors')],...headings,...lists,[Link,'Link',link],[RemoveFormatting,'Clear formatting',chain(c=>c.unsetAllMarks())]],
  colors:Object.entries(colors).map(([name,color])=>[color||'var(--fg)',name+' text',ed=>{ chain(paint(color))(ed); draw('text') }]),
  picture:[...aligns(align=>adjust(()=>({align}))),[Minus,'Smaller',resize(-10)],[Plus,'Larger',resize(10)],[Captions,'Caption',caption],[Trash2,'Delete image',chain(c=>c.deleteSelection())]]
}
const bar=toolbox('selectionBar','Format selection')
let last, pane, shown, pressed
const asking=()=>bar.contains(document.activeElement)
function draw(kind) {
  bar.replaceChildren()
  for (const [icon,title,run,...active] of bars[kind]) {
    const swatch=typeof icon==='string', b=button(bar,swatch?'':icon,title,()=>run(last.editor),['Highlight','Heading 1','Checklist','Link','Smaller','Caption'].includes(title)?'gap':'')
    if (swatch) Object.assign(b,{className:'swatch'}).style.color=icon
    b.active=active
  }
  place()
}
function ask(label,value,done) {
  bar.replaceChildren()
  const input=field(bar,'text',value,undefined,label), ed=last.editor
  const close=keep=>{
    input.onblur=null
    shown=null
    if (ed.isDestroyed) return bar.remove()
    ed.view.focus()
    if (keep) done(input.value.trim())
    place()
  }
  input.placeholder=label
  input.onblur=()=>close()
  input.onkeydown=e=>{
    if (e.isComposing||!['Enter','Escape'].includes(e.key)) return
    e.preventDefault()
    e.stopPropagation()
    close(e.key==='Enter')
  }
  input.focus()
  place()
}
function light(root,ed) {
  for (const b of root.querySelectorAll('button')) if (b.active?.length) b.setAttribute('aria-pressed',ed.isActive(...b.active))
}
function place() {
  const ed=last?.editor
  if (!ed||ed.isDestroyed) return bar.remove()
  const {state:{selection:s,doc},view}=ed, picture=s.node?.type.name==='picture'
  const kind=picture?'picture':!mobile.matches&&s instanceof TextSelection&&doc.textBetween(s.from,s.to).trim()?'text':null
  if (pressed||!kind||!asking()&&!view.hasFocus()) {
    shown=null
    return bar.remove()
  }
  if (shown!==kind&&!asking()) return draw(shown=kind)
  light(bar,ed)
  bar.querySelector('[title=Link]')?.toggleAttribute('hidden',!s.$from.sameParent(s.$to))
  if (!bar.isConnected) document.body.append(bar)
  const r=picture?view.nodeDOM(s.from).querySelector('.frame').getBoundingClientRect():posToDOMRect(view,s.from,s.to), area=last.closest('section').getBoundingClientRect()
  const top=r.top-bar.offsetHeight-8, under=r.bottom+8, room=Math.min(area.bottom,innerHeight)
  const y=top>=area.top?top:under+bar.offsetHeight<=room?under:picture?area.top+8:null
  bar.style.visibility=y==null||r.bottom<area.top||r.top>room?'hidden':''
  Object.assign(bar.style,{top:y+'px',left:Math.max(8,Math.min(Math.max(area.left+8,(r.left+r.right-bar.offsetWidth)/2),innerWidth-bar.offsetWidth-8))+'px'})
}
addEventListener('scroll',()=>bar.isConnected&&place(),true)
addEventListener('resize',()=>bar.isConnected&&place())
addEventListener('pointerup',()=>{ pressed=false; setTimeout(place) })
addEventListener('pointercancel',()=>pressed=false)
for (const type of ['pointerdown','focusin','focusout']) addEventListener(type,e=>{
  const at=e.target.closest?.('.panes>section')
  if (at&&type!=='focusout') pane=at
  setTimeout(sync)
},true)
const page=()=>$('section:not([hidden])>.doc>.editor')?.editor
function current() {
  const at=document.activeElement
  if (last?.isConnected&&(last.contains(at)||asking())) return last.editor
  return pane?.offsetParent?pane.querySelector('.doc>.editor')?.editor:page()
}
export const sync=()=>document.querySelectorAll('.tools').forEach(t=>t.update?.())
const base=[StarterKit.configure({heading:{levels:[1,2,3,4,5,6]},link:false}),TaskList,TaskItem.configure({nested:true}),TextAlign.configure({types:['heading','paragraph']}),TextStyle,Color,TableKit.configure({table:false}),DataTable,Picture,Reference,Highlight]
let schema
const written=new WeakMap()
export function markdown(html) {
  return write(Reader.fromSchema(schema??=getSchema([...base,Controls])).parse(template(legacy(html)).content)).trim()+'\n'
}
export function edit(parent,html,save,hint) {
  const host=el(parent,'div','editor')
  const activate=()=>{ last=host; sync() }
  parent.addEventListener('pointerdown',()=>{ activate(); pressed=true })
  const ed=host.editor=new Editor({
    element:host,content:legacy(html),
    extensions:[...base,tableMenu(),Uploads,Suggest.configure({sources:[commands,dates,links]}),Controls.configure({hint})],
    enableInputRules:['bold','italic','strike','code','heading','bulletList','orderedList','taskItem','blockquote','codeBlock','reference','controls','highlight','table'],
    enablePasteRules:false,
    onUpdate:({editor:{state,schema}})=>save(state.doc.children.map(n=>written.get(n)??written.set(n,getHTMLFromFragment(Fragment.from(n),schema)).get(n)).join('')),
    onFocus:()=>{ activate(); place() },onBlur:()=>setTimeout(place),onTransaction:({transaction:t})=>{ if (last===host&&!t.getMeta('blur')) { sync(); place() } },onDestroy:()=>last===host&&bar.remove(),
    editorProps:{attributes:{spellcheck:String(Store.getPref('spellcheck')==='true')}}
  })
  ed.insertImage=file=>addImages(ed,[file])
  if (hint) mover(host,ed)
  if (mobile.matches) host.addEventListener('change',e=>{
    const item=e.target.closest('li[data-checked]')
    if (!item||e.target.type!=='checkbox') return
    const pos=ed.view.posAtDOM(item.parentNode,[...item.parentNode.childNodes].indexOf(item))
    if (ed.state.doc.nodeAt(pos)?.type.name!=='taskItem') return
    e.stopPropagation()
    ed.view.dispatch(ed.state.tr.setNodeAttribute(pos,'checked',e.target.checked))
    Store.flushAll()
  },true)
  return ed
}
export function dispose(root) {
  root.querySelectorAll('.editor').forEach(h=>h.editor.destroy())
}
export function toolbar(tools,history=tools) {
  const actions=[
    ...marks,...lists,[ListOrdered,'Numbered',chain(c=>c.toggleOrderedList()),'orderedList'],
    [AtSign,'Dates and pages',choose],[ImagePlus,'Add image',ed=>pickImage(ed.insertImage)],[Table2,'Table',table,'table'],...headings,
    ...aligns(align=>ed=>ed.isActive('picture')?adjust(()=>({align}))(ed):chain(c=>c.setTextAlign(align))(ed)),
    [Palette,'Text color',chooseColor],[Minus,'Divider',chain(c=>c.setHorizontalRule())],[RemoveFormatting,'Clear formatting',chain(c=>c.unsetAllMarks().clearNodes().unsetTextAlign())],
    [ArrowUp,'Move up',ed=>move(ed,-1)],[ArrowDown,'Move down',ed=>move(ed,1)]
  ]
  const list=el(tools,'div','formats')
  const add=(parent,icon,title,run)=>{
    const b=button(parent,icon,title,run)
    b.onmousedown=e=>e.preventDefault()
    return b
  }
  for (const [icon,title,run,...active] of actions) add(list,icon,title,()=>{ if (current()) run(current()) }).active=active
  const more=add(tools,Ellipsis,'Formatting',()=>{ tools.classList.toggle('open'); fit() })
  more.classList.add('overflow')
  const fit=()=>more.classList.toggle('spare',!tools.classList.contains('open')&&list.scrollHeight<list.clientHeight+9)
  new ResizeObserver(fit).observe(list)
  const target=()=>current()||page()
  const steps=[[Undo2,'Undo','undo'],[Redo2,'Redo','redo']].map(([icon,title,cmd])=>[cmd,add(history,icon,title,()=>target()?.commands[cmd]())])
  tools.update=()=>{
    const ed=current(), past=target()
    tools.hidden=!ed
    history.hidden=!past
    if (ed) light(tools,ed)
    if (past) for (const [cmd,b] of steps) b.disabled=!past.can()[cmd]()
  }
}
