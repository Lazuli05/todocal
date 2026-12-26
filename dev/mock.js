const name=ref=>'fb:'+ref.coll+':'+ref.id
const snapshot=(ref,raw=localStorage.getItem(name(ref)))=>({id:ref.id,metadata:{},exists:()=>raw!==null,data:()=>raw?JSON.parse(raw):undefined})
const plain=o=>o&&typeof o==='object'&&!Array.isArray(o)
function store(ref,v,opts) {
  const k=name(ref), old=JSON.parse(localStorage.getItem(k))
  const merge=(a,b)=>plain(a)&&plain(b)?{...a,...Object.fromEntries(Object.entries(b).map(([k,v])=>[k,plain(v)&&!Object.keys(v).length?v:merge(a[k],v)]))}:b
  const next=opts?.merge?merge(old,v):v, text=JSON.stringify(v,(k,x)=>{ if (x===undefined) throw {code:'invalid-argument'}; return x })
  if (window.reject||text.length>1<<20) throw {code:window.reject||'invalid-argument'}
  const denied=v.members?old?.share.token!==v.members.test:ref.id==='overview'?!Array.isArray(next.pages)||next.pages.length>200||Object.keys(next.prefs||{}).length>30
    :ref.coll==='cal'?!/^\d{4}-(0[1-9]|1[0-2])$/.test(ref.id)||!plain(next.days)||Object.keys(next.days).length>31:next.board?.length>500
  if (denied) throw {code:'permission-denied'}
  if ('t' in v) next.t=(old?.t||0)+1
  localStorage.setItem(k,JSON.stringify(next))
}
function tell(key) {
  const [,coll,id]=key.split(':'), doc=snapshot({coll,id})
  if (window.watchers?.[id]) return window.watchers[id](doc)
  window.watchers?.[coll]?.({metadata:{},docChanges:()=>[{type:doc.exists()?'modified':'removed',doc}]})
}
addEventListener('storage',e=>e.key?.startsWith('fb:')&&tell(e.key))
window.fbResolve({uid:'test',api:{
  doc:(a,b,c,coll,id)=>typeof b==='string'?{coll:c==='test'?coll:c+'/'+coll,id}:{coll:a.coll,id:crypto.randomUUID().replaceAll('-','')},
  collection:(db,user,uid,coll)=>({coll}),
  serverTimestamp:()=>0,
  getDocs:async({coll})=>{
    if (localStorage.getItem('failReads')) throw {code:'unavailable'}
    if (coll==='kv2') return Object.keys(localStorage).filter(id=>id.startsWith('v2:')).map(id=>({id,data:()=>({v:localStorage.getItem(id)})}))
    return []
  },
  onSnapshot:(ref,opts,fn)=>{
    (window.watchers??={})[ref.id||ref.coll]=fn
    if (ref.id) return fn(snapshot(ref))
    const prefix='fb:'+ref.coll+':'
    const docs=Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>({id:k.slice(prefix.length),data:()=>JSON.parse(localStorage.getItem(k))}))
    return fn({metadata:{},docs,docChanges:()=>[]})
  },
  setDoc:async(ref,v,opts)=>store(ref,v,opts),
  runTransaction:async(db,run)=>{
    for (let tries=0;tries<5;tries++) {
      const reads=[], writes=[]
      const result=await run({
        get:async ref=>{ const raw=localStorage.getItem(name(ref)); reads.push([ref,raw]); await window.slow; return snapshot(ref,raw) },
        set:(...write)=>writes.push(write)
      })
      if (window.reject) throw {code:window.reject}
      if (reads.some(([ref,raw])=>localStorage.getItem(name(ref))!==raw)) continue
      for (const write of writes) store(...write)
      for (const [ref] of writes) tell(name(ref))
      if (window.hang) await new Promise(()=>{})
      return result
    }
    throw {code:'aborted'}
  },
  deleteDoc:async(ref)=>localStorage.removeItem(ref.coll==='img'?ref.id:'fb:'+ref.coll+':'+ref.id),
  increment:n=>n,
  writeBatch:()=>{const ops=[];return {
    set:(ref,v)=>ops.push(()=>localStorage.setItem(ref.coll==='img'?ref.id:'fb:'+ref.coll+':'+ref.id,JSON.stringify(v))),
    delete:(ref)=>ops.push(()=>localStorage.removeItem(ref.coll==='img'?ref.id:'fb:'+ref.coll+':'+ref.id)),
    commit:async()=>ops.forEach(f=>f())
  }},
  getDoc:async(ref)=>{
    const raw=localStorage.getItem(ref.coll==='img'?ref.id:'fb:'+ref.coll+':'+ref.id)
    return {exists:()=>raw!==null,data:()=>raw?JSON.parse(raw):undefined}
  }
}})
