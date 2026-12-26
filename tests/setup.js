const { test:base, expect } = require('@playwright/test')
const { serve } = require('../dev/server')
const test=base.extend({page:async({page},use)=>{
  page.on('pageerror',e=>{ throw e })
  await page.route('**/*',route=>{
    const page=serve(new URL(route.request().url()).pathname)
    if (page) return route.fulfill(page)
    return route.abort()
  })
  await page.goto('http://localhost/')
  expect(await page.locator('.ProseMirror,input').evaluateAll(nodes=>nodes.every(n=>!n.spellcheck))).toBe(true)
  await page.locator('.doc .ProseMirror').click()
  await use(page)
}})
const visible=(p,selector)=>p.locator('.calendar .days').evaluate((d,selector)=>{
  const box=d.getBoundingClientRect()
  const nodes=[...d.querySelectorAll(selector)].filter(n=>{
    const r=n.getBoundingClientRect()
    return r.bottom>box.top+1&&r.top<box.bottom-1&&r.right>box.left+1&&r.left<box.right-1
  })
  return {box:box.toJSON(),rows:nodes.map(n=>n.getBoundingClientRect().toJSON()),first:nodes[0]?.id}
},selector)
module.exports={test,expect,visible}
