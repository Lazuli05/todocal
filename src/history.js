const stacks={}, same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const show=()=>document.querySelector('.whiteboard')
let now
export const equal=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>same(a[k],b[k]))
export const history=pageId=>stacks[now=pageId]??={past:[],future:[]}
export function record(pageId,before,after) {
  const old=new Map(before.map(i=>[i.id,i]))
  if (before.length===after.length&&after.every(i=>old.has(i.id)&&equal(old.get(i.id),i))) return
  const {past,future}=stacks[pageId], entry={before,after}
  past.push(entry)
  if (past.length>99) past.shift()
  future.length=0
  show()?.marks()
  return entry
}
export function offer(label,pageId,entry) {
  entry.toast=toast(label,false,8000,'Undo',()=>travel(false,pageId,entry))
}
export function travel(redo,pageId=now,entry) {
  show()?.flush()
  const {past,future}=stacks[pageId], [from,to]=redo?[future,past]:[past,future]
  entry??=from.at(-1)
  if (!from.includes(entry)) return
  from.splice(from.indexOf(entry),1)
  to.push(entry)
  if (entry.toast) closeToast(entry.toast)
  const [was,will]=[entry.before,entry.after][redo?'slice':'reverse']()
  const find=(list,{id})=>list.find(i=>i.id===id), list=structuredClone(Store.getItems(pageId)).filter(i=>find(will,i)||!find(was,i))
  for (const next of will) {
    const old=find(was,next), it=find(list,next)
    if (!old&&!it) list.push(next)
    if (old&&it) list[list.indexOf(it)]=Store.merge(old,next,it)
  }
  Store.setItems(pageId,list)
  show()?.sync()
  show()?.marks()
}
document.addEventListener('keydown',e=>{
  const at=document.activeElement, key=e.key.toLowerCase(), {past,future}=stacks[now]||{}, redo=key==='y'||e.shiftKey
  if (!(e.ctrlKey||e.metaKey)||!['z','y'].includes(key)||at.matches('input,[contenteditable=true],[contenteditable=plaintext-only]')) return
  if (at!==document.body&&!at.closest('.whiteboard')||!show()?.offsetParent) return
  show().flush()
  if (!(redo?future:past)?.length) return
  e.preventDefault()
  travel(redo)
})
