import { el, json } from './ui'
import { picture } from './editor'
import { png, print } from './photo'
import { free } from './shapes'

let clip
export function clipboard({body,pageId,boxes,put,save,log,done,menu,erase,cards,center,room,chosen,move,drop}) {
  async function arrange(list,p) {
    const loaded=(await Promise.all(list.map(async one=>{
      const img=new Image()
      try { img.src=await one.url; await img.decode(); return {...one,img} } catch { toast('Could not read that image.',true) }
    }))).filter(Boolean)
    if (!loaded.length||!body.isConnected) return []
    const wide=loaded.reduce((sum,{img})=>sum+img.width/img.height,0)
    const tall=Math.min(220,Math.max(80,(room()-24*loaded.length)/wide),Math.max(...loaded.map(l=>l.img.height)))
    let x=0
    const added=put(loaded.map(({img,more},id)=>{
      const w=loaded.length>1?tall*img.width/img.height:Math.min(360,img.width,room()), it={id,type:'image',x,y:0,w,h:img.height*w/img.width,...more}
      x+=w+24
      return it
    }),p)
    return added?[loaded,added]:[]
  }
  async function images(files,p) {
    const [loaded,added]=await arrange(files.map(file=>({file,url:URL.createObjectURL(file)})),p)
    if (!added) return
    added.forEach((box,i)=>{
      box.pending=true
      box.classList.add('pending')
      box.querySelector('img').src=loaded[i].img.src
    })
    menu()
    body.focus({preventScroll:true})
    for (const [i,box] of added.entries()) {
      const src=await picture(loaded[i].file)
      box.pending=false
      box.classList.remove('pending')
      if (!boxes.has(box.item.id)) { if (src) noteDroppedImages(src,null); continue }
      if (src) box.item.src=src
      else { drop(box); continue }
      if (body.isConnected) save()
      else {
        Store.setItems(pageId,[...Store.getItems(pageId),box.item])
        document.querySelector('.whiteboard')?.sync?.()
      }
    }
    if (!body.isConnected) return
    log()
    menu()
  }
  function paste(list,p) {
    list=list.filter(i=>i&&['text','image','arrow'].includes(i.type)&&[i.x,i.y,i.w,i.h].every(Number.isFinite))
    if (list.length&&put(list,p)) done()
  }
  async function bring(e,p) {
    const data=e.clipboardData||e.dataTransfer, files=[...data.files].filter(f=>f.type.startsWith('image/'))
    const html=data.getData('text/html'), plain=data.getData('text/plain').trim(), page=el(null,'template')
    page.innerHTML=html
    const own=json(page.content.querySelector('[data-board]')?.dataset.board,null)
    if (!own&&!files.length&&!html&&!plain) return
    e.preventDefault()
    if (Array.isArray(own)) return paste(own,p)
    if (files.length&&(e.type==='drop'||/^(https?:\S*)?$/.test(plain)||plain.includes(files[0].name))) {
      if (files.length===1&&clip&&await print(files[0]).catch(()=>'')===clip.print) return paste(clip.items,p)
      return images(files,p)
    }
    const figures=[...page.content.querySelectorAll('figure[source]')], source=f=>f.getAttribute('source')
    if (figures.length&&!page.content.textContent.trim()) {
      const [,added]=await arrange(figures.map(f=>({url:imageUrl(source(f)),more:{src:source(f),...f.hasAttribute('caption')&&{caption:f.getAttribute('caption')}}})),p)
      return added&&done()
    }
    const others=cards(), [box]=put([{type:'text',html:'',x:0,y:0,w:320,h:48}],p)||[]
    if (!box) return
    const clipboardData=new DataTransfer(), dom=box.querySelector('.ProseMirror')
    if (html) clipboardData.setData('text/html',html)
    clipboardData.setData('text/plain',plain)
    dom.dispatchEvent(new ClipboardEvent('paste',{clipboardData,cancelable:true}))
    if (!box.item.html) return drop(box)
    const size=box.item.h>480?{h:480,fixed:true}:{}
    move(box,{...size,...free({...box.item,...size},p||center(),others)})
    body.focus({preventScroll:true})
    done()
  }
  function copy(e) {
    const list=chosen(), items=list.map(b=>b.item)
    if (!items.length||!getSelection().isCollapsed) return
    e.preventDefault()
    const html=items.map(i=>i.html||(i.src?'<figure source="'+escapeHtml(i.src)+'"'+(i.caption?' caption="'+escapeHtml(i.caption)+'"':'')+'></figure>':'')).join(''), words=el(null,'template')
    words.innerHTML=html.replace(/<\/(p|h\d|li)>/g,'$&\n')
    e.clipboardData.setData('text/html','<div data-board="'+escapeHtml(JSON.stringify(items))+'">'+html+'</div>')
    e.clipboardData.setData('text/plain',words.content.textContent.trim())
    const img=items.length===1&&list[0].querySelector('.photo img')
    if (img?.naturalWidth&&window.ClipboardItem) {
      const blob=png(img,items[0].crop), copied=structuredClone(items)
      navigator.clipboard.write([new ClipboardItem({'image/png':blob})]).then(async()=>clip={items:copied,print:await print(await blob)}).catch(()=>{})
    }
    if (e.type==='cut') erase()
  }
  return {images,bring,copy}
}
