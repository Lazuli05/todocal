import { Editor, Extension, Mark, InputRule, markInputRule } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import { TaskList, TaskItem } from '@tiptap/extension-list'
import { TableKit } from '@tiptap/extension-table'
import TextAlign from '@tiptap/extension-text-align'
import { Color, TextStyle } from '@tiptap/extension-text-style'
import { BubbleMenu } from '@tiptap/extension-bubble-menu'
import { Plugin, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { Bold, Italic, Underline, Strikethrough, List, ListOrdered, ListChecks, AlignCenter, AlignLeft, AlignRight, ImagePlus, Table2, AtSign, RemoveFormatting, Minus, ChevronRight, Heading1, Heading2, Heading3, Palette, Undo2, Redo2, Ellipsis } from 'lucide'
import { Highlighter, TextQuote, Code } from 'lucide'
import { $, el, button, mobile } from './ui'
import { choose, Reference, dates, links } from './dates'
import { addImages, pickImage, Picture, Uploads } from './images'
import { DataTable, tableMenu, inside, addTable as table } from './table'
import { Suggest, suggest, starts } from './suggest'
export { picture, pickImage } from './images'

const Highlight=Mark.create({
  name:'highlight',
  parseHTML:()=>[{tag:'mark'}],
  renderHTML:()=>['mark',0],
  addInputRules() { return [markInputRule({find:/(?:^|\s)(==(?![\s=])([^=]+)(?<!\s)==)$/,type:this.type})] },
  addKeyboardShortcuts() { return {'Mod-Shift-h':()=>this.editor.commands.toggleMark('highlight')} }
})
function folds(doc) {
  const set=[]
  let level=0
  doc.forEach((node,pos)=>{
    const h=node.type.name==='heading'&&node.attrs.level
    if (h&&h<=level) level=0
    if (level) set.push(Decoration.node(pos,pos+node.nodeSize,{class:'folded'}))
    else if (h) {
      if (node.attrs.closed) level=h
      set.push(Decoration.widget(pos+1,(view,getPos)=>{
        const b=button(null,ChevronRight,node.attrs.closed?'Expand section':'Fold section',()=>{
          const p=getPos()-1
          const tr=view.state.tr.setNodeAttribute(p,'closed',!node.attrs.closed)
          view.dispatch(tr.setSelection(TextSelection.create(tr.doc,p+1)))
        },node.attrs.closed?'fold closed':'fold')
        b.contentEditable='false'
        b.onmousedown=e=>e.preventDefault()
        return b
      },{side:-1,stopEvent:()=>true}))
    }
  })
  return DecorationSet.create(doc,set)
}
const Controls=Extension.create({
  name:'controls',priority:1100,
  addGlobalAttributes:()=>[
    {types:['heading'],attributes:{closed:{default:false,keepOnSplit:false,parseHTML:e=>e.hasAttribute('data-closed')||e.classList.contains('folded'),renderHTML:a=>a.closed?{'data-closed':'1'}:{}}}},
    {types:['tableCell','tableHeader'],attributes:{
      background:{default:null,parseHTML:e=>e.style.backgroundColor,renderHTML:a=>a.background?{style:'background-color:'+a.background}:{}},
      height:{default:null,parseHTML:e=>parseInt(e.style.height)||null,renderHTML:a=>a.height?{style:'height:'+Number(a.height)+'px'}:{}}
    }}
  ],
  addProseMirrorPlugins:()=>[new Plugin({props:{decorations:s=>folds(s.doc)}})],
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
function legacy(html) {
  if (!html) return ''
  if (!html.includes('checklist')&&!html.includes('<div')) return html
  const t=el(null,'template')
  t.innerHTML=html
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
const chooseColor=ed=>suggest(ed,Object.entries(colors).map(([name,color])=>({name,color,run:paint(color)})))
const blocks=[
  ...[Heading1,Heading2,Heading3].map((icon,i)=>[icon,'Heading '+(i+1),'h'+(i+1),c=>c.setHeading({level:i+1})]),
  [ListChecks,'Checklist','todo task',c=>c.toggleTaskList()],[List,'Bullets','list',c=>c.toggleBulletList()],[ListOrdered,'Numbered','list',c=>c.toggleOrderedList()],
  [Table2,'Table','grid',c=>c.insertTable({rows:3,cols:3,withHeaderRow:false})],[ImagePlus,'Image','picture photo',(c,ed)=>pickImage(ed.insertImage)],
  [Minus,'Divider','line',c=>c.setHorizontalRule()],[TextQuote,'Quote','',c=>c.toggleBlockquote()],[Code,'Code','',c=>c.toggleCodeBlock()],[AtSign,'Date','page link',c=>c.insertContent('@')]
].map(([icon,name,keys,run])=>({icon,name,keys,run}))
const commands={find:/^\/([\w ]*)$/,items:([,q],{selection:{$from}})=>blocks.filter(b=>starts(b.name+' '+b.keys,q.toLowerCase())&&!(b.name==='Table'&&inside($from)))}
const selectionActions=[
  [Bold,'Bold','toggleBold','bold'],[Italic,'Italic','toggleItalic','italic'],[Underline,'Underline','toggleUnderline','underline'],[Strikethrough,'Strike','toggleStrike','strike'],
  [Highlighter,'Highlight',ed=>ed.chain().focus().toggleMark('highlight').run(),'highlight'],
  ...Object.entries(colors).map(([name,color])=>[color||'var(--fg)',name+' text',ed=>paint(color)(ed.chain().focus()).run()]),
  [RemoveFormatting,'Clear formatting','unsetAllMarks']
]
function selectionBar(editor) {
  const bar=el(null,'div','selectionBar')
  bar.setAttribute('role','toolbar')
  bar.setAttribute('aria-label','Format selection')
  for (const [icon,title,cmd,mark] of selectionActions) {
    const swatch=typeof icon==='string'
    const b=button(bar,swatch?'':icon,title,()=>{
      const ed=editor()
      if (typeof cmd==='string') ed.chain().focus()[cmd]().run()
      else cmd(ed)
    })
    b.onmousedown=e=>e.preventDefault()
    if (swatch) Object.assign(b,{className:'swatch'}).style.color=icon
    if (mark) b.dataset.mark=mark
  }
  bar.update=ed=>bar.querySelectorAll('[data-mark]').forEach(b=>b.classList.toggle('active',ed.isActive(b.dataset.mark)))
  return bar
}
function hasSelectedText({editor,state,from,to}) {
  return !editor.isDestroyed&&editor.isEditable&&editor.view.hasFocus()&&state.selection instanceof TextSelection&&!state.selection.empty&&state.doc.textBetween(from,to).trim().length>0
}
let last
const current=tools=>tools.editor||(last?.offsetParent?last:$('section:not([hidden])>.doc .editor'))?.editor
export const sync=()=>document.querySelectorAll('.tools').forEach(t=>t.update?.())
export function edit(parent,html,save) {
  const host=el(parent,'div','editor')
  const activate=()=>{ last=host; sync() }
  parent.addEventListener('pointerdown',activate)
  const bar=mobile.matches?null:selectionBar(()=>ed)
  const floatingBar=bar?[BubbleMenu.configure({element:bar,appendTo:()=>document.body,shouldShow:hasSelectedText,options:{strategy:'fixed',placement:'top',offset:8,flip:true,shift:{padding:8}}})]:[]
  const ed=host.editor=new Editor({
    element:host,content:legacy(html),
    extensions:[StarterKit.configure({heading:{levels:[1,2,3,4,5,6]},link:false}),TaskList,TaskItem.configure({nested:true}),TextAlign.configure({types:['heading','paragraph']}),TextStyle,Color,TableKit.configure({table:false}),DataTable,tableMenu(),Picture,Uploads,Reference,Highlight,Suggest.configure({sources:[commands,dates,links]}),Controls,...floatingBar],
    enableInputRules:['bold','italic','strike','code','heading','bulletList','orderedList','taskItem','blockquote','codeBlock','reference','controls','highlight','table'],
    onUpdate:({editor})=>save(editor.getHTML()),
    onFocus:activate,onTransaction:({editor})=>{ if(last===host) sync(); bar?.update(editor) },
    editorProps:{attributes:{spellcheck:String(Store.getPref('spellcheck')==='true')}}
  })
  ed.insertImage=file=>addImages(ed,[file])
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
export function toolbar(tools) {
  const actions=[
    [Bold,'Bold','toggleBold','bold'],[Italic,'Italic','toggleItalic','italic'],[Underline,'Underline','toggleUnderline','underline'],[Strikethrough,'Strike','toggleStrike','strike'],
    [ListChecks,'Checklist','toggleTaskList','taskList'],[List,'Bullets','toggleBulletList','bulletList'],[ListOrdered,'Numbered','toggleOrderedList','orderedList'],
    [AtSign,'Dates and pages',choose],[ImagePlus,'Add image',ed=>pickImage(ed.insertImage)],[Table2,'Table',table,'table'],
    ...[1,2,3].map((level,i)=>[[Heading1,Heading2,Heading3][i],'Heading '+level,ed=>ed.chain().focus().toggleHeading({level}).run()]),
    ...['left','center','right'].map((align,i)=>[[AlignLeft,AlignCenter,AlignRight][i],'Align '+align,ed=>ed.isActive('picture')?ed.chain().focus().updateAttributes('picture',{align}).run():ed.chain().focus().setTextAlign(align).run()]),
    [Palette,'Text color',chooseColor],
    [Minus,'Divider','setHorizontalRule'],[RemoveFormatting,'Clear formatting',ed=>ed.chain().focus().unsetAllMarks().clearNodes().unsetTextAlign().run()],
    [Undo2,'Undo','undo'],[Redo2,'Redo','redo']
  ]
  const list=el(tools,'div','formats')
  for (const [icon,title,cmd,active] of actions) {
    const b=button(list,icon,title,()=>{
      const ed=current(tools)
      if (!ed||ed.isDestroyed) return
      if (typeof cmd==='string') ed.chain().focus()[cmd]().run()
      else cmd(ed)
    })
    b.onmousedown=e=>e.preventDefault()
    if (active) b.dataset.mark=active
  }
  const more=button(tools,Ellipsis,'Formatting',()=>{ tools.classList.toggle('open'); fit() },'overflow')
  more.onmousedown=e=>e.preventDefault()
  const fit=()=>more.classList.toggle('spare',!tools.classList.contains('open')&&list.scrollHeight<list.clientHeight+9)
  new ResizeObserver(fit).observe(list)
  tools.update=()=>{
    const ed=current(tools)
    tools.classList.toggle('idle',!ed)
    if (ed) tools.querySelectorAll('[data-mark]').forEach(b=>b.classList.toggle('active',ed.isActive(b.dataset.mark)))
  }
}
