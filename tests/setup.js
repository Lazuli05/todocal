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
module.exports={test,expect}
