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
  setDoc:async(ref,v,opts)=>{if(v.members&&JSON.parse(localStorage.getItem('fb:'+ref.coll+':'+ref.id))?.share.token!==v.members.test) throw {code:'permission-denied'};const k='fb:'+ref.coll+':'+ref.id;localStorage.setItem(k,JSON.stringify({...opts?.merge&&JSON.parse(localStorage.getItem(k)),...v}));if(window.hang) await new Promise(()=>{})},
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
