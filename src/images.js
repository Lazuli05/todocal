import { Node, Extension } from '@tiptap/core'
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { closeHistory } from '@tiptap/pm/history'
import { insertPoint } from '@tiptap/pm/transform'
import { el, drag, pickFiles } from './ui'

export async function picture(file) {
  try {
    const img=await createImageBitmap(file)
    const c=el(null,'canvas')
    for (let s=Math.min(1,2200/Math.max(img.width,img.height));s*img.width>=1;s*=.75) {
      c.width=Math.round(img.width*s)
      c.height=Math.max(1,Math.round(img.height*s))
      c.getContext('2d').drawImage(img,0,0,c.width,c.height)
      const blob=await new Promise(resolve=>c.toBlob(resolve,'image/webp',.87))
      if (blob.size<=MAX_IMAGE_BYTES) { img.close(); return await uploadImage(blob) }
    }
  } catch { toast('Could not read that image.',true) }
}
export const pickImage=add=>pickFiles('image/*',([file])=>add(file))
const uploads=new PluginKey('uploads'), previews=new Map()
let queue=Promise.resolve()
function spot(tr,pos) {
  const $p=tr.doc.resolve(pos), {picture:type,paragraph}=tr.doc.type.schema.nodes
  if (!$p.parent.isTextblock) return insertPoint(tr.doc,pos,type)??tr.doc.content.size
  const i=$p.index(-1)
  if (!$p.parentOffset&&$p.node(-1).canReplaceWith(i,i,type)) return $p.before()
  tr.split(pos,1,pos===$p.end()?[{type:paragraph}]:undefined)
  return pos+1
}
function target(tr) {
  const sel=tr.selection
  if (!(sel instanceof TextSelection)) return spot(tr,sel.to)
  return spot(tr,tr.deleteSelection().selection.from)
}
export function addImages(ed,files,pos) {
  const tr=closeHistory(ed.state.tr), at=pos==null?target(tr):spot(tr,pos)
  const split=tr.steps.at(-1)?.structure, mid=tr.doc.resolve(at).nodeAfter?.content.size>0
  const items=files.map(file=>({url:URL.createObjectURL(file),source:picture(file)}))
  ed.view.dispatch(tr.setMeta(uploads,{at,items}).scrollIntoView())
  for (const item of items) queue=queue.then(async()=>{
    const source=await item.source
    if (ed.isDestroyed) {
      if (source) toast('The page closed before the image was added. Add it again.',true)
      return noteDroppedImages(source,null)
    }
    const place=uploads.getState(ed.state).find(null,null,s=>s.item===item)[0]
    const {tr,schema}=ed.state
    tr.setMeta(uploads,{done:item})
    if (place&&source) {
      previews.set(source,item.url)
      tr.insert(spot(tr,place.from),schema.nodes.picture.create({source}))
    } else if (source) noteDroppedImages(source,null)
    else if (place&&split&&uploads.getState(ed.state).find(place.from,place.from).length<2) {
      const {nodeBefore:a,nodeAfter:b}=tr.doc.resolve(place.from)
      if (a?.isTextblock&&b?.isTextblock&&(mid||!b.content.size)) tr.join(place.from)
    }
    ed.view.dispatch(tr)
  })
}
function pasted(data) {
  const {body}=new DOMParser().parseFromString(data.getData('text/html'),'text/html')
  if (body.textContent.trim()||body.querySelector('figure[source],table')) return []
  return [...data.files].filter(f=>f.type.startsWith('image/'))
}
export const Picture=Node.create({
  name:'picture',group:'block',atom:true,draggable:true,
  addAttributes:()=>({source:{default:null},size:{default:65},align:{default:'center'},caption:{default:null}}),
  parseHTML:()=>[{tag:'figure[source]'}],
  renderHTML:({HTMLAttributes})=>['figure',HTMLAttributes],
  addNodeView:()=>({node,editor,getPos})=>{
    const dom=el(null,'figure')
    dom.contentEditable='false'
    const frame=el(dom,'span','frame')
    const img=el(frame,'img')
    const note=el(dom,'figcaption')
    img.alt='Loading image…'
    img.draggable=false
    if (previews.has(node.attrs.source)) img.src=previews.get(node.attrs.source)
    else imageUrl(node.attrs.source).then(url=>{ if(url) img.src=url; img.alt='Image unavailable' })
    function apply(n) {
      dom.style.textAlign=n.attrs.align
      frame.style.width=clamp(+n.attrs.size,8,100)+'%'
      note.textContent=n.attrs.caption||''
    }
    for (const side of [-1,1]) el(frame,'i',side<0?'grip left':'grip').onpointerdown=e=>{
      const start=frame.offsetWidth, zoom=frame.getBoundingClientRect().width/start
      let size
      drag(e,dx=>{
        size=clamp((start+dx/zoom*side*(dom.style.textAlign==='center'?2:1))/dom.clientWidth*100,8,100)
        frame.style.width=size+'%'
      },()=>{ if (size&&!editor.isDestroyed) editor.chain().setNodeSelection(getPos()).updateAttributes('picture',{size}).run() })
    }
    apply(node)
    return {dom,update(n){ if(n.type!==node.type||n.attrs.source!==node.attrs.source) return false; apply(n); return true },ignoreMutation:()=>true,stopEvent:e=>e.target.matches?.('.grip')}
  }
})
export const Uploads=Extension.create({
  name:'uploads',priority:1050,
  addProseMirrorPlugins() {
    const ed=this.editor
    return [new Plugin({
      key:uploads,
      state:{
        init:()=>DecorationSet.empty,
        apply(tr,set) {
          const {at,items=[],done}=tr.getMeta(uploads)||{}
          set=set.map(tr.mapping,tr.doc)
          if (done) set=set.remove(set.find(null,null,s=>s.item===done))
          return set.add(tr.doc,items.map(item=>Decoration.widget(at,()=>{
            const dom=el(null,'div','uploading')
            dom.contentEditable='false'
            el(el(dom,'span','frame'),'img').src=item.url
            return dom
          },{side:1,item})))
        }
      },
      props:{
        decorations:s=>uploads.getState(s),
        handlePaste(view,e,slice) {
          const files=pasted(e.clipboardData), nodes=slice.content.content
          if (files.length) addImages(ed,files)
          else if (nodes.length&&nodes.every(n=>n.type.name==='picture')) {
            const {tr}=view.state
            view.dispatch(tr.insert(target(tr),nodes).scrollIntoView())
          } else return false
          return true
        },
        handleDrop(view,e,slice,moved) {
          const files=moved||view.dragging?[]:pasted(e.dataTransfer)
          if (files.length) addImages(ed,files,view.posAtCoords({left:e.clientX,top:e.clientY})?.pos)
          return files.length>0
        }
      }
    })]
  }
})
