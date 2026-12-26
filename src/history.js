const stacks={}, same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const show=()=>document.querySelector('.whiteboard')
let now
export const equal=(a,b)=>[...new Set([...Object.keys(a),...Object.keys(b)])].every(k=>same(a[k],b[k]))
export const history=pageId=>stacks[now=pageId]??={past:[],future:[]}
export function record(pageId,name,before,after) {
  const old=new Map(before.map(i=>[i.id,i])), order=list=>name==='Whiteboard'?[]:list.map(i=>i.id)
  if (before.length===after.length&&after.every(i=>old.has(i.id)&&equal(old.get(i.id),i))&&same(order(before),order(after))) return
  const {past,future}=stacks[pageId], entry={name,before,after}
  past.push(entry)
  if (past.length>99) past.shift()
  future.length=0
  show()?.marks()
  return entry
}
export function offer(label,pageId,entry) {
  entry.label=label
  toast(label,false,8000,'Undo',()=>travel(false,pageId,entry))
}
export function travel(redo,pageId=now,entry) {
  show()?.flush()
  const {past,future}=stacks[pageId], [from,to]=redo?[future,past]:[past,future]
  entry??=from.at(-1)
  if (!from.includes(entry)) return
  from.splice(from.indexOf(entry),1)
  to.push(entry)
  const note=document.querySelector('#toast')
  if (entry.label===note.firstChild.textContent) note.hidden=true
  const {name}=entry, [was,will]=[entry.before,entry.after][redo?'slice':'reverse']()
  const find=(list,{id})=>list.find(i=>i.id===id), list=structuredClone(Store.getItems(pageId,name)).filter(i=>find(will,i)||!find(was,i))
  for (const next of will) {
    const old=find(was,next), it=find(list,next)
    if (!old&&!it) list.push(next)
    if (old&&it) for (const k of new Set([...Object.keys(old),...Object.keys(next)])) if (!same(old[k],next[k])) it[k]=next[k]
  }
  if (name!=='Whiteboard') {
    const rank=new Map(will.map((i,n)=>[i.id,n]))
    list.sort((a,b)=>(rank.get(a.id)??1e3)-(rank.get(b.id)??1e3))
  }
  Store.setItems(pageId,list,name)
  document.querySelector('.'+name.toLowerCase())?.sync()
  show()?.marks()
}
document.addEventListener('keydown',e=>{
  const at=document.activeElement, key=e.key.toLowerCase(), {past,future}=stacks[now]||{}, redo=key==='y'||e.shiftKey
  if (!(e.ctrlKey||e.metaKey)||!['z','y'].includes(key)||at.matches('input,[contenteditable=true],[contenteditable=plaintext-only]')) return
  if (at!==document.body&&!at.closest('.whiteboard,.tracker,.projects')||![...document.querySelectorAll('.whiteboard,.tracker,.projects')].some(n=>n.offsetParent)) return
  show()?.flush()
  if (!(redo?future:past)?.length) return
  e.preventDefault()
  travel(redo)
})
