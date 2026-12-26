import { el } from './ui'
import { touches } from './shapes'

export function snapping(body,eye) {
  const guides=[el(body,'i','guide'),el(body,'i','guide across')]
  let lines
  const clear=()=>guides.forEach(g=>g.hidden=true)
  clear()
  return {
    clear,
    gather(items,area) {
      const near=items.filter(i=>touches(i,area))
      lines=[near.flatMap(i=>[i.x,i.x+i.w/2,i.x+i.w]),near.flatMap(i=>[i.y,i.y+i.h/2,i.y+i.h])]
    },
    snap(e,values,extra=[[],[]]) {
      return values.map((list,axis)=>{
        let best, at
        if (!e.altKey) for (const v of list) for (const line of [...lines[axis],...extra[axis]]) if (Math.abs(line-v)<Math.abs(best??6/eye.z)) { best=line-v; at=line }
        guides[axis].hidden=best==null
        if (best!=null) guides[axis].style.transform=axis?'translateY('+(at*eye.z+eye.y)+'px)':'translateX('+(at*eye.z+eye.x)+'px)'
        return best
      })
    }
  }
}
