import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { el, button } from './ui'

const key=new PluginKey('suggest')
export const starts=(text,q)=>text.toLowerCase().startsWith(q)||text.toLowerCase().split(' ').some(w=>w.startsWith(q))
export const suggest=(ed,items)=>ed.view.dispatch(ed.state.tr.setMeta(key,{from:ed.state.selection.to,to:ed.state.selection.to,items,pinned:true}))
export const Suggest=Extension.create({
  name:'suggest',priority:1200,
  addOptions:()=>({sources:[]}),
  addProseMirrorPlugins() {
    const ed=this.editor, {sources}=this.options
    const list=el(null,'div','suggest')
    list.setAttribute('role','listbox')
    list.onmousedown=e=>e.preventDefault()
    let index=0
    const open=()=>{ const s=key.getState(ed.state); return s?.items.length&&!s.closed?s:null }
    function pick(item) {
      const {from,to,pinned}=open(), chain=ed.chain().focus()
      if (pinned) chain.setMeta(key,null)
      else chain.deleteRange({from,to})
      item.run(chain,ed)
      chain.run()
    }
    function mark(i) {
      index=i
      ;[...list.children].forEach((b,n)=>b.setAttribute('aria-selected',n===i))
      list.children[i]?.scrollIntoView({block:'nearest'})
    }
    function place() {
      const now=open()
      if (!now) return
      const {left,top,bottom}=ed.view.coordsAtPos(now.from), {height=innerHeight,offsetTop=0}=window.visualViewport||{}
      const under=bottom+4+list.offsetHeight<height+offsetTop
      list.style.left=clamp(left,8,Math.max(8,innerWidth-list.offsetWidth-8))+'px'
      list.style.top=(under?bottom+4:Math.max(4,top-4-list.offsetHeight))+'px'
    }
    function draw() {
      const now=open()
      list.replaceChildren()
      if (!now) return list.remove()
      for (const item of now.items) {
        const b=button(list,item.icon||'',item.name,()=>pick(item))
        b.setAttribute('role','option')
        if (item.color!==undefined) Object.assign(b,{className:'swatch'}).style.color=item.color||'var(--fg)'
        el(b,'span','',item.name)
        if (item.hint) el(b,'small','',item.hint)
      }
      document.body.append(list)
      mark(0)
      place()
    }
    return [new Plugin({
      key,
      state:{
        init:()=>null,
        apply(tr,prev,old,state) {
          const meta=tr.getMeta(key)
          if (meta!==undefined) return meta
          if (!tr.docChanged&&(!prev||!tr.selectionSet)) return prev
          const {$cursor}=state.selection
          if (!$cursor||$cursor.parent.type.spec.code||$cursor.marks().some(m=>m.type.spec.code)) return null
          const text=$cursor.parent.textBetween(0,$cursor.parentOffset,null,'\ufffc')
          for (const {find,items} of sources) {
            const match=find.exec(text), to=$cursor.pos, from=match&&to-match[0].length
            if (match) return {from,to,items:items(match,state),closed:prev?.from===from&&prev.closed}
          }
          return null
        }
      },
      props:{
        handleKeyDown(view,e) {
          const now=open()
          if (!now||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||e.shiftKey) return false
          const count=now.items.length
          if (e.key==='ArrowDown') mark((index+1)%count)
          else if (e.key==='ArrowUp') mark((index+count-1)%count)
          else if (e.key==='Enter'||e.key==='Tab') pick(now.items[index])
          else if (e.key==='Escape') view.dispatch(view.state.tr.setMeta(key,now.pinned?null:{...now,closed:true}))
          else return false
          return true
        },
        handleDOMEvents:{blur(view) { if (open()) view.dispatch(view.state.tr.setMeta(key,null)) }}
      },
      view() {
        addEventListener('scroll',place,true)
        window.visualViewport?.addEventListener('resize',place)
        return {
          update(view,old) { if (key.getState(old)!==key.getState(view.state)) draw() },
          destroy() {
            list.remove()
            removeEventListener('scroll',place,true)
            window.visualViewport?.removeEventListener('resize',place)
          }
        }
      }
    })]
  }
})
