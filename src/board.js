import { Type, ImagePlus, MoveUpRight, Minus, Plus, Trash2, Crop, Captions, Copy, Scaling, BringToFront, SendToBack, Check, X, RotateCcw } from 'lucide'
import { el, button, json } from './ui'
import { edit, dispose, picture } from './editor'

const sessions={}
const colors=['','#e0a93f','#58b58a','#5b9bf5','#a883ee','#e87f7f']
let clip
const pack=it=>JSON.stringify(Object.fromEntries(Object.entries(it).sort()))
const blank=it=>it.type==='text'&&/^(<\/?(p|div|h\d|br)\b[^>]*>|\s|&nbsp;)*$/.test(it.html??it.text??'')
const typing=node=>node.closest?.('[contenteditable]:not([contenteditable=false]),input,textarea,select')
function bounds(items) {
  if (!items.length) return
  const x=items.flatMap(i=>[i.x,i.x+i.w]), y=items.flatMap(i=>[i.y,i.y+i.h])
  const left=Math.min(...x), top=Math.min(...y)
  return {x:left,y:top,w:Math.max(...x)-left,h:Math.max(...y)-top}
}
const touches=(a,b)=>a.x<b.x+b.w&&a.x+a.w>b.x&&a.y<b.y+b.h&&a.y+a.h>b.y
async function print(blob) {
  const b=await createImageBitmap(blob), c=el(null,'canvas').getContext('2d')
  c.drawImage(b,0,0,16,16)
  return [b.width,b.height,...c.getImageData(0,0,16,16).data].join()
}
function png(box) {
  const img=box.querySelector('img'), [l,t,r,b]=box.item.crop||[0,0,0,0], c=el(null,'canvas')
  c.width=Math.max(1,img.naturalWidth*(100-l-r)/100)
  c.height=Math.max(1,img.naturalHeight*(100-t-b)/100)
  c.getContext('2d').drawImage(img,-img.naturalWidth*l/100,-img.naturalHeight*t/100)
  return new Promise(resolve=>c.toBlob(resolve))
}

