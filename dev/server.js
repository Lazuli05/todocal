const http=require('http'), fs=require('fs'), path=require('path')
const root=path.join(__dirname,'..')
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css'}
exports.serve=pathname=>{
  const file=pathname==='/'?'public/index.html':pathname==='/dev/mock.js'?'dev/mock.js':'public'+pathname
  const full=path.join(root,file)
  if (!full.startsWith(root)||!fs.existsSync(full)||!fs.statSync(full).isFile()) return
  let body=fs.readFileSync(full,'utf8')
  if (pathname==='/') body=body.split('<script type="module">')[0]+'<script src="/dev/mock.js"></script>'
  return {contentType:types[path.extname(full)]||'text/plain',body}
}
if (require.main===module) {
  const port=process.env.PORT||4173
  http.createServer((req,res)=>{
    const page=exports.serve(new URL(req.url,'http://localhost').pathname)
    res.writeHead(page?200:404,{'Content-Type':page?.contentType||'text/plain','Cache-Control':'no-store'})
    res.end(page?.body)
  }).listen(port,()=>console.log('http://localhost:'+port))
}
