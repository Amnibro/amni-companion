const KEY='amni-companion:settings',DB='amni-companion'
export const DEFAULTS={provider:'offline',base:'',model:'',key:'',keys:{},persona:'auto',cname:'',name:'',personality:'',model_id:'stock:holo',scale:1,speak:true,voice:'',rate:1,listen:'push',lang:'',senses:{pose:true,hands:true,face:true,objects:true},react:true,mirror:true,track:false,camera:'user',remember:false,history:[],gnmFace:true,gnmUrls:{}}
export function load(){try{const s=JSON.parse(localStorage.getItem(KEY)||'{}');return{...DEFAULTS,...s,senses:{...DEFAULTS.senses,...s.senses}}}catch{return{...DEFAULTS}}}
export function save(s){try{localStorage.setItem(KEY,JSON.stringify({...s,history:s.remember?s.history.slice(-40):[]}))}catch{}}
export function wipe(){try{localStorage.removeItem(KEY)}catch{}return new Promise(r=>{try{const q=indexedDB.deleteDatabase(DB);q.onsuccess=q.onerror=q.onblocked=()=>r()}catch{r()}})}
const db=()=>new Promise((ok,no)=>{const q=indexedDB.open(DB,2);q.onupgradeneeded=()=>{const d=q.result;if(!d.objectStoreNames.contains('models'))d.createObjectStore('models',{keyPath:'id'});if(!d.objectStoreNames.contains('assets'))d.createObjectStore('assets',{keyPath:'id'})};q.onsuccess=()=>ok(q.result);q.onerror=()=>no(q.error)})
const tx=async(mode,f,store='models')=>{const d=await db();return new Promise((ok,no)=>{const t=d.transaction(store,mode),r=f(t.objectStore(store));t.oncomplete=()=>ok(r?.result);t.onerror=()=>no(t.error)})}
export const models={
  list:async()=>{try{return(await tx('readonly',s=>s.getAll())||[]).map(({id,name,size,added,persona})=>({id,name,size,added,persona}))}catch{return[]}},
  get:async id=>{try{return await tx('readonly',s=>s.get(id))}catch{return null}},
  put:async(name,buf,persona='neutral')=>{const id='user:'+Date.now().toString(36);await tx('readwrite',s=>s.put({id,name,size:buf.byteLength,added:Date.now(),persona,blob:new Blob([buf])}));return id},
  del:async id=>{try{await tx('readwrite',s=>s.delete(id))}catch{}}
}
export const assets={
  get:async id=>{try{const r=await tx('readonly',s=>s.get(id),'assets');return r?.blob?new Uint8Array(await r.blob.arrayBuffer()):null}catch{return null}},
  put:async(id,buf,meta={})=>{await tx('readwrite',s=>s.put({id,meta,blob:new Blob([buf instanceof ArrayBuffer?new Uint8Array(buf):buf])}),'assets')},
  del:async id=>{try{await tx('readwrite',s=>s.delete(id),'assets')}catch{}}
}
