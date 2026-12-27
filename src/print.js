import { $, el } from './ui'
import { edit, dispose } from './editor'
import { unit } from './images'

const full=1400
async function shrink(img) {
  try {
    await img.decode()
    const c=el(null,'canvas'), x=c.getContext('2d'), {naturalWidth:w,naturalHeight:h}=img
    c.width=Math.max(1,Math.min(w,Math.round(full*Math.min(1,parseFloat(img.parentNode.style.width)/unit/100||1))))
    c.height=Math.max(1,Math.round(h*c.width/w))
    x.fillStyle='#fff'
    x.fillRect(0,0,c.width,c.height)
    x.drawImage(img,0,0,c.width,c.height)
    const blob=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.88))
    if (!blob) return
    const url=img.src=URL.createObjectURL(blob)
    await img.decode()
    return url
  } catch {}
}
export async function print(name,html) {
  $('.print')?.remove()
  const page=el(document.body,'div','print light'), draft=el(page,'div'), {title}=document
  edit(draft,html,()=>{})
  await Promise.all([...html.matchAll(/ source="([^"]+)"/g)].map(([,source])=>imageUrl(source)))
  const copy=draft.querySelector('.ProseMirror').cloneNode(true)
  dispose(draft)
  draft.remove()
  copy.contentEditable='false'
  copy.querySelectorAll('.folded').forEach(n=>n.classList.remove('folded'))
  copy.querySelectorAll('li[data-checked]').forEach(n=>n.classList.add('shown'))
  if (copy.firstChild.textContent.trim()!==name) el(page,'h1','',name)
  page.append(copy)
  const urls=await Promise.all([...copy.querySelectorAll('img')].map(shrink))
  addEventListener('afterprint',()=>{ page.remove(); document.title=title; urls.forEach(url=>url&&URL.revokeObjectURL(url)) },{once:true})
  document.title=name
  window.print()
}
