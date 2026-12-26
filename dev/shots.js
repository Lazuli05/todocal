const {chromium}=require('@playwright/test'), fs=require('fs'), path=require('path')
const out=path.resolve(process.argv[2]||'test-results/shots'), port=process.env.PORT||4173
fs.mkdirSync(out,{recursive:true})
const seed=()=>{
  const day=n=>keyFor(addDays(today(),n)), chip=(kind,n,m=n)=>`<span data-kind="${kind}" data-date="${day(n)}" data-until="${day(m)}"></span>`
  const task=(text,done)=>`<li data-type="taskItem" data-checked="${!!done}"><div><p>${text}</p></div></li>`
  const cell=(tag,texts)=>'<tr>'+texts.map(t=>`<${tag}><p>${t}</p></${tag}>`).join('')+'</tr>'
  Store.setPages([
    {id:'planner',name:'Notes',modes:['Doc','Calendar']},{id:'school',name:'School',modes:['Doc']},{id:'focus',name:'Focus',modes:['Projects','Tracker']},
    {id:'vision-default',name:'Vision Board',modes:['Whiteboard']},{id:'trip',name:'Summer trip planning and packing list',modes:['Doc','Whiteboard']},{id:'all',name:'Everything',modes:['Doc','Calendar','Tracker']}
  ])
  Store.setDoc('planner',`<h1>This week</h1><ul data-type="taskList">${task('Finish the lab report '+chip('@',1))}${task('Book the dentist '+chip('@',0),true)}${task('Pay rent '+chip('@!',5))}${task('Call Sam about the trip')}</ul><p></p><h2>Ideas</h2><ul><li><p>Try the new climbing gym</p></li><li><p>Read <strong>two chapters</strong> before bed</p></li></ul><table><tbody>${cell('th',['Course','Room','Time'])}${cell('td',['Physics','CCIS 1-430','09:00'])}${cell('td',['History','Tory 95','13:30'])}</tbody></table><p></p><blockquote><p>Slow is smooth, smooth is fast.</p></blockquote>`)
  Store.setDoc('school',`<h1>School</h1><p>Exam ${chip('@!',9)}</p><h2>Reading</h2><ul data-type="taskList">${task('Chapter 4 '+chip('@',2))}${task('Problem set 3 '+chip('@',3))}</ul>`)
  Store.setDay(day(0),`<ul data-type="taskList">${task('Morning run',true)}${task('Groceries')}</ul>`)
  Store.setDay(day(2),'<p>Dinner at 7</p>')
  const text=(id,x,y,w,h,html,more)=>({id,type:'text',x,y,w,h,z:1,html,...more})
  Store.setItems('vision-default',[text('a',60,70,260,130,'<h2>Goals</h2><p>Ride 1000 km</p><p>Climb V5</p>'),text('b',420,110,250,120,'<p>Trip ideas: Jasper, Tofino, Banff</p>'),text('c',250,300,260,110,'<ul data-type="taskList">'+task('Save for a bike')+task('Fix the old one',true)+'</ul>'),{id:'d',type:'arrow',x:325,y:135,w:90,h:30,z:2}])
  const P=(id,o)=>({id,view:'Projects',...o})
  Store.setItems('focus',[P('s1',{type:'slot',name:'Physical'}),P('s2',{type:'slot',name:'Creative 2'}),P('s3',{type:'slot',name:'Learning'}),
    P('p1',{type:'card',title:'Biking',slot:'s1',focus:day(-12),html:'<ul data-type="taskList">'+task('Tune the brakes',true)+task('50 km ride')+'</ul>'}),P('p2',{type:'card',title:'Climbing'}),P('p3',{type:'card',title:'Watercolour',slot:'s2',focus:day(-3)}),P('p4',{type:'card',title:'Spanish',slot:'s3',focus:day(-30)}),P('p5',{type:'card',title:'Guitar'}),P('p6',{type:'card',title:'Synth patches'})],'Projects')
  return Store.flushAll()
}
const sizes={desk:{viewport:{width:1440,height:900}},small:{viewport:{width:1024,height:768}},phone:{viewport:{width:390,height:844},isMobile:true,hasTouch:true}}
;(async()=>{
  const browser=await chromium.launch({channel:'msedge'})
  await Promise.all(Object.entries(sizes).flatMap(([size,options])=>['dark','light'].map(async theme=>{
    const context=await browser.newContext(options), p=await context.newPage(), shot=name=>p.waitForTimeout(350).then(()=>p.screenshot({path:`${out}/${size}-${theme}-${name}.png`}))
    p.on('pageerror',e=>console.log(size,theme,e.message))
    await p.goto('http://localhost:'+port)
    await p.waitForSelector('.ProseMirror')
    await p.evaluate(seed)
    await p.evaluate(theme=>{ Store.setPref('theme',theme); return Store.flushAll() },theme)
    await p.reload()
    await p.waitForSelector('nav .page',{state:'attached'})
    const open=async title=>{
      while (size==='phone'&&!await p.locator('nav').isVisible()) { await p.locator('.title').click(); await p.waitForTimeout(250) }
      await p.locator(`aside [title="${title}"]`).first().click()
    }
    for (const name of ['Notes','Focus','Vision Board','Everything','Settings']) { await open(name); await shot(name.toLowerCase().replace(' ','-')) }
    if (size==='phone') { await open('Notes'); await p.locator('.dock [title=Calendar]').click(); await shot('calendar'); await p.locator('.title').click(); await shot('pages') }
    await context.close()
  })))
  await browser.close()
})()
