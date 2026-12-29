const { test, expect } = require('./setup')
const dragBy=async(p,target,dx,dy)=>{
  const b=await target.boundingBox(), x=b.x+b.width/2, y=b.y+b.height/2
  await p.mouse.move(x,y)
  await p.mouse.down()
  await p.mouse.move(x+dx,y+dy,{steps:5})
  await p.mouse.up()
  await p.evaluate(()=>new Promise(requestAnimationFrame))
}
test('a table is typed, resized, reordered, extended and trimmed in place',async({page:p})=>{
  const k=p.keyboard, doc=p.locator('.doc'), rows=doc.locator('tr'), head=doc.locator('th')
  await k.type('| a | b | c |')
  await k.press('Enter')
  await expect(head).toHaveText(['a','b','c'])
  for (const text of ['1','2','3']) { await k.type(text); await k.press('Tab') }
  await expect(rows).toHaveCount(3)
  const before=await head.first().boundingBox()
  await dragBy(p,doc.locator('.edge.col').first(),60,0)
  expect(Math.abs((await head.first().boundingBox()).width-before.width-60)).toBeLessThan(3)
  await k.press('Control+z')
  expect(Math.abs((await head.first().boundingBox()).width-before.width)).toBeLessThan(3)
  const height=(await rows.first().boundingBox()).height
  await dragBy(p,doc.locator('.edge.row').first(),0,40)
  expect(Math.abs((await rows.first().boundingBox()).height-height-40)).toBeLessThan(3)
  await dragBy(p,doc.locator('.track.col').first(),before.width*2,0)
  await expect(head).toHaveText(['b','c','a'])
  await dragBy(p,doc.locator('.grow.row'),0,70)
  await expect(rows).toHaveCount(5)
  await doc.locator('.track.col').nth(1).click()
  await p.locator('.tableBar [title="Blue fill"]').click()
  await expect(head.nth(1)).toHaveCSS('background-color','rgba(99, 154, 251, 0.25)')
  await k.press('Delete')
  await expect(head).toHaveText(['b','a'])
  await k.press('Control+z')
  await expect(head).toHaveText(['b','c','a'])
})
test('every cell of an active table takes the text typed after clicking it',async({page:p})=>{
  const doc=p.locator('.doc'), cells=doc.locator('th,td')
  await p.keyboard.type('| Course | Room | Time |')
  await p.keyboard.press('Enter')
  for (const text of ['Physics','CCIS','9']) { await p.keyboard.type(text); await p.keyboard.press('Tab') }
  const names=await cells.allTextContents()
  for (let i=0;i<names.length;i++) {
    const b=await cells.nth(i).boundingBox()
    await p.mouse.click(b.x+b.width/2,b.y+(i%2?7:b.height-7))
    await p.keyboard.press('End')
    await p.keyboard.type('+'+i)
  }
  await expect(cells).toHaveText(names.map((name,i)=>name+'+'+i))
})
test('cells travel to and from a spreadsheet and a deleted table comes back',async({page:p})=>{
  const k=p.keyboard, doc=p.locator('.doc'), cells=doc.locator('td')
  const clip=(type,data={})=>p.evaluate(([type,data])=>{
    const clipboardData=new DataTransfer()
    for (const kind in data) clipboardData.setData(kind,data[kind])
    document.activeElement.dispatchEvent(new ClipboardEvent(type,{clipboardData,bubbles:true,cancelable:true}))
    return clipboardData.getData('text/plain')
  },[type,data])
  await clip('paste',{'text/plain':'Bread\t2\r\n"Oat\nmilk"\t"1 ""big"""\r\n'})
  await expect(cells).toHaveText(['Bread','2','Oatmilk','1 "big"'])
  await expect(cells.nth(2).locator('p')).toHaveCount(2)
  await cells.first().click()
  await clip('paste',{'text/html':'<table><tr><td>Rye</td><td>3</td></tr></table>','text/plain':'Rye\t3'})
  await expect(cells).toHaveText(['Rye','3','Oatmilk','1 "big"'])
  await doc.locator('.track.row').first().click()
  expect(await clip('copy')).toBe('Rye\t3')
  await p.locator('.tableBar [title="Delete table"]').click()
  await expect(cells).toHaveCount(0)
  await k.type('later')
  await p.locator('#toast-btn').click()
  await expect(cells).toHaveText(['Rye','3','Oatmilk','1 "big"'])
  await expect(doc).toContainText('later')
})
test('pasted images show at once, keep their place and never duplicate',async({page:p})=>{
  const k=p.keyboard, doc=p.locator('.doc'), order=()=>doc.locator('.ProseMirror').evaluate(d=>[...d.children].map(n=>n.matches('figure')?'image':n.textContent))
  await p.evaluate(()=>{
    const upload=uploadImage
    window.uploadImage=async blob=>{ await new Promise(done=>window.release=done); return window.fail?null:upload(blob) }
    window.paste=async()=>{
      const c=document.createElement('canvas'), data=new DataTransfer()
      c.getContext('2d').fillRect(0,0,99,99)
      data.items.add(new File([await new Promise(r=>c.toBlob(r))],'a.png',{type:'image/png'}))
      data.setData('text/html','<img src="https://example.com/a.png">')
      document.querySelector('.doc .ProseMirror').dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
    }
  })
  await k.type('above')
  await p.evaluate(()=>paste())
  await expect(doc.locator('.uploading')).toHaveCount(1)
  await k.type('below')
  await p.waitForFunction(()=>window.release)
  await p.evaluate(()=>release())
  await expect(doc.locator('figure')).toHaveCount(1)
  await k.type(' on')
  expect(await order()).toEqual(['above','image','below on'])
  await p.evaluate(()=>{ window.release=null; window.fail=true; return paste() })
  await p.waitForFunction(()=>window.release)
  await p.evaluate(()=>release())
  await expect(doc.locator('.uploading')).toHaveCount(0)
  await doc.locator('figure img').click()
  await k.press('Control+x')
  await expect(doc.locator('figure')).toHaveCount(0)
  await p.locator('article.now .ProseMirror').click()
  await k.press('Control+v')
  await expect(p.locator('article.now figure img')).toBeVisible()
  await expect(p.locator('article.now figure')).toHaveCount(1)
})
test('suggestions insert dates, pages and blocks without stealing typing',async({page:p})=>{
  const k=p.keyboard, doc=p.locator('.doc'), list=p.locator('.suggest')
  await k.type('mail a@b and 1/2 @tom')
  await expect(list.getByRole('option')).toHaveText(/Tomorrow/)
  await k.press('Enter')
  await k.type('<vis')
  await k.press('Tab')
  await expect(doc.locator('.chip')).toHaveCount(2)
  await k.type('@')
  await k.press('Escape')
  await expect(list).toHaveCount(0)
  await k.type(' ==key==')
  await expect(doc.locator('mark')).toHaveText('key')
  await k.press('Enter')
  await k.type('/h2')
  await k.press('Enter')
  await k.type('Title')
  await expect(doc.locator('h2')).toContainText('Title')
  await k.press('Shift+Home')
  await p.locator('.selectionBar [title="Text color"]').click()
  await p.locator('.selectionBar [title="Red text"]').click()
  await expect(doc.locator('h2 span[style]')).toHaveCSS('color','rgb(224, 100, 95)')
})
test('a wide table fades at the edge that hides columns and follows the active cell',async({page:p})=>{
  const k=p.keyboard, wrap=p.locator('.doc .tableWrapper'), cells=p.locator('.doc th')
  await k.type('| a | b | c |')
  await k.press('Enter')
  const fade=()=>wrap.evaluate(n=>['--before','--after'].map(v=>parseFloat(getComputedStyle(n).getPropertyValue(v))))
  await expect.poll(fade).toEqual([0,0])
  await p.evaluate(()=>{
    const cell='<th colwidth="300"><p>x</p></th>'
    Store.setDoc('planner','<table><tbody><tr>'+cell.repeat(5)+'</tr></tbody></table>')
    return Store.flushAll()
  })
  await p.reload()
  await expect.poll(fade).toEqual([0,24])
  const inside=i=>cells.nth(i).evaluate(n=>{ const c=n.getBoundingClientRect(), w=n.closest('.tableWrapper').getBoundingClientRect(); return c.left>=w.left-1&&c.right<=w.right+1 })
  await cells.first().click()
  for (let i=1;i<4;i++) {
    await k.press('Tab')
    await expect.poll(()=>inside(i)).toBe(true)
  }
  await expect.poll(async()=>(await fade())[0]).toBeGreaterThan(20)
  await k.press('Shift+Tab')
  await expect.poll(()=>inside(2)).toBe(true)
  await p.setViewportSize({width:1000,height:700})
  await expect.poll(()=>inside(2)).toBe(true)
  await k.press('Tab')
  await k.press('Tab')
  await expect.poll(()=>inside(4)).toBe(true)
})
test('a failed upload leaves the paragraph whole',async({page:p})=>{
  const doc=p.locator('.doc .ProseMirror')
  await p.evaluate(()=>window.uploadImage=async()=>null)
  await p.keyboard.type('hello world')
  for (let i=0;i<5;i++) await p.keyboard.press('ArrowLeft')
  await p.evaluate(async()=>{
    const c=document.createElement('canvas'), data=new DataTransfer()
    data.items.add(new File([await new Promise(r=>c.toBlob(r))],'a.png',{type:'image/png'}))
    document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}))
  })
  await expect(doc.locator('.uploading')).toHaveCount(0)
  await expect(doc.locator('p')).toHaveText(['hello world'])
})
const paste=(p,data)=>p.evaluate(data=>{ const clipboardData=new DataTransfer(); for (const t in data) clipboardData.setData(t,data[t]); document.activeElement.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true})) },data)
const html=p=>p.locator('.doc .ProseMirror').evaluate(n=>n.editor.getHTML())
const table=(...rows)=>'<table><tbody>'+rows.map(r=>'<tr>'+r.map(c=>'<td><p>'+c+'</p></td>').join('')+'</tr>').join('')+'</tbody></table>'
const load=(p,doc)=>p.evaluate(doc=>{ Store.setDoc('planner',doc); return Store.flushAll() },doc)
const far=(p,edit)=>p.evaluate(edit=>{
  const old=JSON.parse(localStorage.getItem('fb:pages:planner')), theirs={...old,doc:edit.reduce((doc,[a,b])=>doc.replace(a,b),old.doc),t:old.t+1}
  localStorage.setItem('fb:pages:planner',JSON.stringify(theirs))
  window.watchers.pages({metadata:{},docChanges:()=>[{type:'modified',doc:{id:'planner',data:()=>theirs}}]})
},edit)
test('a paste into a table is undone alone, also after someone else edits around it',async({page:p})=>{
  await load(p,table(['a','b','c'],['d','e','f'],['g','h','i']))
  await p.reload()
  const cells=p.locator('.doc td')
  await cells.nth(4).click()
  await p.keyboard.press('End')
  await p.keyboard.type('!')
  await paste(p,{'text/plain':'X\tY'})
  await expect(cells).toHaveText(['a','b','c','d','X','Y','g','h','i'])
  await p.evaluate(()=>Store.flushAll())
  await far(p,[['>a<','>a far<'],['>i<','>i far<']])
  await expect(cells).toHaveText(['a far','b','c','d','X','Y','g','h','i far'])
  await p.keyboard.press('Control+z')
  await expect(cells).toHaveText(['a far','b','c','d','e!','f','g','h','i far'])
  await p.keyboard.press('Control+y')
  await expect(cells).toHaveText(['a far','b','c','d','X','Y','g','h','i far'])
})
test('a cell is split into columns or rows by right click and the delete button comes last',async({page:p})=>{
  await load(p,table(['a','b'],['c','d']))
  await p.reload()
  const doc=p.locator('.doc'), cells=doc.locator('td'), bar=p.locator('.tableBar')
  await cells.last().click()
  const pick=async(cell,title)=>{ await cell.click({button:'right'}); await p.locator('.menu:popover-open').getByTitle(title).click(); await expect(p.locator('.menu:popover-open')).toHaveCount(0) }
  const before=await html(p), width=(await cells.first().boundingBox()).width
  await pick(cells.first(),'Split into columns')
  await expect(cells).toHaveText(['a','','b','c','d'])
  expect(Math.abs((await cells.first().boundingBox()).width-width/2)).toBeLessThan(6)
  expect(Math.abs((await cells.nth(3).boundingBox()).width-width)).toBeLessThan(6)
  await expect(bar).toHaveCount(0)
  await cells.first().click()
  await p.keyboard.down('Shift')
  await cells.nth(1).click()
  await p.keyboard.up('Shift')
  await pick(cells.nth(1),'Split into rows')
  await expect(cells).toHaveText(['a','','b','','','c','d'])
  await expect(cells.nth(2)).toHaveAttribute('rowspan','2')
  await expect(cells.nth(5)).toHaveAttribute('colspan','2')
  await p.keyboard.press('Control+z')
  await p.keyboard.press('Control+z')
  expect(await html(p)).toBe(before)
  for (const [axis,name] of [['row','Delete row'],['col','Delete column']]) {
    await doc.locator('.track.'+axis).first().click()
    await expect(bar.locator('button').last()).toHaveAttribute('title',name)
  }
})
test('inserting at either end of a split row keeps the surrounding cell intact',async({page:p})=>{
  await load(p,'<table><tbody><tr><th>Idea</th><th colspan="2">Script</th></tr>'+
    '<tr><td rowspan="2">Map</td><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>')
  await p.reload()
  const doc=p.locator('.doc'), rows=doc.locator('tr'), idea=doc.locator('td').filter({hasText:'Map'})
  await doc.locator('td').last().click()
  const before=await html(p)
  for (const [cell,side,index] of [['C','below',3],['B','above',1]]) {
    await doc.getByText(cell,{exact:true}).click({button:'right'})
    await p.locator('.menu:popover-open').getByTitle('Insert row '+side).click()
    await expect(rows.nth(index).locator('td')).toHaveText(side==='above'?['Map','','']:['',''])
    await expect(idea).toHaveAttribute('rowspan','3')
    await p.keyboard.press('Control+z')
    expect(await html(p)).toBe(before)
  }
})
test('inserting columns inside a split keeps the header and row spans intact',async({page:p})=>{
  await load(p,'<table><tbody><tr><th>Idea</th><th colspan="2">Script</th></tr>'+
    '<tr><td rowspan="2">Map</td><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></tbody></table>')
  await p.reload()
  const doc=p.locator('.doc'), cells=doc.locator('td'), headers=doc.locator('th')
  await cells.last().click()
  const before=await html(p)
  for (const [cell,side,expected] of [
    ['C','left',['Map','','A','B','','C','D']],
    ['A','right',['Map','A','','B','C','','D']],
    ['D','right',['Map','A','B','','C','D','']]
  ]) {
    await doc.getByText(cell,{exact:true}).click({button:'right'})
    await p.locator('.menu:popover-open').getByTitle('Insert column '+side).click()
    await expect(headers).toHaveText(['Idea','Script'])
    await expect(headers.last()).toHaveAttribute('colspan','3')
    await expect(cells).toHaveText(expected)
    await expect(cells.first()).toHaveAttribute('rowspan','2')
    await p.keyboard.press('Control+z')
    expect(await html(p)).toBe(before)
  }
})
for (const axis of ['row','column']) test('deleting a split '+axis+' preserves the independent cells beyond a merge',async({page:p})=>{
  const row=axis==='row', span=row?'rowspan':'colspan'
  await load(p,'<table><tbody>'+(row?
    '<tr><td>X</td><td rowspan="2">Divider</td><td>A</td><td>B</td></tr><tr><td>Y</td><td>C</td><td>D</td></tr>':
    '<tr><td>X</td><td>Y</td></tr><tr><td colspan="2">Divider</td></tr><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr>')+
    '</tbody></table>')
  await p.reload()
  const doc=p.locator('.doc'), cells=doc.locator('td')
  await cells.last().click()
  const before=await html(p)
  for (const target of ['A','D']) {
    await doc.getByText(target,{exact:true}).click({button:'right'})
    await p.locator('.menu:popover-open').getByTitle('Delete '+axis,{exact:true}).click()
    const kept=target==='A'?(row?'CD':'BD'):(row?'AB':'AC')
    await expect(cells).toHaveText(row?['X','Divider',...kept,'Y']:['X','Y','Divider',...kept])
    await expect(doc.locator('td['+span+'="2"]')).toHaveText(['Divider',...kept])
    await p.keyboard.press('Control+z')
    expect(await html(p)).toBe(before)
  }
})
test('a merged sibling can fill a deleted split row without affecting another group',async({page:p})=>{
  await load(p,'<table><tbody><tr><td>X</td><td rowspan="2">Divider</td><td colspan="2">Script</td></tr>'+
    '<tr><td>Y</td><td>A</td><td>B</td></tr></tbody></table>')
  await p.reload()
  const cells=p.locator('.doc td')
  await cells.last().click({button:'right'})
  await p.locator('.menu:popover-open').getByTitle('Delete row',{exact:true}).click()
  await expect(cells).toHaveText(['X','Divider','Script','Y'])
  await expect(cells.nth(2)).toHaveAttribute('rowspan','2')
  await expect(cells.nth(2)).toHaveAttribute('colspan','2')
  await p.keyboard.press('Control+z')
  await expect(cells).toHaveText(['X','Divider','Script','Y','A','B'])
})
test('deleting a subcell expands its sibling and undo restores both',async({page:p})=>{
  await load(p,'<table><tbody><tr><td rowspan="2">Idea</td><td>A</td><td>B</td></tr>'+
    '<tr><td>C</td><td>D</td></tr></tbody></table>')
  await p.reload()
  const cells=p.locator('.doc td')
  await cells.last().click()
  const before=await html(p)
  for (const i of [3,4]) {
    await cells.nth(i).click({button:'right'})
    await p.locator('.menu:popover-open').getByTitle('Delete cell').click()
    await expect(cells).toHaveText(['Idea','A','B',i===3?'D':'C'])
    await expect(cells.last()).toHaveAttribute('colspan','2')
    await p.keyboard.press('Control+z')
    expect(await html(p)).toBe(before)
  }
})
test('deleting the lower half of a vertical split removes the empty row',async({page:p})=>{
  await load(p,'<table><tbody><tr><td rowspan="2">Idea</td><td>A</td></tr><tr><td>B</td></tr></tbody></table>')
  await p.reload()
  const cells=p.locator('.doc td')
  await cells.last().click({button:'right'})
  await p.locator('.menu:popover-open').getByTitle('Delete cell').click()
  await expect(cells).toHaveText(['Idea','A'])
  await expect(p.locator('.doc tr')).toHaveCount(1)
  await p.keyboard.press('Control+z')
  await expect(cells).toHaveText(['Idea','A','B'])
})
test('the right click menu offers what fits the cell, row, column or table',async({page:p})=>{
  await load(p,table(['a','b','c'],['d','e','f'],['g','h','i']))
  await p.reload()
  const doc=p.locator('.doc'), cells=doc.locator('td'), menu=p.locator('.menu:popover-open'), track=axis=>doc.locator('.track.'+axis)
  const edits=()=>menu.locator('button').evaluateAll(all=>all.map(b=>b.title).filter(t=>/^(Insert|Delete)/.test(t)))
  const pick=async title=>{ await menu.getByTitle(title,{exact:true}).click(); await expect(menu).toHaveCount(0) }
  const undone=async()=>{ await p.keyboard.press('Control+z'); await expect(cells).toHaveText([...'abcdefghi']) }
  const row=['Insert row above','Insert row below'], col=['Insert column left','Insert column right']
  await cells.first().click()
  for (const [title,left] of [
    ['Insert row above',['a','b','c','','','','d','e','f','g','h','i']],
    ['Insert row below',['a','b','c','d','e','f','','','','g','h','i']],
    ['Insert column left',['a','','b','c','d','','e','f','g','','h','i']],
    ['Insert column right',['a','b','','c','d','e','','f','g','h','','i']],
    ['Delete row',[...'abcghi']],
    ['Delete column',[...'acdfgi']]
  ]) {
    await cells.nth(4).click({button:'right'})
    expect(await edits()).toEqual([...row,...col,'Delete cell','Delete row','Delete column'])
    await pick(title)
    await expect(cells).toHaveText(left)
    await undone()
  }
  await track('col').nth(1).click({button:'right'})
  expect(await edits()).toEqual([...col,'Delete column'])
  await pick('Delete column')
  await expect(cells).toHaveText([...'acdfgi'])
  await undone()
  await track('row').first().click()
  await track('row').nth(1).click({modifiers:['Shift']})
  await track('row').nth(1).click({button:'right'})
  expect(await edits()).toEqual([...row,'Delete 2 rows'])
  await pick('Delete 2 rows')
  await expect(cells).toHaveText([...'ghi'])
  await undone()
  await track('row').first().click()
  await track('row').last().click({modifiers:['Shift']})
  await cells.nth(4).click({button:'right'})
  expect(await edits()).toEqual([...row,...col,'Delete table'])
  await pick('Delete table')
  await expect(cells).toHaveCount(0)
})
test.describe('tables on a phone',()=>{
  test.use({viewport:{width:390,height:422},isMobile:true,hasTouch:true})
  test('a swipe beside a row border scrolls, the handle resizes and words stay whole',async({page:p,context})=>{
    const cdp=await context.newCDPSession(p), touch=(type,...touchPoints)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints})
    const swipe=async(x,y,dy)=>{
      await touch('touchStart',{x,y})
      for (let i=1;i<=6;i++) await touch('touchMove',{x,y:y+dy*i/6})
      await touch('touchEnd')
    }
    await p.evaluate(()=>{
      const row='<tr>'+['Item','Quantity','Dragonfly','Notes'].map(t=>'<td><p>'+t+'</p></td>').join('')+'</tr>'
      document.querySelector('.doc .editor').editor.commands.setContent('<table>'+row.repeat(3)+'</table>'+'<p>line</p>'.repeat(40))
    })
    const cell=p.locator('.doc td').nth(5), row=p.locator('.doc tr').nth(1), height=()=>row.evaluate(n=>n.offsetHeight)
    await cell.tap()
    const was=await height(), b=await cell.boundingBox()
    expect(was).toBeLessThan(50)
    await swipe(b.x+30,b.y+b.height-4,-90)
    expect(await height()).toBe(was)
    expect(await p.locator('.doc').evaluate(n=>n.scrollTop)).toBeGreaterThan(20)
    await p.locator('.doc').evaluate(n=>n.scrollTop=0)
    await p.waitForTimeout(300)
    const grip=await p.locator('.doc .edge.row').nth(1).boundingBox()
    await swipe(grip.x+grip.width/2,grip.y+grip.height/2,40)
    expect(await height()).toBeGreaterThan(was+30)
  })
  test('resizing a column or an image by touch leaves the page list closed',async({page:p,context})=>{
    const cdp=await context.newCDPSession(p), pull=async(selector,by)=>{
      const b=await p.locator(selector).first().boundingBox(), y=b.y+b.height/2
      await cdp.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:b.x+b.width/2,y}]})
      for (let i=1;i<=6;i++) await cdp.send('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:[{x:b.x+b.width/2+by*i/6,y}]})
      await expect(p.locator('nav')).toBeHidden()
      await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]})
      await p.waitForTimeout(250)
      await expect(p.locator('nav')).toBeHidden()
      await expect(p.locator('.doc')).toBeVisible()
    }
    const width=selector=>p.locator(selector).first().evaluate(n=>n.offsetWidth)
    await p.evaluate(()=>document.querySelector('.doc .editor').editor.commands.setContent('<table><tr><td><p>a</p></td><td><p>b</p></td></tr></table><figure source="data:image/gif;base64,R0lGODlhAQABAAAAACw=" size="30" align="left"></figure><p>end</p>'))
    await p.locator('.doc p').last().tap()
    await p.locator('td').first().tap()
    const cell=await width('td')
    await pull('.edge.col',145)
    expect(await width('td')).toBeGreaterThan(cell+100)
    await p.evaluate(()=>{ const ed=document.querySelector('.doc .editor').editor; ed.state.doc.descendants((n,at)=>{ if (n.type.name==='picture') ed.chain().focus().setNodeSelection(at).run() }) })
    await expect(p.locator('.ProseMirror-selectednode')).toBeVisible()
    const frame=await width('.frame')
    await pull('.grip:not(.left)',90)
    expect(await width('.frame')).toBeGreaterThan(frame+60)
    const x=()=>p.locator('.frame').evaluate(n=>n.getBoundingClientRect().x), was=await x()
    await pull('.frame',60)
    expect(Math.abs(await x()-was-60)).toBeLessThan(3)
  })
  test('the block menu shows part of the next row',async({page:p})=>{
    await p.keyboard.type('/')
    const cut=await p.locator('.suggest').evaluate(list=>{
      const end=list.getBoundingClientRect().bottom
      return [...list.children].some(b=>{ const r=b.getBoundingClientRect(); return r.top<end-10&&r.bottom>end+10 })
    })
    expect(cut).toBe(true)
  })
})
