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
    if (ref.id) {
      const raw=localStorage.getItem('fb:'+ref.coll+':'+ref.id)
      return fn({metadata:{},exists:()=>raw!==null,data:()=>raw?JSON.parse(raw):undefined})
    }
    const prefix='fb:'+ref.coll+':'
    const docs=Object.keys(localStorage).filter(k=>k.startsWith(prefix)).map(k=>({id:k.slice(prefix.length),data:()=>JSON.parse(localStorage.getItem(k))}))
    return fn({metadata:{},docs,docChanges:()=>[]})
  },
  setDoc:async(ref,v,opts)=>{
    const k='fb:'+ref.coll+':'+ref.id, old=JSON.parse(localStorage.getItem(k)), plain=o=>o&&typeof o==='object'&&!Array.isArray(o)
    const merge=(a,b)=>plain(a)&&plain(b)?{...a,...Object.fromEntries(Object.entries(b).map(([k,v])=>[k,plain(v)&&!Object.keys(v).length?v:merge(a[k],v)]))}:b
    const next=opts?.merge?merge(old,v):v, text=JSON.stringify(v,(k,x)=>{ if (x===undefined) throw {code:'invalid-argument'}; return x })
    if (window.reject||text.length>1<<20) throw {code:window.reject||'invalid-argument'}
    const denied=v.members?old?.share.token!==v.members.test:ref.id==='overview'?!Array.isArray(next.pages)||next.pages.length>200||Object.keys(next.prefs||{}).length>30
      :ref.coll==='cal'?!/^\d{4}-(0[1-9]|1[0-2])$/.test(ref.id)||!plain(next.days)||Object.keys(next.days).length>31:next.board?.length>500
    if (denied) throw {code:'permission-denied'}
    localStorage.setItem(k,JSON.stringify(next))
    if (window.hang) await new Promise(()=>{})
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