export function board(body,tools,pageId) {
  const session=sessions[pageId]??={camera:json(Local.get(pageId+':camera'),null),past:[],future:[]}
  let fresh=!session.camera
  const camera=session.camera??={x:0,y:0,z:1}
  const {past,future}=session
  const grid=el(body,'div','grid'), world=el(body,'div','world')
  el(body,'p','hint muted',matchMedia('(pointer:coarse)').matches?'Double-tap to write, or add an image or arrow above':'Double-click to write · paste or drop images · scroll to move around')
  const guides=[el(body,'i','guide'),el(body,'i','guide across')], frame=el(body,'div','handles'), marquee=el(body,'div','marquee')
  const boxes=new Map(), fingers=new Map()
  let selection=[], editing, cropping, act, pointer, space, hold, glide, lastTap, lines, present, view={w:0,h:0,cw:0,ch:0}
  const all=()=>[...boxes.values()]
  const kept=()=>all().filter(b=>!b.pending&&!blank(b.item)).map(b=>b.item)
  const top=()=>Math.max(0,...all().map(b=>b.item.z||0))
  const save=()=>Store.setItems(pageId,kept())
  const point=(x,y)=>({x:(x-camera.x)/camera.z,y:(y-camera.y)/camera.z})
  const center=()=>point(body.clientWidth/2,body.clientHeight/2)
  const local=e=>{ const r=body.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top] }
  const place2d=(node,x,y,w,h)=>Object.assign(node.style,{transform:'translate('+x+'px,'+y+'px)',width:w+'px',height:h+'px'})
  const settle=debounce(()=>{
    world.style.willChange=''
    Local.set(pageId+':camera',JSON.stringify(camera))
  },150)

  function log() {
    const now=new Map(kept().map(i=>[i.id,pack(i)]))
    const entry=[...new Set([...present.keys(),...now.keys()])].filter(id=>present.get(id)!==now.get(id)).map(id=>[id,present.get(id),now.get(id)])
    present=now
    if (!entry.length) return
    past.push(entry)
    future.length=0
    return entry
  }
  const done=()=>{ save(); return log() }
  const later=debounce(log,400)
  function travel(from,to,side,entry=from.at(-1)) {
    if (!entry) return
    from.splice(from.indexOf(entry),1)
    to.push(entry)
    const items=new Map(Store.getItems(pageId).map(i=>[i.id,i]))
    for (const change of entry) change[side]?items.set(change[0],JSON.parse(change[side])):items.delete(change[0])
    Store.setItems(pageId,[...items.values()])
    document.querySelector('.whiteboard')?.sync?.()
  }
  const undo=()=>{ log(); travel(past,future,1) }
  const redo=()=>{ log(); travel(future,past,2) }
  body.sync=()=>{
    if (!act?.moved) log()
    const items=Store.getItems(pageId), next=new Map(items.map(i=>[i.id,i]))
    const busy=box=>box.pending||box===editing||box===cropping||act?.moved&&selection.includes(box)
    present=new Map(items.map(i=>[i.id,pack(i)]))
    for (const box of all()) if (!next.has(box.item.id)&&!busy(box)) remove(box)
    for (const [id,it] of next) {
      const box=boxes.get(id)
      if (box&&(busy(box)||pack(box.item)===present.get(id))) continue
      if (box&&box.item.src===it.src&&box.item.html===it.html) { box.item={...it}; place(box) }
      else { if (box) remove(box); mount({...it}) }
    }
    select(selection.map(b=>boxes.get(b.item.id)).filter(Boolean))
    menu()
  }

  function paint() {
    const {x,y,z}=camera, tile=24*z/2**Math.floor(Math.log2(z)), wrap=v=>((v+48)%tile+tile)%tile
    world.style.willChange='transform'
    world.style.transform='translate('+x+'px,'+y+'px) scale('+z+')'
    grid.style.transform='translate('+wrap(x)+'px,'+wrap(y)+'px) scale('+tile/24+')'
    percent.textContent=Math.round(z*100)+'%'
    layout()
    settle()
  }
  function layout() {
    const b=bounds(selection.map(b=>b.item)), {z}=camera
    frame.hidden=context.hidden=!b
    if (!b) return
    const x=b.x*z+camera.x, y=b.y*z+camera.y, w=b.w*z, h=b.h*z, {cw,ch}=view
    place2d(frame,x,y,w,h)
    const {item}=selection[0]
    for (const [i,dot] of [...frame.querySelectorAll('.end')].entries()) Object.assign(dot.style,{left:(item.w<0)!==!!i?'100%':0,top:(item.h<0)!==!!i?'100%':0})
    const below=y+h+14+(item.caption?26*z:0), above=y-ch-14
    context.style.transform='translate('+clamp(x+w/2-cw/2,8,Math.max(8,view.w-cw-8))+'px,'+(above>=8?Math.min(above,view.h-ch-8):below+ch<view.h-8?Math.max(8,below):8)+'px)'
  }
  function zoom(scale,x=body.clientWidth/2,y=body.clientHeight/2) {
    cancelAnimationFrame(glide)
    const p=point(x,y)
    camera.z=clamp(scale,.2,4)
    camera.x=x-p.x*camera.z
    camera.y=y-p.y*camera.z
    paint()
  }
  function look(b,z=camera.z) {
    cancelAnimationFrame(glide)
    camera.z=z
    camera.x=body.clientWidth/2-(b.x+b.w/2)*z
    camera.y=body.clientHeight/2-(b.y+b.h/2)*z
    paint()
  }
  function fit(max=2) {
    const b=bounds(all().map(b=>b.item))
    if (b) look(b,clamp(Math.min((body.clientWidth-90)/b.w,(body.clientHeight-90)/b.h),.2,max))
  }

  function select(list) {
    if (list.length===selection.length&&list.every(b=>selection.includes(b))) return
    if (cropping) finishCrop()
    selection.forEach(b=>b.classList.remove('selected'))
    selection=list
    selection.forEach(b=>b.classList.add('selected'))
    if (editing&&(list.length!==1||list[0]!==editing)) leave()
    menu()
  }
  const toggle=box=>select(selection.includes(box)?selection.filter(b=>b!==box):[...selection,box])
  function menu() {
    context.replaceChildren()
    frame.replaceChildren()
    const [box]=selection
    if (!box) return layout()
    const it=box.item, single=selection.length===1
    if (single&&it.type==='arrow') for (const end of ['from','to']) el(frame,'i','end').dataset.grip=end
    else if (single) for (const grip of ['nw','ne','se','sw',...cropping?['n','e','s','w']:[]]) el(frame,'i',grip.length>1?'corner '+grip:'edge '+grip).dataset.grip=grip
    frame.classList.toggle('line',single&&it.type==='arrow')
    frame.classList.toggle('cropping',!!cropping)
    if (cropping) {
      button(context,RotateCcw,'Reset crop',()=>{ setCrop(box,full(it)); layout() })
      button(context,X,'Cancel crop',()=>finishCrop(true))
      button(context,Check,'Done',()=>finishCrop(),'active')
      return layout()
    }
    if (single&&it.type==='image'&&!box.pending) {
      button(context,Crop,'Crop image',()=>crop(box))
      button(context,Captions,'Edit caption',()=>caption(box))
    }
    if (single&&it.type==='text') {
      for (const n of [-2,2]) button(context,n<0?'A−':'A+',n<0?'Smaller':'Larger',()=>{
        it.fontSize=clamp((it.fontSize||16)+n,8,96)
        place(box)
        save()
        later()
      })
      const tint=(color,title,run)=>button(context,'',title,run,'tint').style.setProperty('--card',color||'var(--side)')
      tint(it.color,'Card color',()=>{
        context.replaceChildren()
        for (const color of colors) tint(color,color?'Card color '+color:'No card color',()=>{
          it.color=color||undefined
          place(box)
          done()
          menu()
        })
      })
    }
    const front=selection.some(b=>all().some(o=>!selection.includes(o)&&(o.item.z||1)>=(b.item.z||1)&&touches(bounds([o.item]),bounds([b.item]))))
    button(context,front?BringToFront:SendToBack,front?'Bring to front':'Send to back',()=>{
      const order=[...selection].sort((a,b)=>a.item.z-b.item.z)
      let z=front?top()+1:Math.min(1,...all().map(b=>b.item.z||1))-selection.length-1
      for (const b of order) { b.item.z=z++; place(b) }
      done()
      menu()
    })
    button(context,Copy,'Duplicate',duplicate)
    button(context,Trash2,'Delete item',erase,'danger')
    layout()
  }

  const anchor=tie=>{
    const it=boxes.get(tie?.id)?.item
    return it&&{x:it.x+tie.x*it.w,y:it.y+tie.y*it.h}
  }
  function place(box) {
    const it=box.item
    if (it.type==='arrow') {
      const a=anchor(it.from)||it, b=anchor(it.to)||{x:it.x+it.w,y:it.y+it.h}
      Object.assign(it,{x:a.x,y:a.y,w:b.x-a.x,h:b.y-a.y})
      Object.assign(box.firstChild.style,{width:Math.hypot(it.w,it.h)+'px',transform:'rotate('+Math.atan2(it.h,it.w)+'rad)'})
    } else {
      Object.assign(box.style,{width:it.w+'px',height:it.h+'px'})
      for (const other of boxes.values()) if (other.item.type==='arrow'&&[other.item.from?.id,other.item.to?.id].includes(it.id)) place(other)
    }
    Object.assign(box.style,{left:it.x+'px',top:it.y+'px',zIndex:it.z||1})
    if (it.type==='text') {
      box.style.fontSize=(it.fontSize||16)+'px'
      box.style.setProperty('--card',it.color||'')
    }
    if (it.type==='image') {
      const [l,t,r,b]=it.crop||[0,0,0,0], w=100-l-r, h=100-t-b, cap=box.lastChild
      Object.assign(box.querySelector('img').style,{width:10000/w+'%',height:10000/h+'%',left:-l*100/w+'%',top:-t*100/h+'%'})
      if (cap!==document.activeElement) cap.textContent=it.caption||''
    }
  }
  function mount(it,wait) {
    const box=el(world,'div','box '+it.type)
    box.id='box-'+it.id
    box.item=it
    box.reveal=()=>{
      box.fill?.()
      look(bounds([box.item]))
      select([box])
    }
    boxes.set(it.id,box)
    if (it.type==='text') {
      let ed
      box.fill=()=>{
        box.fill=null
        ed=edit(box,it.html??textToHtml(it.text),html=>{ box.item.html=html; save() })
        ed.on('transaction',()=>session.caret=ed.state.selection.from)
      }
      if (!wait) box.fill()
      box.addEventListener('focusin',()=>{
        Object.assign(session,{editing:it.id,left:Infinity})
        if (editing!==box) write(box)
      })
      box.addEventListener('focusout',e=>{
        session.left=performance.now()
        if (e.relatedTarget?.closest('.ProseMirror')&&!box.contains(e.relatedTarget)&&editing===box) select([])
      })
      box.addEventListener('keydown',e=>{
        if (e.key!=='Escape'||document.querySelector('[role=listbox]')) return
        e.stopPropagation()
        leave()
      },true)
    } else if (it.type==='image') {
      const img=el(el(box,'div','photo'),'img')
      img.draggable=false
      img.alt=it.caption||''
      if (it.src) imageUrl(it.src).then(url=>{ if (url) img.src=url; else box.classList.add('missing') })
      el(box,'figcaption')
    } else el(box,'div','shaft')
    place(box)
    return box
  }
  function remove(box) {
    boxes.delete(box.item.id)
    if (box===cropping) cropping=null
    if (box===editing) editing=session.editing=null
    dispose(box)
    box.remove()
  }
  function erase() {
    const list=selection
    if (!list.length) return
    select([])
    list.forEach(b=>boxes.has(b.item.id)&&remove(b))
    const entry=done()
    if (!entry) return
    toast(list.length>1?list.length+' items deleted':'Item deleted')
    button(toastMsg,'Undo','Undo delete',()=>{
      toastEl.hidden=true
      if (past.includes(entry)) travel(past,future,1,entry)
    })
  }
  function insert(list,dx=0,dy=0) {
    if (boxes.size+list.length>500) return toast('A board holds up to 500 items.',true)
    select([])
    const ids=new Map(list.map(i=>[i.id,uid()])), tie=a=>ids.has(a?.id)?{...a,id:ids.get(a.id)}:undefined
    let z=top()
    const added=[...list].sort((a,b)=>(a.z||0)-(b.z||0)).map(i=>mount({...i,id:ids.get(i.id),x:i.x+dx,y:i.y+dy,z:++z,from:tie(i.from),to:tie(i.to)}))
    added.forEach(place)
    select(added)
    return added
  }
  const add=(props,p=center())=>insert([{id:'new',x:p.x-props.w/2,y:p.y-props.h/2,...props}])?.[0]
  const duplicate=()=>{ if (insert(selection.filter(b=>!b.pending).map(b=>b.item),28,28)) done() }
  function write(box,e) {
    box.fill?.()
    select([box])
    editing=box
    session.editing=box.item.id
    box.classList.add('editing')
    const ed=box.querySelector('.editor').editor
    if (ed.isFocused) return
    ed.view.focus()
    ed.commands.focus(e?ed.view.posAtCoords({left:e.clientX,top:e.clientY})?.pos??'end':'end',{scrollIntoView:false})
  }
  function leave() {
    const box=editing
    if (!box) return
    editing=session.editing=null
    box.classList.remove('editing')
    if (box.contains(document.activeElement)) body.focus({preventScroll:true})
    if (blank(box.item)) {
      remove(box)
      select(selection.filter(b=>b!==box))
      save()
    }
    log()
    body.sync()
  }
  const text=p=>{
    const box=add({type:'text',html:'',w:250,h:130,...p&&{x:p.x-24,y:p.y-20}})
    if (box) write(box)
  }
  function caption(box) {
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
      if (box.isConnected) { done(); layout() }
    }
  }

  function full({x,y,w,h,crop:[l,t,r,b]=[0,0,0,0]}) {
    const W=w*100/(100-l-r), H=h*100/(100-t-b)
    return {x:x-W*l/100,y:y-H*t/100,w:W,h:H}
  }
  function setCrop(box,{x,y,w,h}) {
    const f=full(box.item)
    Object.assign(box.item,{x,y,w,h,crop:[(x-f.x)/f.w,(y-f.y)/f.h,(f.x+f.w-x-w)/f.w,(f.y+f.h-y-h)/f.h].map(v=>clamp(v*100,0,99))})
    place(box)
  }
  function crop(box) {
    cropping=box
    box.start={crop:undefined,...box.item}
    box.classList.add('cropping')
    menu()
    body.focus({preventScroll:true})
  }
  function finishCrop(cancel) {
    const box=cropping
    cropping=null
    box.classList.remove('cropping')
    if (cancel) { Object.assign(box.item,box.start); place(box) }
    done()
    menu()
  }

  function gather() {
    const area=seen(), items=all().map(b=>b.item).filter(i=>i.type!=='arrow'&&touches(i,area)&&!selection.some(b=>b.item===i))
    lines=[items.flatMap(i=>[i.x,i.x+i.w/2,i.x+i.w]),items.flatMap(i=>[i.y,i.y+i.h/2,i.y+i.h])]
  }
  function snap(e,...values) {
    return values.map((list,axis)=>{
      let best, at
      if (!e.altKey) for (const v of list) for (const line of lines[axis]) if (Math.abs(line-v)<Math.abs(best??6/camera.z)) { best=line-v; at=line }
      guides[axis].hidden=best==null
      if (best!=null) guides[axis].style.transform=axis?'translateY('+(at*camera.z+camera.y)+'px)':'translateX('+(at*camera.z+camera.x)+'px)'
      return best
    })
  }
  const unguide=()=>guides.forEach(g=>g.hidden=true)
  function pan() {
    const {x,y}=camera
    let vx=0, vy=0, last
    return {
      move(dx,dy,e) {
        const nx=x+dx, ny=y+dy, dt=Math.max(1,e.timeStamp-(last??e.timeStamp-16))
        vx=vx*.3+(nx-camera.x)/dt*.7
        vy=vy*.3+(ny-camera.y)/dt*.7
        last=e.timeStamp
        camera.x=nx
        camera.y=ny
        paint()
      },
      end(e) {
        if (e.pointerType==='mouse'||e.type!=='pointerup'||e.timeStamp-last>60||Math.hypot(vx,vy)<.2) return
        let then=performance.now()
        const step=now=>{
          const dt=Math.max(0,now-then), slow=Math.exp(-dt/260)
          then=now
          camera.x+=vx*dt
          camera.y+=vy*dt
          vx*=slow
          vy*=slow
          paint()
          if (Math.hypot(vx,vy)>.02) glide=requestAnimationFrame(step)
        }
        glide=requestAnimationFrame(step)
      }
    }
  }
  function change(begin,move) {
    let start
    const restore=()=>{ start.forEach(([b,it])=>b.item={...it}); start.forEach(([b])=>place(b)) }
    return {
      begin() {
        begin?.()
        start=selection.map(b=>[b,{...b.item}])
        gather()
      },
      move(dx,dy,e) { move(dx/camera.z,dy/camera.z,e,start); layout() },
      end() { unguide(); if (!cropping) { done(); menu() } },
      cancel() { unguide(); restore(); menu() }
    }
  }
  const shift=(box,toggles)=>change(()=>{ if (!selection.includes(box)) select(toggles?[...selection,box]:[box]) },(dx,dy,e,start)=>{
    if (cropping) {
      const it=start[0][1], f=full(it)
      return setCrop(box,{...it,x:clamp(it.x+dx,f.x,f.x+f.w-it.w),y:clamp(it.y+dy,f.y,f.y+f.h-it.h)})
    }
    const b=bounds(start.map(s=>s[1])), thirds=(v,size)=>[v,v+size/2,v+size]
    const [sx=0,sy=0]=snap(e,thirds(b.x+dx,b.w),thirds(b.y+dy,b.h)), ids=start.map(s=>s[1].id)
    for (const [box,it] of start) {
      Object.assign(box.item,{x:it.x+dx+sx,y:it.y+dy+sy})
      for (const end of ['from','to']) if (!ids.includes(it[end]?.id)) delete box.item[end]
    }
    start.forEach(([b])=>place(b))
  })
  const resize=(box,grip)=>change(null,(dx,dy,e,[[,s]])=>{
    const west=grip.includes('w'), north=grip.includes('n'), wide=/[ew]/.test(grip), tall=/[ns]/.test(grip), it=box.item
    const [sx,sy]=snap(e,wide?[(west?s.x:s.x+s.w)+dx]:[],tall?[(north?s.y:s.y+s.h)+dy]:[])
    let w=s.w+(wide?(dx+(sx||0))*(west?-1:1):0), h=s.h+(tall?(dy+(sy||0))*(north?-1:1):0)
    if (cropping) {
      const f=full(s)
      w=clamp(w,Math.min(24,s.w),west?s.x+s.w-f.x:f.x+f.w-s.x)
      h=clamp(h,Math.min(24,s.h),north?s.y+s.h-f.y:f.y+f.h-s.y)
    } else if (it.type==='image'&&!e.shiftKey) {
      const k=Math.max(sx!=null?w/s.w:sy!=null?h/s.h:Math.max(w/s.w,h/s.h),Math.min(1,40/Math.min(s.w,s.h)))
      w=s.w*k
      h=s.h*k
    } else {
      w=Math.max(it.type==='text'?70:40,w)
      h=Math.max(it.type==='text'?48:40,h)
    }
    const next={x:west?s.x+s.w-w:s.x,y:north?s.y+s.h-h:s.y,w,h}
    if (cropping) setCrop(box,next)
    else { Object.assign(it,next); place(box) }
  })
  function stretch(box,end) {
    let target
    const mark=next=>{ target?.classList.remove('target'); target=next; target?.classList.add('target') }
    const act=change(null,(dx,dy,e,[[,s]])=>{
      const it=box.item, from=end==='from', fixed=from?{x:s.x+s.w,y:s.y+s.h}:s, other=it[from?'to':'from']?.id
      const p={x:(from?s.x:s.x+s.w)+dx,y:(from?s.y:s.y+s.h)+dy}, area={x:p.x-6/camera.z,y:p.y-6/camera.z,w:12/camera.z,h:12/camera.z}
      mark(e.altKey?null:all().filter(b=>b.item.type!=='arrow'&&b.item.id!==other&&!b.pending&&touches(b.item,area)).sort((a,b)=>(b.item.z||1)-(a.item.z||1))[0])
      delete it[end]
      if (target) {
        const t=target.item, x=clamp((p.x-t.x)/t.w,0,1), y=clamp((p.y-t.y)/t.h,0,1)
        const side=[x*t.w,(1-x)*t.w,y*t.h,(1-y)*t.h], near=side.indexOf(Math.min(...side))
        it[end]={id:t.id,x:near<2?near:x,y:near<2?y:near-2}
        unguide()
      } else {
        lines[0].push(fixed.x)
        lines[1].push(fixed.y)
        const [sx=0,sy=0]=snap(e,[p.x],[p.y])
        lines.forEach(l=>l.pop())
        p.x+=sx
        p.y+=sy
      }
      Object.assign(it,from?{x:p.x,y:p.y,w:fixed.x-p.x,h:fixed.y-p.y}:{x:s.x,y:s.y,w:p.x-s.x,h:p.y-s.y})
      place(box)
    })
    const {end:finish,cancel}=act
    return {...act,end() { mark(); finish() },cancel() { mark(); cancel() }}
  }
  function lasso(e) {
    const [x,y]=local(e), base=selection, a=point(x,y)
    return {
      move(dx,dy) {
        marquee.hidden=false
        place2d(marquee,Math.min(x,x+dx),Math.min(y,y+dy),Math.abs(dx),Math.abs(dy))
        const area=bounds([{...a,w:dx/camera.z,h:dy/camera.z}])
        select(all().filter(b=>base.includes(b)||touches(bounds([b.item]),area)))
      },
      end() { marquee.hidden=true }
    }
  }
  function tap(e,box,target) {
    const twice=lastTap&&e.timeStamp-lastTap.timeStamp<400&&Math.hypot(e.clientX-lastTap.clientX,e.clientY-lastTap.clientY)<24
    lastTap=twice?null:e
    if (cropping) { if (box!==cropping) finishCrop(); return }
    if (!box) {
      select([])
      if (twice) text(point(...local(e)))
    } else if (e.shiftKey) toggle(box)
    else if (target.closest('button,input,a')) select([box])
    else if (selection.length!==1||selection[0]!==box) select([box])
    else if (box.item.type==='text') { if (editing!==box) write(box,e) }
    else if (box.item.type==='image'&&!box.pending) {
      if (target.closest('figcaption')) caption(box)
      else if (twice) crop(box)
    }
  }
  body.onpointerdown=e=>{
    const {target}=e
    if (target.closest('.context,.zoom')||e.button>1) return
    cancelAnimationFrame(glide)
    clearTimeout(hold)
    const mouse=e.pointerType==='mouse', pans=space||e.button===1, box=target.closest('.box'), {grip}=target.dataset
    const text=typing(target)&&(box===editing||target.closest('figcaption'))
    if (mouse&&!pans&&text) return
    if (e.isPrimary) fingers.clear()
    fingers.set(e.pointerId,e)
    if (fingers.size>1) {
      if (act?.moved) (act.cancel||act.end)?.(e)
      act={moved:true}
      for (const id of fingers.keys()) body.setPointerCapture(id)
      return
    }
    const scroller=text&&box?.querySelector('.editor')
    if (pans) act=pan()
    else if (grip) act={...grip.length>2||grip==='to'?stretch(selection[0],grip):resize(selection[0],grip),now:true}
    else if (cropping?box===cropping:box&&!text&&(mouse||selection.includes(box))) act=shift(box,e.shiftKey)
    else if (scroller?.scrollHeight>scroller?.clientHeight+1) {
      const from=scroller.scrollTop
      act={move:(dx,dy)=>scroller.scrollTop=from-dy}
    } else act=mouse&&e.shiftKey&&!box?lasso(e):pan()
    Object.assign(act,{x:e.clientX,y:e.clientY,tap:pans||grip?null:up=>tap(up,box,target)})
    if (!mouse&&box&&!pans&&!cropping&&!text&&!selection.includes(box)) hold=setTimeout(()=>{
      if (!act||act.moved) return
      toggle(box)
      Object.assign(act,shift(box),{tap:null})
    },500)
  }
  body.onpointermove=e=>{
    const mouse=e.pointerType==='mouse'
    pointer=mouse?local(e):null
    if (!fingers.has(e.pointerId)) return
    if (mouse&&!e.buttons) return lift(e)
    if (fingers.size>1) {
      const span=()=>{
        const [a,b]=[...fingers.values()].map(local)
        return {x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,d:Math.hypot(a[0]-b[0],a[1]-b[1])||1}
      }
      const a=span()
      fingers.set(e.pointerId,e)
      const b=span()
      camera.x+=b.x-a.x
      camera.y+=b.y-a.y
      return zoom(camera.z*b.d/a.d,b.x,b.y)
    }
    fingers.set(e.pointerId,e)
    if (!act.moved) {
      if (Math.hypot(e.clientX-act.x,e.clientY-act.y)<(act.now?1:mouse?3:8)) return
      clearTimeout(hold)
      body.setPointerCapture(e.pointerId)
      if (!mouse&&!act.now) Object.assign(act,{x:e.clientX,y:e.clientY})
      act.begin?.()
      act.moved=true
      body.classList.add('dragging')
    }
    act.move(e.clientX-act.x,e.clientY-act.y,e)
  }
  function lift(e) {
    if (!fingers.delete(e.pointerId)) return
    clearTimeout(hold)
    if (fingers.size) {
      const [rest]=fingers.values()
      act={...pan(),x:rest.clientX,y:rest.clientY,moved:true}
      return
    }
    const last=act
    act=null
    body.classList.remove('dragging')
    if (last?.moved) last.end?.(e)
    else if (e.type==='pointerup') last?.tap?.(e)
  }
  body.onpointerup=body.onpointercancel=lift
  body.onpointerleave=()=>pointer=null
  body.onmousedown=e=>{ if (e.button===1||space||e.target.closest('.context,.zoom')||editing&&!typing(e.target)) e.preventDefault() }
  body.oncontextmenu=e=>{ if (e.pointerType==='touch'&&!typing(e.target)) e.preventDefault() }
  body.onwheel=e=>{
    const unit=e.deltaMode?32:1, box=e.target.closest('.box'), scroller=e.target.closest('.editor')
    if (!e.ctrlKey&&!e.metaKey&&scroller&&selection.includes(box)&&scroller.scrollHeight>scroller.clientHeight+1) return
    e.preventDefault()
    if (e.ctrlKey||e.metaKey) return zoom(camera.z*Math.exp(-clamp(e.deltaY*unit,-24,24)*.01),...local(e))
    cancelAnimationFrame(glide)
    const sideways=e.shiftKey&&!e.deltaX
    camera.x-=(sideways?e.deltaY:e.deltaX)*unit
    camera.y-=(sideways?0:e.deltaY)*unit
    paint()
  }

  async function images(files,p=center()) {
    const loaded=(await Promise.all(files.map(async file=>{
      const img=new Image()
      img.src=URL.createObjectURL(file)
      try { await img.decode(); return {file,img} } catch { toast('Could not read that image.',true) }
    }))).filter(Boolean)
    if (!loaded.length||!body.isConnected) return
    const room=body.clientWidth*.8/camera.z, shapes=loaded.reduce((sum,{img})=>sum+img.width/img.height,0)
    const tall=Math.min(220,Math.max(80,(room-24*loaded.length)/shapes),Math.max(...loaded.map(l=>l.img.height)))
    let x=0
    const added=insert(loaded.map(({img},id)=>{
      const w=loaded.length>1?tall*img.width/img.height:Math.min(360,img.width,room), h=img.height*w/img.width
      const it={id,type:'image',x,y:-h/2,w,h}
      x+=w+24
      return it
    }),p.x,p.y)
    if (!added) return
    added.forEach((box,i)=>{
      box.item.x-=(x-24)/2
      box.pending=true
      box.classList.add('pending')
      box.querySelector('img').src=loaded[i].img.src
      place(box)
    })
    menu()
    body.focus({preventScroll:true})
    for (const [i,box] of added.entries()) {
      const src=await picture(loaded[i].file)
      box.pending=false
      box.classList.remove('pending')
      if (!boxes.has(box.item.id)) { if (src) noteDroppedImages(src,null); continue }
      if (src) box.item.src=src
      else { select(selection.filter(b=>b!==box)); remove(box); continue }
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
  function paste(list,p=center()) {
    list=list.filter(i=>i&&['text','image','arrow'].includes(i.type)&&[i.x,i.y,i.w,i.h].every(Number.isFinite))
    const b=bounds(list)
    if (!b) return
    let dx=p.x-b.x-b.w/2, dy=p.y-b.y-b.h/2
    while (all().some(o=>Math.hypot(o.item.x-list[0].x-dx,o.item.y-list[0].y-dy)<1)) { dx+=24; dy+=24 }
    if (insert(list,dx,dy)) done()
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
    const box=add({type:'text',html:'',w:320,h:48},p)
    if (!box) return
    const clipboardData=new DataTransfer(), dom=box.querySelector('.ProseMirror')
    if (html) clipboardData.setData('text/html',html)
    clipboardData.setData('text/plain',plain)
    dom.dispatchEvent(new ClipboardEvent('paste',{clipboardData,cancelable:true}))
    if (blank(box.item)) { select([]); return remove(box) }
    box.item.h=clamp(dom.scrollHeight+2,48,480)
    place(box)
    body.focus({preventScroll:true})
    done()
    layout()
  }
  function copy(e) {
    const list=selection.filter(b=>!b.pending), items=list.map(b=>b.item)
    if (!items.length||!getSelection().isCollapsed) return
    e.preventDefault()
    const html=items.map(i=>i.html||escapeHtml(i.caption||'')).join('')
    const words=el(null,'template')
    words.innerHTML=html.replace(/<\/(p|h\d|li)>/g,'$&\n')
    e.clipboardData.setData('text/html','<div data-board="'+escapeHtml(JSON.stringify(items))+'">'+html+'</div>')
    e.clipboardData.setData('text/plain',words.content.textContent.trim())
    if (items.length===1&&items[0].type==='image'&&list[0].querySelector('img').naturalWidth&&window.ClipboardItem) {
      const blob=png(list[0]), copied=items.map(i=>({...i}))
      navigator.clipboard.write([new ClipboardItem({'image/png':blob})]).then(async()=>clip={items:copied,print:await print(await blob)}).catch(()=>{})
    }
    if (e.type==='cut') erase()
  }
  function key(e) {
    const ctrl=e.ctrlKey||e.metaKey, name=e.key.toLowerCase(), arrow=['arrowleft','arrowup','arrowright','arrowdown'].indexOf(name)
    if (e.target.closest('button')&&[' ','enter'].includes(name)) return
    let run
    if (name===' ') run=()=>body.classList.toggle('space',space=true)
    else if (name==='escape') run=()=>cropping?finishCrop(true):select([])
    else if (cropping) run=name==='enter'&&(()=>finishCrop())
    else if (ctrl) run={a:()=>select(all()),d:duplicate,z:e.shiftKey?redo:undo,y:redo}[name]
    else if (['delete','backspace'].includes(name)) run=erase
    else if (name==='enter'&&selection.length===1&&selection[0].item.type==='text') run=()=>write(selection[0])
    else if (arrow>=0&&selection.length) run=()=>{
      const step=(arrow<2?-1:1)*(e.shiftKey?10:1), ids=selection.map(b=>b.item.id)
      for (const {item} of selection) {
        item[arrow%2?'y':'x']+=step
        for (const end of ['from','to']) if (!ids.includes(item[end]?.id)) delete item[end]
      }
      selection.forEach(place)
      layout()
      save()
      later()
    }
    if (!run) return
    e.preventDefault()
    run()
  }
  const listen=(type,run)=>document.addEventListener(type,function on(e){
    const at=document.activeElement
    if (!body.isConnected) document.removeEventListener(type,on)
    else if (body.offsetParent&&(at===document.body||body.contains(at))&&!e.defaultPrevented&&!typing(at)) run(e)
  })
  listen('keydown',key)
  listen('copy',copy)
  listen('cut',copy)
  listen('paste',e=>bring(e,pointer?point(...pointer):undefined))
  listen('keyup',e=>{ if (e.key===' ') body.classList.toggle('space',space=false) })
  body.onblur=()=>body.classList.toggle('space',space=false)
  body.ondragover=e=>{ if (['Files','text/html'].some(t=>e.dataTransfer.types.includes(t))) e.preventDefault() }
  body.ondrop=e=>{ if (!e.defaultPrevented) bring(e,point(...local(e))) }

  const tool=(icon,title,run)=>button(tools,icon,title,()=>{ body.focus({preventScroll:true}); run() })
  tool(Type,'Text box',()=>text())
  tool(ImagePlus,'Add image',()=>{
    const f=el(null,'input')
    Object.assign(f,{type:'file',accept:'image/*',multiple:true,onchange:()=>images([...f.files])})
    f.click()
  })
  tool(MoveUpRight,'Arrow',()=>{ if (add({type:'arrow',w:155,h:-80})) done() })
  const controls=el(body,'div','zoom')
  button(controls,Minus,'Zoom out',()=>zoom(camera.z/1.2))
  const percent=button(controls,'','Reset zoom',()=>zoom(1))
  button(controls,Plus,'Zoom in',()=>zoom(camera.z*1.2))
  button(controls,Scaling,'Fit all',()=>fit())
  const context=el(body,'div','context')
  body.tabIndex=0
  marquee.hidden=true
  unguide()
  const seen=()=>({...point(0,0),w:body.clientWidth/camera.z,h:body.clientHeight/camera.z})
  const waiting=Store.getItems(pageId).map(i=>mount({...i},true)).filter(b=>b.fill).sort((a,b)=>touches(b.item,seen())-touches(a.item,seen()))
  function fill(ms) {
    const end=performance.now()+ms
    while (waiting.length&&performance.now()<end) {
      const box=waiting.shift()
      if (box.isConnected) box.fill?.()
    }
    if (waiting.length) requestAnimationFrame(()=>fill(fingers.size?0:8))
  }
  all().forEach(b=>b.item.type==='arrow'&&place(b))
  present=new Map(kept().map(i=>[i.id,pack(i)]))
  new ResizeObserver(()=>{
    view={w:body.clientWidth,h:body.clientHeight,cw:context.offsetWidth,ch:context.offsetHeight}
    if (fresh&&view.w) {
      fresh=false
      if (!all().some(b=>touches(bounds([b.item]),{x:0,y:0,...view}))) fit(1)
    }
    const low=editing&&view.h&&(editing.item.y+editing.item.h)*camera.z+camera.y+20-view.h
    if (low>0) {
      camera.y-=Math.min(low,Math.max(0,editing.item.y*camera.z+camera.y-view.ch-28))
      paint()
    } else layout()
  }).observe(body)
  new ResizeObserver(()=>{ view.cw=context.offsetWidth; view.ch=context.offsetHeight; layout() }).observe(context)
  paint()
  fill(40)
  if (boxes.has(session.editing)&&performance.now()-session.left<200) {
    const {caret}=session, box=boxes.get(session.editing)
    write(box)
    box.querySelector('.editor').editor.commands.setTextSelection(caret)
  }
}
