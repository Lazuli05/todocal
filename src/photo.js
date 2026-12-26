import { el } from './ui'

export function whole({x,y,w,h,crop:[l,t,r,b]=[0,0,0,0]}) {
  const W=w*100/(100-l-r), H=h*100/(100-t-b)
  return {x:x-W*l/100,y:y-H*t/100,w:W,h:H}
}
export function cropped(it,{x,y,w,h}) {
  const f=whole(it)
  return {x,y,w,h,crop:[(x-f.x)/f.w,(y-f.y)/f.h,(f.x+f.w-x-w)/f.w,(f.y+f.h-y-h)/f.h].map(v=>clamp(v*100,0,99))}
}
export function png(img,[l,t,r,b]=[0,0,0,0]) {
  const c=el(null,'canvas'), {naturalWidth:w,naturalHeight:h}=img
  c.width=Math.max(1,w*(100-l-r)/100)
  c.height=Math.max(1,h*(100-t-b)/100)
  c.getContext('2d').drawImage(img,-w*l/100,-h*t/100)
  return new Promise(resolve=>c.toBlob(resolve))
}
export async function print(blob) {
  const b=await createImageBitmap(blob), c=el(null,'canvas').getContext('2d')
  c.drawImage(b,0,0,16,16)
  return [b.width,b.height,...c.getImageData(0,0,16,16).data].join()
}
export function caption(box,body,saved) {
  const cap=box.lastChild
  cap.contentEditable='plaintext-only'
  cap.focus()
  getSelection().selectAllChildren(cap)
  cap.onkeydown=e=>{
    e.stopPropagation()
    if (e.key==='Escape') cap.textContent=box.item.caption||''
    if (e.key==='Escape'||e.key==='Enter'&&!e.isComposing) { e.preventDefault(); body.focus({preventScroll:true}) }
  }
  cap.onblur=()=>{
    cap.onblur=null
    cap.contentEditable='false'
    box.item.caption=cap.textContent=cap.textContent.trim()
    if (box.isConnected) saved()
  }
}
