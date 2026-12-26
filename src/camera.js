export function camera(body,world,grid,pageId,at,moved) {
  let glide
  const room=()=>[body.clientWidth,body.clientHeight]
  const point=(x,y)=>({x:(x-at.x)/at.z,y:(y-at.y)/at.z})
  const settle=debounce(()=>{
    world.style.willChange=''
    Local.set(pageId+':camera',JSON.stringify(at))
  },150)
  const stop=()=>cancelAnimationFrame(glide)
  function paint() {
    const {x,y,z}=at, tile=24*z/2**Math.floor(Math.log2(z)), wrap=v=>((v+48)%tile+tile)%tile
    world.style.willChange='transform'
    world.style.transform='translate('+x+'px,'+y+'px) scale('+z+')'
    grid.style.transform='translate('+wrap(x)+'px,'+wrap(y)+'px) scale('+tile/24+')'
    moved()
    settle()
  }
  function pan(dx,dy) {
    stop()
    at.x+=dx
    at.y+=dy
    paint()
  }
  function zoom(z,x=room()[0]/2,y=room()[1]/2) {
    const p=point(x,y)
    at.z=clamp(z,.2,4)
    pan(x-p.x*at.z-at.x,y-p.y*at.z-at.y)
  }
  function look(b,z=at.z) {
    const [w,h]=room()
    at.z=z
    pan(w/2-(b.x+b.w/2)*z-at.x,Math.max(40,(h-60)/2)-(b.y+b.h/2)*z-at.y)
  }
  function fit(b,max=2) {
    const [w,h]=room()
    if (b) look(b,clamp(Math.min((w-60)/b.w,(h-130)/b.h),.2,max))
  }
  function expose({x,y,w,h}) {
    const off=(from,size,room,end)=>from<24?24-from:Math.min(0,Math.max(24-from,room-end-from-size)), {z}=at
    const dx=off(x*z+at.x,w*z,room()[0],24), dy=off(y*z+at.y,h*z,room()[1],84)
    if (dx||dy) pan(dx,dy)
  }
  function coast(speed,then=performance.now()) {
    const [vx,vy]=speed.map(v=>v*Math.min(1,1/Math.hypot(...speed)))
    glide=requestAnimationFrame(now=>{
      const dt=Math.max(0,now-then), slow=Math.exp(-dt/110)
      at.x+=vx*dt
      at.y+=vy*dt
      paint()
      if (Math.hypot(vx,vy)>.02) coast([vx*slow,vy*slow],now)
    })
  }
  const seen=()=>({...point(0,0),w:room()[0]/at.z,h:room()[1]/at.z})
  const center=()=>point(room()[0]/2,room()[1]/2)
  return {point,seen,center,paint,pan,zoom,look,fit,expose,coast,stop}
}
