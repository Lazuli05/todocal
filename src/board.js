import { Type, ImagePlus, MoveUpRight, Undo2, Redo2, Minus, Plus, Fullscreen, Trash2, Crop, Captions, Copy, BringToFront, SendToBack, Palette, Check, X, RotateCcw } from 'lucide'
import { el, button, json, pickFiles } from './ui'
import { edit, dispose } from './editor'
import { receive } from './dates'
import { swatches } from './list'
import { camera } from './camera'
import { clipboard } from './clip'
import { history, record, travel, offer, equal } from './history'
import { snapping } from './snap'
import { caption, whole, cropped } from './photo'
import { upright, touches, bounds, free, edge, joined, exit, resized } from './shapes'

const sessions={}
const blank=it=>it.type==='text'&&/^(<\/?(p|div|h\d|br)\b[^>]*>|\s|&nbsp;)*$/.test(it.html??it.text??'')
const typing=node=>node.closest?.('[contenteditable]:not([contenteditable=false]),input,textarea,select')

export function board(body,tools,pageId) {
  const session=sessions[pageId]??=(at=>({camera:at?.z?at:{x:0,y:0,z:1},saved:!!at?.z}))(json(Local.get(pageId+':camera'),null))
  const eye=session.camera, {past,future}=history(pageId)
  const grid=el(body,'div','grid'), world=el(body,'div','world')
  el(body,'p','hint muted',matchMedia('(pointer:coarse)').matches?'Double-tap to write, or add an image or arrow below':'Double-click to write · paste or drop images · scroll to move around')
  const {snap,gather,clear}=snapping(body,eye), frame=el(body,'div','handles'), marquee=el(body,'div','marquee'), bar=el(body,'div','boardBar'), context=el(body,'div','context')
  const boxes=new Map(), fingers=new Map(), view={}
  let selection=[], editing, back, cropping, drawing, act, pointer, space, hold, lastTap, present=[]
  const {point,seen,center,paint,pan,zoom,look,fit,expose,coast,stop}=camera(body,world,grid,pageId,eye,()=>{
    percent.textContent=Math.round(eye.z*100)+'%'
    layout()
  })
  const all=()=>[...boxes.values()]
  const cards=()=>all().map(b=>b.item).filter(i=>i.type!=='arrow')
  const kept=()=>all().filter(b=>!b.pending&&!blank(b.item)).map(b=>b.item)
  const everything=()=>bounds(all().map(b=>b.item))
  const top=()=>Math.max(0,...all().map(b=>b.item.z||0))
  const save=()=>Store.setItems(pageId,kept())
  const local=e=>{ const r=body.getBoundingClientRect(); return [e.clientX-r.left,e.clientY-r.top] }
  const place2d=(node,x,y,w,h)=>Object.assign(node.style,{transform:'translate('+x+'px,'+y+'px)',width:w+'px',height:h+'px'})

  function log() {
    const before=present
    present=structuredClone(kept())
    return record(pageId,'Whiteboard',before,present)
  }
  const done=()=>{ save(); return log() }
  const rest=()=>body.focus({preventScroll:true})
  const annotate=box=>caption(box,body,()=>{ done(); layout() })
  const untie=(it,ids)=>{ for (const end of ['from','to']) if (!ids.includes(it[end]?.id)) delete it[end] }
  const later=debounce(log,400)
  body.marks=()=>{
    undoing.disabled=!past.length
    redoing.disabled=!future.length
  }
  body.flush=()=>{
    if (cropping) finishCrop(true)
    leave()
    log()
  }
  body.sync=()=>{
    if (!act?.moved) log()
    const items=Store.getItems(pageId), next=new Map(items.map(i=>[i.id,i]))
    const held=box=>box.pending||box===cropping||act?.moved&&selection.includes(box), busy=box=>held(box)||box===editing, before=new Map(present.map(i=>[i.id,i]))
    present=structuredClone(items)
    for (const box of all()) if (!next.has(box.item.id)&&!busy(box)) remove(box)
    for (const [id,it] of next) {
      const box=boxes.get(id)
      if (box&&equal(box.item,it)) continue
      if (box&&(busy(box)||it.type==='text'||box.item.src===it.src)) {
        const ed=box.querySelector('.editor')?.editor
        if (held(box)) Object.assign(box.item,Store.merge(before.get(id),box.item,it),it.html!=null&&{html:it.html})
        else box.item={...it}
        if (ed) receive(ed,it.html??textToHtml(it.text))
        if (!held(box)) place(box)
      }
      else { if (box) remove(box); mount({...it}) }
    }
    select(selection.map(b=>boxes.get(b.item.id)).filter(Boolean))
    menu()
  }

  function layout() {
    const b=bounds(selection.map(b=>b.item)), {z}=eye
    frame.hidden=context.hidden=!b
    if (!b) return
    const x=b.x*z+eye.x, y=b.y*z+eye.y, w=b.w*z, h=b.h*z, {cw,ch}=view
    place2d(frame,x,y,w,h)
    frame.classList.toggle('tiny',Math.min(w,h)<48)
    const {item}=selection[0]
    for (const [i,dot] of [...frame.querySelectorAll('.end')].entries()) Object.assign(dot.style,{left:(item.w<0)!==!!i?'100%':0,top:(item.h<0)!==!!i?'100%':0})
    const below=y+h+14+(item.caption?26*z:0), above=y-ch-14, docked=view.w<480||frame.matches('.line')
    const at=docked?view.h-ch-(view.bar?view.bar+18:8):above>=8?Math.min(above,view.h-ch-8):below+ch<view.h-8?Math.max(8,below):8
    context.style.transform='translate('+clamp((docked?view.w/2:x+w/2)-cw/2,8,Math.max(8,view.w-cw-8))+'px,'+at+'px)'
  }
  function follow() {
    const {view:v,state}=editing.querySelector('.editor').editor, c=v.coordsAtPos(state.selection.head)
    expose({...point(...local({clientX:c.left,clientY:c.top})),w:0,h:(c.bottom-c.top)/eye.z})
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
    const it=box.item, single=selection.length===1, grip=(name,cls)=>el(frame,'i',cls).dataset.grip=name
    if (single&&it.type==='arrow') for (const end of ['from','to']) grip(end,'end')
    else if (single) {
      for (const side of ['n','e','s','w']) if (!box.pending) grip(cropping?side:'link',(cropping?'edge ':'link ')+side)
      for (const corner of ['nw','ne','se','sw']) grip(corner,'corner '+corner)
    }
    frame.classList.toggle('line',single&&it.type==='arrow')
    frame.classList.toggle('cropping',!!cropping)
    if (cropping) {
      button(context,RotateCcw,'Reset crop',()=>{ setCrop(box,whole(it)); layout() })
      button(context,X,'Cancel crop',()=>finishCrop(true))
      button(context,Check,'Done',()=>finishCrop(),'active')
      return layout()
    }
    if (single&&it.type==='image'&&!box.pending) {
      button(context,Crop,'Crop image',()=>crop(box))
      button(context,Captions,'Edit caption',()=>annotate(box))
    }
    if (single&&it.type==='text') {
      for (const n of [-2,2]) button(context,n<0?'A−':'A+',n<0?'Smaller':'Larger',()=>{
        it.fontSize=clamp((it.fontSize||16)+n,8,96)
        place(box)
        grow(box)
        save()
        later()
      })
      button(context,Palette,'Card color',()=>{
        context.replaceChildren()
        button(swatches(context,it.color,color=>{ it.color=color; place(box); done() }),Check,'Done',menu)
      })
    }
    const front=selection.some(b=>all().some(o=>!selection.includes(o)&&(o.item.z||1)>=(b.item.z||1)&&touches(upright(o.item),upright(b.item))))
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

  function place(box) {
    const it=box.item
    if (it.type==='arrow') {
      Object.assign(it,joined(it,...[it.from,it.to].map(tie=>boxes.get(tie?.id)?.item)))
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
  function grow(box) {
    const it=box.item
    if (it.fixed) return
    it.least??=it.h
    box.style.height='auto'
    it.h=Math.max(it.least,box.offsetHeight)
    place(box)
    layout()
  }
  function mount(it,wait) {
    const box=el(world,'div','box '+it.type)
    box.id='box-'+it.id
    box.item=it
    box.reveal=()=>{
      box.fill?.()
      session.fitted=true
      look(upright(box.item))
      select([box])
    }
    boxes.set(it.id,box)
    if (it.type==='text') {
      let ed
      box.fill=()=>{
        box.fill=null
        ed=edit(box,box.item.html??textToHtml(box.item.text),html=>{
          box.item.html=html
          grow(box)
          if (editing===box) follow()
          save()
        })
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
    box.fill=null
    dispose(box)
    box.remove()
  }
  function erase() {
    const list=selection
    if (!list.length) return
    select([])
    list.forEach(b=>boxes.has(b.item.id)&&remove(b))
    const entry=done()
    if (entry) offer(list.length>1?list.length+' items deleted':'Item deleted',pageId,entry)
  }
  function insert(list,dx=0,dy=0) {
    if (boxes.size+list.length>500) return toast('A board holds up to 500 items.',true)
    select([])
    const ids=new Map(list.map(i=>[i.id,uid()])), tie=a=>a&&ids.has(a.id)?{...a,id:ids.get(a.id)}:undefined
    let z=top()
    const added=[...list].sort((a,b)=>(a.z||0)-(b.z||0)).map(i=>mount({...i,id:ids.get(i.id),x:i.x+dx,y:i.y+dy,z:++z,from:tie(i.from),to:tie(i.to)}))
    added.forEach(place)
    select(added)
    return added
  }
  function put(list,p=center()) {
    const b=bounds(list), at=free(b,p,cards()), added=insert(list,at.x-b.x,at.y-b.y)
    if (added) expose({...b,...at})
    return added
  }
  const duplicate=()=>{ if (insert(selection.filter(b=>!b.pending).map(b=>b.item),28,28)) done() }
  function write(box,e) {
    box.fill?.()
    select([box])
    editing=box
    session.editing=box.item.id
    box.classList.add('editing')
    const ed=box.querySelector('.editor').editor
    if (ed.isFocused) return
    const at=e&&ed.view.posAtCoords({left:e.clientX,top:e.clientY})?.pos, size=box.item.fontSize||16
    if (eye.z*size<9) {
      back=[{...eye}]
      look(box.item,back[1]=Math.min(4,16/size))
    }
    ed.view.focus()
    ed.commands.focus(at??'end',{scrollIntoView:false})
  }
  function leave() {
    const box=editing
    if (!box) return
    editing=session.editing=null
    if (back?.[1]===eye.z) { Object.assign(eye,back[0]); paint() }
    back=null
    box.classList.remove('editing')
    if (box.contains(document.activeElement)) rest()
    if (blank(box.item)) {
      remove(box)
      select(selection.filter(b=>b!==box))
      save()
    }
    log()
    body.sync()
  }
  const text=p=>{
    const props={type:'text',html:'',x:0,y:0,w:250,h:130}, [box]=(p?insert([{...props,x:p.x-24,y:p.y-20}]):put([props]))||[]
    if (!box) return
    box.item.h=48
    place(box)
    write(box)
  }
  function sprout(p,from) {
    const [box]=insert([{type:'arrow',x:p.x,y:p.y,w:0,h:0}])||[]
    if (!box) return
    if (from) box.item.from={id:from.item.id,auto:true}
    place(box)
    return box
  }
  function spring({item:o},out) {
    const box=sprout(exit(o,cards(),out),boxes.get(o.id))
    if (!box) return
    expose(upright(box.item))
    done()
  }
  function arm(on) {
    drawing=on
    body.classList.toggle('drawing',!!on)
    arrow.setAttribute('aria-pressed',!!on)
  }
  function setCrop(box,to) {
    Object.assign(box.item,cropped(box.item,to))
    place(box)
  }
  function crop(box) {
    cropping=box
    box.start={crop:undefined,...box.item}
    box.classList.add('cropping')
    menu()
    rest()
  }
  function finishCrop(cancel) {
    const box=cropping
    cropping=null
    box.classList.remove('cropping')
    if (cancel) { Object.assign(box.item,box.start); place(box) }
    done()
    menu()
  }

  function change(begin,move) {
    let start
    const restore=()=>{ start.forEach(([b,it])=>b.item={...it}); start.forEach(([b])=>place(b)) }
    return {
      begin() {
        begin?.()
        start=selection.map(b=>[b,{...b.item}])
        gather(cards().filter(i=>!selection.some(b=>b.item===i)),seen())
      },
      move(dx,dy,e) { move(dx/eye.z,dy/eye.z,e,start); layout() },
      end() { clear(); if (!cropping) { done(); menu() } },
      cancel() { clear(); restore(); menu() }
    }
  }
  const shift=(box,toggles)=>change(()=>{ if (!selection.includes(box)) select(toggles?[...selection,box]:[box]) },(dx,dy,e,start)=>{
    if (cropping) {
      const it=start[0][1], f=whole(it)
      return setCrop(box,{...it,x:clamp(it.x+dx,f.x,f.x+f.w-it.w),y:clamp(it.y+dy,f.y,f.y+f.h-it.h)})
    }
    const b=bounds(start.map(s=>s[1])), thirds=(v,size)=>[v,v+size/2,v+size]
    const [sx=0,sy=0]=snap(e,[thirds(b.x+dx,b.w),thirds(b.y+dy,b.h)]), ids=start.map(s=>s[1].id)
    for (const [box,it] of start) {
      Object.assign(box.item,{x:it.x+dx+sx,y:it.y+dy+sy})
      untie(box.item,ids)
    }
    start.forEach(([b])=>place(b))
  })
  const resize=(box,grip)=>change(null,(dx,dy,e,[[,s]])=>{
    const west=grip.includes('w'), north=grip.includes('n'), it=box.item
    const [sx,sy]=snap(e,[/[ew]/.test(grip)?[(west?s.x:s.x+s.w)+dx]:[],/[ns]/.test(grip)?[(north?s.y:s.y+s.h)+dy]:[]])
    const text=it.type==='text', next=resized(s,grip,dx,dy,{sx,sy,within:cropping&&whole(s),ratio:it.type==='image'&&!e.shiftKey,least:text?[70,48]:[40,40]})
    if (text&&!s.fixed&&Math.abs(next.h-s.h)*eye.z<8) Object.assign(next,{y:s.y,h:s.h,fixed:undefined})
    else if (text) next.fixed=true
    if (cropping) setCrop(box,next)
    else { Object.assign(it,next); place(box) }
    if (text) grow(box)
  })
  function stretch(box,end,make) {
    let target
    const mark=next=>{ target?.classList.remove('target'); target=next; target?.classList.add('target') }
    const act=change(()=>box??=make(),(dx,dy,e,[[,s]=[]])=>{
      if (!box) return
      const it=box.item, from=end==='from', fixed=from?{x:s.x+s.w,y:s.y+s.h}:s, other=it[from?'to':'from']?.id
      const p={x:(from?s.x:s.x+s.w)+dx,y:(from?s.y:s.y+s.h)+dy}, area={x:p.x-6/eye.z,y:p.y-6/eye.z,w:12/eye.z,h:12/eye.z}
      mark(e.altKey?null:all().filter(b=>b.item.type!=='arrow'&&b.item.id!==other&&!b.pending&&touches(b.item,area)).sort((a,b)=>(b.item.z||1)-(a.item.z||1))[0])
      delete it[end]
      if (target) {
        const {gap,x,y}=edge(target.item,p)
        it[end]={id:target.item.id,x,y,auto:e.pointerType!=='mouse'||gap*eye.z>10||undefined}
        clear()
      } else {
        const [sx=0,sy=0]=snap(e,[[p.x],[p.y]],[[fixed.x],[fixed.y]])
        p.x+=sx
        p.y+=sy
      }
      Object.assign(it,from?{x:p.x,y:p.y,w:fixed.x-p.x,h:fixed.y-p.y}:{x:s.x,y:s.y,w:p.x-s.x,h:p.y-s.y})
      place(box)
    })
    const discard=()=>{ select([]); remove(box); clear() }
    return {...act,end() {
      const short=make&&box&&!target&&Math.hypot(box.item.w,box.item.h)*eye.z<16
      mark()
      short?discard():act.end()
    },cancel() { mark(); make&&box?discard():act.cancel() }}
  }
  function lasso(e) {
    const [x,y]=local(e), base=selection, a=point(x,y)
    return {
      move(dx,dy) {
        marquee.hidden=false
        place2d(marquee,Math.min(x,x+dx),Math.min(y,y+dy),Math.abs(dx),Math.abs(dy))
        const area=upright({...a,w:dx/eye.z,h:dy/eye.z})
        select(all().filter(b=>base.includes(b)||touches(upright(b.item),area)))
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
      if (target.closest('figcaption')) annotate(box)
      else if (twice) crop(box)
    }
  }
  const span=()=>{
    const [a,b=a]=[...fingers.values()].map(local)
    return {x:(a[0]+b[0])/2,y:(a[1]+b[1])/2,d:Math.hypot(a[0]-b[0],a[1]-b[1])||1}
  }
  body.onpointerdown=e=>{
    const {target}=e
    if (target.closest('.context,.boardBar')||e.button>1) return
    stop()
    clearTimeout(hold)
    const mouse=e.pointerType==='mouse', pans=space||e.button===1, box=target.closest('.box'), {grip}=target.dataset
    const text=typing(target)&&(box===editing||target.closest('figcaption'))
    if (mouse&&!pans&&!drawing&&text) return
    if (e.isPrimary) fingers.clear()
    fingers.set(e.pointerId,e)
    if (fingers.size>1) {
      if (act?.moved) (act.cancel||act.end)?.(e)
      act={moved:true}
      for (const id of fingers.keys()) body.setPointerCapture(id)
      return
    }
    const scroller=text&&box?.querySelector('.editor'), from=drawing?box?.item.type==='arrow'?null:box:selection[0]
    if (pans) act={}
    else if (drawing||grip==='link') act={...stretch(null,'to',()=>sprout(point(...local(e)),from)),tap() { arm(); if (from) spring(from,grip&&target.className.at(-1)) }}
    else if (grip) act={...grip.length>2||grip==='to'?stretch(selection[0],grip):resize(selection[0],grip),now:true}
    else if (cropping?box===cropping:box&&!text&&(mouse||selection.includes(box))) act=shift(box,e.shiftKey)
    else if (scroller?.scrollHeight>scroller?.clientHeight+1) {
      const from=scroller.scrollTop
      act={move:(dx,dy)=>scroller.scrollTop=from-dy}
    } else act=mouse&&e.shiftKey&&!box?lasso(e):{}
    Object.assign(act,{x:e.clientX,y:e.clientY})
    if (pans||grip||drawing) return
    act.tap=up=>tap(up,box,target)
    if (!mouse&&box&&!cropping&&!text&&!selection.includes(box)) hold=setTimeout(()=>{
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
    const a=span()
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
    if (act.move) return act.move(e.clientX-act.x,e.clientY-act.y,e)
    const b=span(), by=[b.x-a.x,b.y-a.y], dt=Math.max(1,e.timeStamp-(act.at??e.timeStamp-16))
    act.speed=fingers.size>1?[0,0]:by.map((d,i)=>(act.speed?.[i]||0)*.3+d/dt*.7)
    act.at=e.timeStamp
    pan(...by)
    if (b.d!==a.d) zoom(eye.z*b.d/a.d,b.x,b.y)
  }
  function lift(e) {
    if (!fingers.delete(e.pointerId)) return
    clearTimeout(hold)
    if (fingers.size) return act={moved:true}
    const {moved,end,tap,at,speed}=act
    act=null
    body.classList.remove('dragging')
    if (!moved) { if (e.type==='pointerup') tap?.(e) }
    else if (end) end(e)
    else if (speed&&e.pointerType!=='mouse'&&e.type==='pointerup'&&e.timeStamp-at<60&&Math.hypot(...speed)>.2) coast(speed)
    if (moved&&drawing) arm()
  }
  body.onpointerup=body.onpointercancel=lift
  body.onpointerleave=()=>pointer=null
  body.onmousedown=e=>{ if (e.button===1||space||e.target.closest('.context,.boardBar')||editing&&!typing(e.target)) e.preventDefault() }
  body.oncontextmenu=e=>{ if (e.pointerType==='touch'&&!typing(e.target)) e.preventDefault() }
  body.onwheel=e=>{
    const unit=e.deltaMode?32:1, box=e.target.closest('.box'), scroller=e.target.closest('.editor')
    if (!e.ctrlKey&&!e.metaKey&&scroller&&selection.includes(box)&&scroller.scrollHeight>scroller.clientHeight+1) return
    e.preventDefault()
    if (e.ctrlKey||e.metaKey) return zoom(eye.z*Math.exp(-clamp(e.deltaY*unit,-24,24)*.01),...local(e))
    const sideways=e.shiftKey&&!e.deltaX
    pan(-(sideways?e.deltaY:e.deltaX)*unit,sideways?0:-e.deltaY*unit)
  }

  const {images,bring,copy}=clipboard({
    body,pageId,boxes,put,save,log,done,menu,erase,cards,center,
    room:()=>view.w*.8/eye.z,
    chosen:()=>selection.filter(b=>!b.pending),
    move(box,to) { Object.assign(box.item,to); place(box); expose(box.item) },
    drop(box) { select(selection.filter(b=>b!==box)); remove(box) }
  })
  function key(e) {
    const ctrl=e.ctrlKey||e.metaKey, name=e.key.toLowerCase(), arrow=['arrowleft','arrowup','arrowright','arrowdown'].indexOf(name)
    if (e.target.closest('button')&&[' ','enter'].includes(name)) return
    let run
    if (name===' ') run=()=>body.classList.toggle('space',space=true)
    else if (name==='escape') run=()=>drawing?arm():cropping?finishCrop(true):select([])
    else if (cropping) run=name==='enter'&&(()=>finishCrop())
    else if (ctrl) run={a:()=>select(all()),d:duplicate}[name]
    else if (['delete','backspace'].includes(name)) run=erase
    else if (name==='enter'&&selection.length===1&&selection[0].item.type==='text') run=()=>write(selection[0])
    else if (arrow>=0&&selection.length) run=()=>{
      const step=(arrow<2?-1:1)*(e.shiftKey?10:1), ids=selection.map(b=>b.item.id)
      for (const {item} of selection) {
        item[arrow%2?'y':'x']+=step
        untie(item,ids)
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
  for (const type of ['copy','cut']) listen(type,copy)
  listen('paste',e=>bring(e,pointer?point(...pointer):undefined))
  listen('keyup',e=>{ if (e.key===' ') body.classList.toggle('space',space=false) })
  body.onblur=()=>body.classList.toggle('space',space=false)
  body.ondragover=e=>{ if (['Files','text/html'].some(t=>e.dataTransfer.types.includes(t))) e.preventDefault() }
  body.ondrop=e=>{ if (!e.defaultPrevented) bring(e,point(...local(e))) }

  const tool=(icon,title,run)=>button(bar,icon,title,()=>{ rest(); run() })
  tool(Type,'Text box',()=>text())
  tool(ImagePlus,'Add image',()=>pickFiles('image/*',images,true))
  const arrow=tool(MoveUpRight,'Arrow',()=>selection.length===1&&selection[0].item.type!=='arrow'?spring(selection[0]):arm(!drawing))
  const undoing=tool(Undo2,'Undo',()=>travel()), redoing=tool(Redo2,'Redo',()=>travel(true))
  tool(Minus,'Zoom out',()=>zoom(eye.z/1.2))
  const percent=tool('','Reset zoom',()=>zoom(1))
  tool(Plus,'Zoom in',()=>zoom(eye.z*1.2))
  tool(Fullscreen,'Fit all',()=>fit(everything()))
  body.tabIndex=0
  marquee.hidden=true
  const waiting=Store.getItems(pageId).map(i=>mount({...i},true)).filter(b=>b.fill)
  all().forEach(b=>b.item.type==='arrow'&&place(b))
  present=structuredClone(kept())
  function fill(ms=8) {
    for (const end=performance.now()+ms;waiting.length&&performance.now()<end;) waiting.shift().fill?.()
    if (waiting.length) requestAnimationFrame(()=>fill())
  }
  function measure() {
    const {h}=view, items=all().map(b=>upright(b.item))
    Object.assign(view,{w:body.clientWidth,h:body.clientHeight,cw:context.offsetWidth,ch:context.offsetHeight,bar:bar.offsetHeight})
    if (view.w&&!session.fitted) {
      const a=seen(), out=i=>i.x<a.x||i.y<a.y||i.x+i.w>a.x+a.w||i.y+i.h>a.y+a.h
      session.fitted=true
      if (session.saved?!items.some(i=>touches(i,a)):items.some(out)) fit(everything(),1)
    }
    if (editing&&h!==view.h) follow()
    layout()
  }
  body.marks()
  measure()
  const sized=new ResizeObserver(measure)
  for (const node of [body,context,bar]) sized.observe(node)
  paint()
  waiting.sort((a,b)=>touches(b.item,seen())-touches(a.item,seen()))
  fill(40)
  if (boxes.has(session.editing)&&performance.now()-session.left<200) {
    const {caret}=session, box=boxes.get(session.editing)
    write(box)
    box.querySelector('.editor').editor.commands.setTextSelection(caret)
  }
}
