import { Type, ImagePlus, MoveUpRight, Minus, Plus, Trash2, Crop, Captions, Copy, GripHorizontal, Scaling } from 'lucide'
import { el, button, field, drag, dialog, json } from './app'
import { edit, dispose, pickImage, picture, toolbar } from './editor'

export function board(body,tools,pageId) {
  const items=Store.getBoard(pageId).map(i=>({...i}))
  const world=el(body,'div','world')
  const camera=json(Local.get(pageId+':camera'),{x:0,y:0,z:1})
  let selected, top=Math.max(0,...items.map(i=>i.z||0))
  const save=()=>Store.setBoard(pageId,items)
  const remember=()=>Local.set(pageId+':camera',JSON.stringify(camera))
  const point=(x,y)=>({x:(x-camera.x)/camera.z,y:(y-camera.y)/camera.z})
  const center=()=>point(body.clientWidth/2,body.clientHeight/2)
  function paint() {
    const {x,y,z}=camera
    world.style.transform='translate('+x+'px,'+y+'px) scale('+z+')'
    body.style.backgroundPosition=x+'px '+y+'px'
    body.style.backgroundSize=24*z+'px '+24*z+'px'
    percent.textContent=Math.round(z*100)+'%'
  }
  function zoom(scale,x=body.clientWidth/2,y=body.clientHeight/2) {
    const p=point(x,y)
    camera.z=clamp(scale,.2,4)
    camera.x=x-p.x*camera.z
    camera.y=y-p.y*camera.z
    paint()
    remember()
  }
  function select(box) {
    if (selected===box) return
    selected?.classList.remove('selected')
    selected=box
    context.replaceChildren()
    context.hidden=!box
    if (!box) return
    box.classList.add('selected')
    const it=box.item
    if (it.z!==top) { box.style.zIndex=it.z=++top; save() }
    if (it.type==='image') {
      button(context,Crop,'Crop image',()=>crop(it,box))
      button(context,Captions,'Edit caption',()=>{
        const d=dialog('Caption')
        const f=el(d,'form')
        const input=field(f,'text',it.caption||'',()=>{})
        input.placeholder='Optional caption'
        input.select()
        el(f,'button','primary','Save')
        f.onsubmit=e=>{
          e.preventDefault()
          box.querySelector('figcaption').textContent=it.caption=input.value
          save()
          d.close()
        }
      })
    }
    if (it.type==='text') {
      const format=el(context,'div','tools')
      toolbar(format)
      format.editor=box.querySelector('.editor').editor
      for(const n of [-2,2]) button(context,n<0?'A−':'A+',n<0?'Smaller':'Larger',()=>{
        box.style.fontSize=(it.fontSize=clamp((it.fontSize||16)+n,8,96))+'px'
        save()
      })
    }
    button(context,Copy,'Duplicate',()=>add({...it,x:it.x+28,y:it.y+28}))
    button(context,Trash2,'Delete item',async()=>{
      if (!await askConfirm('Delete this whiteboard item?')) return
      items.splice(items.indexOf(it),1)
      select(null)
      dispose(box)
      box.remove()
      save()
    },'danger')
  }
  function position(box) {
    const {x,y,w,h,z,type,crop=[0,0,0,0]}=box.item
    Object.assign(box.style,{left:x+'px',top:y+'px',width:w+'px',height:h+'px',zIndex:z||1})
    if (type==='arrow') {
      const line=box.querySelector('.shaft')
      line.style.width=Math.hypot(w,h)+'px'
      line.style.transform='rotate('+Math.atan2(h,w)+'rad)'
      box.style.width=box.style.height='0'
      Object.assign(box.querySelector('.grip').style,{left:w-6+'px',top:h-6+'px'})
    }
    if (type==='image') {
      const [l,t,r,b]=crop, width=100-l-r,height=100-t-b
      Object.assign(box.querySelector('img').style,{width:10000/width+'%',height:10000/height+'%',left:-l*100/width+'%',top:-t*100/height+'%'})
    }
  }
  function crop(it,box) {
    const d=dialog('Crop image')
    const preview=el(d,'div','preview')
    const img=el(preview,'img')
    img.src=box.querySelector('img').src
    const values=[...it.crop||[0,0,0,0]]
    const update=()=>{
      const [l,t,r,b]=values
      img.style.clipPath='inset('+[t,r,b,l].join('% ')+'%)'
    }
    update()
    const inputs=['Left','Top','Right','Bottom'].map((name,i)=>{
      const row=el(d,'label','scale',name)
      const slider=field(row,'range',values[i],v=>{
        slider.value=values[i]=Math.min(+v,95-values[(i+2)%4])
        update()
      })
      return slider
    })
    const actions=el(d,'div','actions')
    button(actions,'Reset','Reset',()=>{ values.fill(0); inputs.forEach(s=>s.value=0); update() })
    button(actions,'Apply','Apply',()=>{
      it.crop=values
      it.h=it.w*img.naturalHeight*(100-values[1]-values[3])/(img.naturalWidth*(100-values[0]-values[2]))||it.h
      position(box)
      save()
      d.close()
    },'primary')
  }
  function mount(it) {
    const box=el(world,'div','box '+it.type)
    box.id='box-'+it.id
    box.item=it
    box.reveal=()=>{
      camera.x=body.clientWidth/2-(it.x+it.w/2)*camera.z
      camera.y=body.clientHeight/2-(it.y+it.h/2)*camera.z
      paint()
      select(box)
    }
    if (it.type==='text') {
      box.style.fontSize=(it.fontSize||16)+'px'
      edit(box,it.html??textToHtml(it.text),html=>{ it.html=html; save() })
      box.onfocusin=()=>select(box)
    } else if (it.type==='image') {
      const img=el(el(box,'div','photo'),'img')
      img.draggable=false
      imageUrl(it.src).then(url=>{ if(url) img.src=url })
      el(box,'figcaption','',it.caption)
    } else el(box,'div','shaft')
    const handle=el(box,'div','handle')
    handle.title='Drag to move'
    handle.append(button(null,GripHorizontal,'Move item',()=>{}))
    const grip=el(box,'i','grip')
    grip.title='Resize'
    box.onpointerdown=e=>{
      select(box)
      if (e.target.closest('.editor')) return
      const {x,y,w,h}=it
      drag(e,(dx,dy)=>{
        dx/=camera.z
        dy/=camera.z
        if (e.target===grip) {
          it.w=it.type==='arrow'?w+dx:Math.max(70,w+dx)
          it.h=it.type==='arrow'?h+dy:it.type==='image'&&!e.shiftKey?h*it.w/w:Math.max(48,h+dy)
        } else { it.x=x+dx; it.y=y+dy }
        position(box)
      },save)
    }
    position(box)
    return box
  }
  function add(props,p=center()) {
    const it={x:p.x-props.w/2,y:p.y-props.h/2,...props,id:uid(),z:++top}
    items.push(it)
    const box=mount(it)
    select(box)
    save()
    box.querySelector('.editor')?.editor.commands.focus()
  }
  async function image(file,p) {
    const src=await picture(file)
    if (!src||!body.isConnected) return
    const img=new Image()
    img.src=await imageUrl(src)
    await img.decode()
    const w=Math.min(360,img.width)
    add({type:'image',src,w,h:img.height*w/img.width},p)
  }
  const text=p=>add({type:'text',html:'',w:250,h:130},p)
  button(tools,Type,'Text box',()=>text())
  button(tools,ImagePlus,'Add image',()=>pickImage(image))
  button(tools,MoveUpRight,'Arrow',()=>add({type:'arrow',w:155,h:-80}))
  const controls=el(body,'div','zoom')
  button(controls,Minus,'Zoom out',()=>zoom(camera.z/1.2))
  const percent=button(controls,'','Reset zoom',()=>zoom(1))
  button(controls,Plus,'Zoom in',()=>zoom(camera.z*1.2))
  button(controls,Scaling,'Fit all',()=>{
    if (!items.length) return
    const bounds=(k,s)=>items.flatMap(i=>[i[k],i[k]+i[s]])
    const x=bounds('x','w'),y=bounds('y','h')
    const w=Math.max(...x)-Math.min(...x),h=Math.max(...y)-Math.min(...y)
    camera.z=clamp(Math.min((body.clientWidth-90)/w,(body.clientHeight-90)/h),.2,2)
    camera.x=(body.clientWidth-w*camera.z)/2-Math.min(...x)*camera.z
    camera.y=(body.clientHeight-h*camera.z)/2-Math.min(...y)*camera.z
    paint()
    remember()
  })
  const context=el(body,'div','context')
  context.hidden=true
  body.tabIndex=0
  body.onwheel=e=>{
    if (e.ctrlKey||e.metaKey) {
      e.preventDefault()
      const r=body.getBoundingClientRect()
      zoom(camera.z*Math.exp(-e.deltaY*.002),e.clientX-r.left,e.clientY-r.top)
    } else if (e.target===body) {
      camera.x-=e.deltaX
      camera.y-=e.deltaY
      paint()
      remember()
    }
  }
  body.onpointerdown=e=>{
    if (e.target!==body) return
    select(null)
    body.focus()
    const {x,y}=camera
    drag(e,(dx,dy)=>{ camera.x=x+dx; camera.y=y+dy; paint() },remember)
  }
  body.ondblclick=e=>{ if (e.target===body) text(point(e.offsetX,e.offsetY)) }
  body.ondragover=e=>{ if(e.dataTransfer.files.length||e.dataTransfer.types.includes('Files')) e.preventDefault() }
  body.ondrop=e=>{
    if (e.defaultPrevented||!e.dataTransfer.files.length) return
    e.preventDefault()
    const r=body.getBoundingClientRect()
    image(e.dataTransfer.files[0],point(e.clientX-r.left,e.clientY-r.top))
  }
  body.onpaste=e=>{ if (!e.defaultPrevented&&e.clipboardData.files.length) image(e.clipboardData.files[0]) }
  items.forEach(mount)
  paint()
}
