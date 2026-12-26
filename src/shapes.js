export const upright=({x,y,w,h})=>({x:Math.min(x,x+w),y:Math.min(y,y+h),w:Math.abs(w),h:Math.abs(h)})
export const touches=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y
export function bounds(items) {
  if (!items.length) return
  const x=items.flatMap(i=>[i.x,i.x+i.w]), y=items.flatMap(i=>[i.y,i.y+i.h]), left=Math.min(...x), top=Math.min(...y)
  return {x:left,y:top,w:Math.max(...x)-left,h:Math.max(...y)-top}
}
export function free({w,h},p,taken,gap=24) {
  const start={x:p.x-w/2,y:p.y-h/2}, far=(x,y)=>Math.hypot(x-start.x,y-start.y)
  const near=[...taken].sort((a,b)=>far(a.x+(a.w-w)/2,a.y+(a.h-h)/2)-far(b.x+(b.w-w)/2,b.y+(b.h-h)/2)).slice(0,50)
  const xs=[start.x,...near.flatMap(o=>[o.x-gap-w,o.x+o.w+gap])], ys=[start.y,...near.flatMap(o=>[o.y-gap-h,o.y+o.h+gap])]
  const spots=xs.flatMap(x=>ys.map(y=>[far(x,y),{x,y}])).sort((a,b)=>a[0]-b[0])
  return spots.find(([,{x,y}])=>!taken.some(o=>touches(o,{x:x-gap+.1,y:y-gap+.1,w:w+gap*2-.2,h:h+gap*2-.2})))?.[1]||start
}
function facing(o,p) {
  const x=(p.x-o.x)/o.w-.5, y=(p.y-o.y)/o.h-.5
  return Math.abs(x)>Math.abs(y)?{x:x>0?1:0,y:.5}:{x:.5,y:y>0?1:0}
}
export function edge(o,p) {
  const x=clamp((p.x-o.x)/o.w,0,1), y=clamp((p.y-o.y)/o.h,0,1)
  const side=[x*o.w,(1-x)*o.w,y*o.h,(1-y)*o.h], gap=Math.min(...side), near=side.indexOf(gap)
  return {gap,x:near<2?near:x,y:near<2?y:near-2}
}
export function joined(it,a,b) {
  const mid=o=>o&&{x:o.x+o.w/2,y:o.y+o.h/2}, on=(o,tie,p)=>o?{x:o.x+tie.x*o.w,y:o.y+tie.y*o.h}:p
  const tail={x:it.x,y:it.y}, tip={x:it.x+it.w,y:it.y+it.h}, ties={}
  if (a) ties.from=it.from.auto?{...it.from,...facing(a,mid(b)||tip)}:it.from
  if (b) ties.to=it.to.auto?{...it.to,...facing(b,mid(a)||tail)}:it.to
  const {x,y}=on(a,ties.from,tail), end=on(b,ties.to,tip)
  return {...ties,x,y,w:end.x-x,h:end.y-y}
}
export function exit(o,taken,side) {
  const ends={e:[o.w+120,o.h/2],s:[o.w/2,o.h+120],w:[-120,o.h/2],n:[o.w/2,-120]}, at=side=>({x:o.x+ends[side][0],y:o.y+ends[side][1]})
  const open=side=>{ const {x,y}=at(side); return !taken.some(c=>touches(c,{x:x-8,y:y-8,w:16,h:16})) }
  return at(side||Object.keys(ends).find(open)||'e')
}
export function resized(s,grip,dx,dy,{sx,sy,within:f,ratio,least}) {
  const west=grip.includes('w'), north=grip.includes('n')
  let w=s.w+(/[ew]/.test(grip)?(dx+(sx||0))*(west?-1:1):0), h=s.h+(/[ns]/.test(grip)?(dy+(sy||0))*(north?-1:1):0)
  if (f) {
    w=clamp(w,Math.min(24,s.w),west?s.x+s.w-f.x:f.x+f.w-s.x)
    h=clamp(h,Math.min(24,s.h),north?s.y+s.h-f.y:f.y+f.h-s.y)
  } else if (ratio) {
    const k=Math.max(sx!=null?w/s.w:sy!=null?h/s.h:Math.max(w/s.w,h/s.h),Math.min(1,40/Math.min(s.w,s.h)))
    w=s.w*k
    h=s.h*k
  } else [w,h]=[Math.max(least[0],w),Math.max(least[1],h)]
  return {x:west?s.x+s.w-w:s.x,y:north?s.y+s.h-h:s.y,w,h}
}
