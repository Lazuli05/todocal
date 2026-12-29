const { test, expect } = require('./setup')
const { serve } = require('../dev/server')
const para=(...lines)=>lines.map(l=>'<p>'+l+'</p>').join('')
const li=(text,done=false)=>'<li data-type="taskItem" data-checked="'+done+'"><p>'+text+'</p></li>'
const list=(...items)=>'<ul data-type="taskList">'+items.join('')+'</ul>'
const cases=[
  ['both type in one empty page','',para('mine'),para('theirs'),para('mine','theirs')],
  ['different paragraphs',para('a','b','c'),para('a one','b','c'),para('a','b','c two'),para('a one','b','c two')],
  ['new paragraphs in one place',para('a','b'),para('a','x','b'),para('a','y','b'),para('a','x','y','b')],
  ['the same word grows on both sides',para('abc'),para('abcdef'),para('abcxyz'),para('abcdefxyz')],
  ['letters inside one word',para('abcd'),para('aXbcdY'),para('ab1c2d'),para('aXb1c2dY')],
  ['a word cut short and extended',para('hello'),para('hell'),para('hello5'),para('hell5')],
  ['words added to the same line',para('milk'),para('milk eggs'),para('milk bread'),para('milk eggs bread')],
  ['the same word replaced',para('meet Monday'),para('meet Tuesday'),para('meet Friday'),para('meet Tuesday Friday')],
  ['a new line above a line being written',para('a','b'),para('a','x','b'),para('a','zb'),para('a','x','zb')],
  ['a line split while its end is written',para('one two'),para('one ','two'),para('one two three'),para('one ','two three')],
  ['a paragraph deleted while it is written',para('a','b c','d'),para('a','d'),para('a','b c more','d'),para('a','b c more','d')],
  ['a paragraph deleted beside a change',para('a','b','c'),para('a','c'),para('a','b','c!'),para('a','c!')],
  ['two ticks and a new task',list(li('a'),li('b')),list(li('a',true),li('x'),li('b')),list(li('a'),li('b',true)),list(li('a',true),li('x'),li('b',true))],
  ['tasks added in one place',list(li('a')),list(li('a'),li('x')),list(li('a'),li('y')),list(li('a'),li('x'),li('y'))],
  ['a task deleted while it is written',list(li('a'),li('b'),li('c')),list(li('a'),li('c')),list(li('a'),li('b now'),li('c')),list(li('a'),li('b now'),li('c'))],
  ['bold and text in one paragraph',para('one two'),para('one <strong>two</strong>'),para('one two three'),para('one <strong>two</strong> three')],
  ['bold and italic on one word',para('one'),para('<strong>one</strong>'),para('<em>one</em>'),para('<strong><em>one</em></strong>')],
  ['a heading and its text',para('Plan'),'<h2>Plan</h2>',para('Plan B'),'<h2>Plan B</h2>'],
  ['two styles of one block','<h2>P</h2>','<h2 data-closed="1">P</h2>','<h2 style="text-align: center">P</h2>','<h2 style="text-align: center" data-closed="1">P</h2>'],
  ['an image resized and captioned','<figure source="fbimg:a" size="65"></figure>','<figure source="fbimg:a" size="40"></figure>','<figure source="fbimg:a" size="65" caption="x > y"></figure>','<figure source="fbimg:a" size="40" caption="x > y"></figure>'],
  ['the same edit twice',para('a'),para('a','b'),para('a','b'),para('a','b')],
  ['entities and emoji',para('a &amp; b 👍🏽'),para('a &amp; b 👍🏽 c'),para('z a &amp; b 👍🏽'),para('z a &amp; b 👍🏽 c')]
]
test('changes of two people to one text are all kept',async({page:p})=>{
  const out=await p.evaluate(cases=>cases.map(([,was,mine,theirs])=>Store.merge(was,mine,theirs,'doc')),cases)
  expect(Object.fromEntries(cases.map(([name],i)=>[name,out[i]]))).toEqual(Object.fromEntries(cases.map(([name,,,,want])=>[name,want.replaceAll('x > y',out[19].includes('&gt;')?'x &gt; y':'x > y')])))
})
test('random edits by two people never lose a new word, also when a save is repeated',async({page:p})=>{
  const bad=await p.evaluate(()=>{
    let seed=7, made=0
    const rand=n=>(seed=(seed*1103515245+12345)%2147483648,Math.floor(seed/65536)%n)
    const write=doc=>doc.map(([kind,words])=>kind==='li'?'<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>'+words.join(' ')+'</p></li></ul>':'<'+kind+'>'+words.join(' ')+'</'+kind+'>').join('')
    const change=(doc,who)=>{
      const out=structuredClone(doc), added=[], word=()=>{ const w=who+(++made)+'q'; added.push(w); return w }
      for (let n=1+rand(4);n--;) {
        const i=rand(out.length), words=out[i][1], at=rand(words.length+1), kind=rand(6)
        if (kind<2) words.splice(at,0,word())
        else if (kind===2) out.splice(i,0,['p',[word(),word()]])
        else if (kind===3&&at) out.splice(i,1,[out[i][0],words.slice(0,at)],['p',[...words.slice(at),word()]])
        else if (kind===4&&words.length>1&&!added.includes(words[at%words.length])) words.splice(at%words.length,1)
        else out[i][0]=['p','h2','li'][rand(3)]
      }
      return [out,added.filter(w=>out.some(([,words])=>words.includes(w)))]
    }
    const fails=[]
    for (let i=0;i<4000;i++) {
      const doc=Array.from({length:1+rand(6)},()=>['p',Array.from({length:1+rand(6)},()=>'the cat sat on a mat and ran'.split(' ')[rand(8)])])
      const [a,x]=change(doc,'a'), [b,y]=change(doc,'b'), [was,mine,theirs]=[doc,a,b].map(write)
      const merged=Store.merge(was,mine,theirs,'doc'), again=Store.merge(was,mine,merged,'doc',true)
      const count=(html,w)=>html.split(w).length-1
      if ([...x,...y].some(w=>count(merged,w)!==1)||[...x,...y].some(w=>count(again,w)<1)) fails.push([was,mine,theirs,merged,again])
      if (Store.merge(was,mine,was,'doc')!==mine||Store.merge(was,was,theirs,'doc')!==theirs) fails.push(['one side',was,mine,theirs])
    }
    return [fails.length,fails[0]]
  })
  expect(bad).toEqual([0,undefined])
})
test('a table changed by two people keeps its shape and the work of both',async({page:p})=>{
  const table=(...rows)=>'<table><tbody>'+rows.map(r=>'<tr>'+r.split(',').map(c=>'<td><p>'+c+'</p></td>').join('')+'</tr>').join('')+'</tbody></table>'
  const cases=[
    ['a row and a column',['a,b','c,d'],['a,b','x,y','c,d'],['a,n,b','c,m,d'],['a,n,b','x,,y','c,m,d']],
    ['two rows in one place',['a,b'],['a,b','x,'],['a,b','y,'],['a,b','x,','y,']],
    ['a moved row and a written one',['a,1','b,2','c,3'],['c,3','a,1','b,2'],['a,1','b,2 more','c,3'],['c,3','a,1','b,2 more']],
    ['a moved column and a new row',['a,b,c','1,2,3'],['c,a,b','3,1,2'],['a,b,c','1,2,3','4,5,6'],['c,a,b','3,1,2','6,4,5']],
    ['a row deleted while it is written',['a','b','c'],['a','c'],['a','b now','c'],['a','b now','c']],
    ['a row and a column deleted',['a,b,c','d,e,f','g,h,i'],['a,b,c','g,h,i'],['a,c','d,f','g,i'],['a,c','g,i']],
    ['two cells written',[',',','],['x,',','],[',',',y'],['x,',',y']]
  ].map(([name,...tables])=>[name,...tables.map(rows=>table(...rows))])
  const out=await p.evaluate(cases=>cases.map(([,was,mine,theirs])=>{
    const t=document.createElement('template')
    t.innerHTML=Store.merge(was,mine,theirs,'doc')
    return [...t.content.querySelectorAll('tr')].map(r=>[...r.cells].map(c=>c.textContent).join(','))
  }),cases)
  const read=html=>html.match(/<tr>.*?<\/tr>/g).map(r=>r.replace(/<\/td><td>/g,',').replace(/<[^>]*>/g,''))
  expect(Object.fromEntries(cases.map(([name],i)=>[name,out[i]]))).toEqual(Object.fromEntries(cases.map(([name,,,,want])=>[name,read(want)])))
})
test('random table edits by two people lose no words and keep the table whole',async({page:p})=>{
  const out=await p.evaluate(()=>{
    const ed=document.querySelector('.doc .editor').editor
    let seed=5, made=0
    const rand=n=>(seed=(seed*1103515245+12345)%2147483648,Math.floor(seed/65536)%n)
    const T=g=>'<table><tbody>'+g.map(r=>'<tr>'+r.map(c=>'<td><p>'+c+'</p></td>').join('')+'</tr>').join('')+'</tbody></table>'
    const canon=h=>{ ed.commands.setContent(h,{emitUpdate:false}); return ed.getHTML() }
    const change=(h,who)=>{
      canon(h)
      const add=[]
      for (let n=1+rand(3);n--;) {
        const cells=[]; ed.state.doc.descendants((n,at)=>{ if (/^table(Cell|Header)$/.test(n.type.name)) cells.push(at) })
        const a=cells[rand(cells.length)], b=cells[rand(cells.length)], k=rand(11)
        ed.commands.setTextSelection(a+2)
        if (k<3) { const w=who+(++made)+'q'; add.push(w); ed.commands.insertContentAt(a+2,w+' ') }
        else if (k===3) ed.commands.addRowAfter()
        else if (k===4) ed.commands.addColumnBefore()
        else if (k===5&&ed.can().deleteRow()) ed.commands.deleteRow()
        else if (k===6&&ed.can().deleteColumn()) ed.commands.deleteColumn()
        else if (k===7) { ed.commands.setCellSelection({anchorCell:a,headCell:b}); ed.commands.mergeCells() }
        else if (k===8) ed.commands.splitCell()
        else if (k===9) { ed.commands.setCellSelection({anchorCell:a,headCell:a}); ed.commands.setCellAttribute(rand(2)?'height':'background',rand(2)?'40':'60') }
        else { ed.commands.setCellSelection({anchorCell:a,headCell:a}); ed.commands.setCellAttribute('colwidth',Array(ed.state.doc.nodeAt(a).attrs.colspan).fill(90)) }
        if (!ed.getHTML().includes('<table')) return change(h,who)
      }
      const html=ed.getHTML()
      return [html,add.filter(w=>html.includes(w))]
    }
    const fails=[]
    for (let count=0;count<120;count++) {
      const g=Array.from({length:1+rand(4)},()=>0), wd=1+rand(4)
      const w=canon(T(g.map(()=>Array.from({length:wd},()=>rand(3)?'w'+rand(40):''))))
      const [m,x]=change(w,'a'), [t,y]=change(w,'b')
      const got=Store.merge(w,m,t,'doc'), again=Store.merge(w,m,got,'doc',true)
      const cnt=(h,w)=>h.split(w).length-1
      const lost=[...x,...y].filter(w=>cnt(got,w)!==1||cnt(again,w)<1)
      const tidy=h=>h.replace(/ +<\/p>/g,'</p>')
      const back=canon(got)
      if (lost.length||tidy(back)!==tidy(got)) fails.push([lost.join(),w,m,t,got,back===got?'same':back,again])
    }
    return [fails.length,fails[0]]
  })
  expect(out).toEqual([0,undefined])
})
test('a long document edited far apart merges quickly',async({page:p})=>{
  const [time,ok]=await p.evaluate(()=>{
    const lines=Array.from({length:9000},(_,i)=>'<p>Line '+i+' with some words in it that repeat</p>'), edit=(list,by)=>list.map((l,i)=>i%450===by?l.replace('</p>',' by'+by+'</p>'):l).join('')
    const start=performance.now(), out=Store.merge(lines.join(''),edit(lines,3),edit(lines,200),'doc')
    return [performance.now()-start,out.split(' by3<').length===21&&out.split(' by200<').length===21]
  })
  expect(ok).toBe(true)
  expect(time).toBeLessThan(3000)
})
const second=async p=>{
  await p.context().route('**/*',route=>{
    const page=serve(new URL(route.request().url()).pathname)
    return page?route.fulfill(page):route.abort()
  })
  const [q]=await Promise.all([p.waitForEvent('popup'),p.evaluate(()=>{ window.open('/') })])
  q.on('pageerror',e=>{ throw e })
  await expect(q.locator('nav .page').first()).toBeVisible()
  return q
}
const text=p=>p.locator('.doc .ProseMirror')
const stored=(p,id='planner')=>p.evaluate(id=>JSON.parse(localStorage.getItem('fb:pages:'+id)),id)
const both=async(p,q)=>{
  for (let i=0;i<3;i++) await Promise.all([p,q].map(p=>p.evaluate(()=>Store.flushAll())))
  await expect.poll(async()=>(await p.evaluate(()=>Store.getDoc('planner')))===(await q.evaluate(()=>Store.getDoc('planner')))).toBe(true)
}
test('two people typing in one document see and keep the words of both',async({page:p})=>{
  await p.evaluate(()=>{ Store.setDoc('planner','<p>First:</p><p>Second:</p>'); return Store.flushAll() })
  await p.reload()
  const q=await second(p)
  await text(p).locator('p').first().click()
  await p.keyboard.press('End')
  await text(q).locator('p').last().click()
  await q.keyboard.press('End')
  const a='alpha beta gamma delta', b='one two three four five'
  await Promise.all([p.keyboard.type(' '+a,{delay:90}),q.keyboard.type(' '+b,{delay:110}),(async()=>{ for (let i=0;i<12;i++) { await p.evaluate(()=>{ Store.flushAll() }); await q.evaluate(()=>{ Store.flushAll() }); await p.waitForTimeout(120) } })()])
  await both(p,q)
  for (const page of [p,q]) await expect(text(page).locator('p')).toHaveText(['First: '+a,'Second: '+b])
  expect((await stored(p)).doc).toBe('<p>First: '+a+'</p><p>Second: '+b+'</p>')
  await q.keyboard.press('Control+z')
  await expect(text(q)).toContainText(a)
})
test('two people typing at the end of the same line keep every letter',async({page:p})=>{
  await p.evaluate(()=>{ Store.setDoc('planner','<p>Go</p>'); return Store.flushAll() })
  await p.reload()
  const q=await second(p)
  for (const page of [p,q]) { await text(page).locator('p').click(); await page.keyboard.press('End') }
  await Promise.all([p.keyboard.type(' ABCDEFGHIJ',{delay:100}),q.keyboard.type(' 0123456789',{delay:100}),(async()=>{ for (let i=0;i<10;i++) { await p.evaluate(()=>{ Store.flushAll() }); await p.waitForTimeout(60); await q.evaluate(()=>{ Store.flushAll() }); await p.waitForTimeout(60) } })()])
  await both(p,q)
  const doc=(await stored(p)).doc.replace(/<\/?p>/g,'')
  expect(doc).toContain('ABCDEFGHIJ')
  expect(doc).toContain('0123456789')
  expect(doc.replace(/\s/g,'')).toHaveLength(22)
})
test('two saves at the same moment are both stored',async({page:p})=>{
  await p.evaluate(()=>{ Store.setDoc('planner','<p>a</p><p>b</p>'); return Store.flushAll() })
  const q=await second(p)
  for (const page of [p,q]) await page.evaluate(()=>{ window.slow=new Promise(r=>setTimeout(r,400)) })
  await Promise.all([p.evaluate(()=>{ Store.setDoc('planner','<p>a mine</p><p>b</p>'); return Store.flushAll() }),q.evaluate(()=>{ Store.setDoc('planner','<p>a</p><p>b theirs</p>'); return Store.flushAll() })])
  expect((await stored(p)).doc).toBe('<p>a mine</p><p>b theirs</p>')
  await both(p,q)
})
test('typing during a save and a remote change during it are kept, an older copy is ignored',async({page:p})=>{
  await p.evaluate(()=>{ Store.setDoc('planner','<p>a</p><p>b</p>'); return Store.flushAll() })
  const old=await stored(p)
  await p.evaluate(async old=>{
    const tell=data=>window.watchers.pages({metadata:{},docChanges:()=>[{type:'modified',doc:{id:'planner',data:()=>data}}]})
    window.slow=new Promise(r=>window.go=r)
    Store.setDoc('planner','<p>a one</p><p>b</p>')
    const saving=Store.flushAll()
    Store.setDoc('planner','<p>a one two</p><p>b</p>')
    const theirs={...old,doc:'<p>a</p><p>b far</p>',t:old.t+1}
    localStorage.setItem('fb:pages:planner',JSON.stringify(theirs))
    tell(theirs)
    window.go()
    await saving
    tell(old)
    await Store.flushAll()
  },old)
  expect((await stored(p)).doc).toBe('<p>a one two</p><p>b far</p>')
  expect(await p.evaluate(()=>[Store.getDoc('planner'),Store.isIdle()])).toEqual(['<p>a one two</p><p>b far</p>',true])
})
test('edits made offline survive closing the tab and merge with newer ones',async({page:p})=>{
  await p.evaluate(()=>{ Store.setDoc('planner','<p>a</p><p>b</p>'); return Store.flushAll() })
  await p.reload()
  await p.evaluate(()=>{ Object.defineProperty(navigator,'onLine',{get:()=>false,configurable:true}) })
  await text(p).locator('p').first().click()
  await p.keyboard.press('End')
  await p.keyboard.type(' offline')
  await p.evaluate(()=>dispatchEvent(new Event('pagehide')))
  await expect(p.locator('#sync')).toHaveText('Offline')
  expect((await stored(p)).doc).toBe('<p>a</p><p>b</p>')
  await p.evaluate(()=>{
    const d=JSON.parse(localStorage.getItem('fb:pages:planner'))
    localStorage.setItem('fb:pages:planner',JSON.stringify({...d,doc:'<p>a</p><p>b online</p>',t:d.t+1}))
  })
  p.on('dialog',d=>d.accept())
  await p.reload()
  await expect(text(p).locator('p')).toHaveText(['a offline','b online'])
  await p.evaluate(()=>Store.flushAll())
  expect((await stored(p)).doc).toBe('<p>a offline</p><p>b online</p>')
  expect(await p.evaluate(()=>Object.keys(localStorage).filter(k=>k.includes('outbox')))).toEqual([])
})
test('a save that landed before the tab closed is not added twice',async({page:p})=>{
  await p.evaluate(()=>{ window.hang=true })
  await p.keyboard.type('Hel')
  await p.evaluate(()=>{ Store.flushAll() })
  await p.keyboard.type('lo there')
  await p.evaluate(()=>dispatchEvent(new Event('pagehide')))
  expect((await stored(p)).doc).toBe('<p>Hel</p>')
  p.on('dialog',d=>d.accept())
  await p.reload()
  await expect(text(p)).toHaveText('Hello there')
  await p.evaluate(()=>Store.flushAll())
  expect((await stored(p)).doc).toBe('<p>Hello there</p>')
})
test('a text on the whiteboard takes the words of both',async({page:p})=>{
  await p.evaluate(()=>{
    Store.setPages([{id:'planner',name:'All',modes:['Whiteboard']}])
    Store.setItems('planner',[{id:'t',type:'text',x:40,y:80,w:260,h:60,z:1,html:'<p>one</p><p>two</p>'}])
    return Store.flushAll()
  })
  await p.reload()
  const q=await second(p), box='#box-t .ProseMirror'
  for (const page of [p,q]) await page.locator('#box-t').click()
  for (const page of [p,q]) await page.keyboard.press('Enter')
  await p.locator(box+' p').first().click()
  await p.keyboard.press('End')
  await p.keyboard.type(' mine')
  await q.locator(box+' p').last().click()
  await q.keyboard.press('End')
  await q.keyboard.type(' theirs')
  await both(p,q)
  await p.keyboard.type(' more')
  await both(p,q)
  for (const page of [p,q]) await expect(page.locator(box+' p')).toHaveText(['one mine more','two theirs'])
})
