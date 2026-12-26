import { $, el } from './ui'
import { edit, dispose } from './editor'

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
  await Promise.all([...copy.querySelectorAll('img')].map(i=>i.decode().catch(()=>{})))
  addEventListener('afterprint',()=>{ page.remove(); document.title=title },{once:true})
  document.title=name
  window.print()
}
