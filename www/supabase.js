import { createClient } from '@supabase/supabase-js';
const URL='https://yexmnedkkkfdtatyolhz.supabase.co';
const KEY='sb_publishable_vagZGzP3RKbbo7Mbm8owmQ_-n_WV2Xk';
const EMAIL='thenikahmatrimony@gmail.com';
const BUCKET='profile-photos';
const db=createClient(URL,KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
const read=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||JSON.stringify(d))}catch{return d}};
const write=(k,v)=>localStorage.setItem(k,JSON.stringify(v));
const uid=r=>{if(r.recordUid)return String(r.recordUid);const s=[r.bio,r.registeredMobile,r.join,r.pkg].map(x=>String(x||'')).join('|');let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return 'legacy-'+encodeURIComponent(String(r.shortId||r.id||'unknown'))+'-'+String(r.id??'unknown')+'-'+(h>>>0).toString(36)};
const isUid=s=>/^(tnm-|legacy-|TNMF|TNMM)/i.test(String(s||''));
async function uploadPhoto(id,p,i){if(typeof p!=='string'||!p.startsWith('data:image/'))return p;const parts=p.split(',');if(parts.length!==2)throw Error('Unsupported photo format');const mime=parts[0].slice(5).split(';')[0],ext=mime.includes('png')?'png':mime.includes('webp')?'webp':'jpg',path=id+'/'+i+'.'+ext,bytes=Uint8Array.from(atob(parts[1]),c=>c.charCodeAt(0));const {error}=await db.storage.from(BUCKET).upload(path,bytes,{contentType:mime,upsert:true,cacheControl:'3600'});if(error)throw error;return {__tnmStoragePath:path}}
async function cloudRecord(r){let x={...r,recordUid:uid(r)},photos=[];for(let i=0;i<(x.photos||[]).length;i++)photos.push(await uploadPhoto(uid(x),x.photos[i],i));return {...x,photos}}
async function deviceRecord(r){let photos=[];for(const p of r.photos||[]){if(p&&p.__tnmStoragePath){const {data,error}=await db.storage.from(BUCKET).createSignedUrl(p.__tnmStoragePath,60*60*24*30);if(error)throw error;const res=await fetch(data.signedUrl);if(!res.ok)throw Error('Photo download failed');const blob=await res.blob();photos.push(await new Promise((resolve,reject)=>{const fr=new FileReader();fr.onload=()=>resolve(fr.result);fr.onerror=reject;fr.readAsDataURL(blob)}))}else photos.push(p)}return {...r,photos}}
export async function getSession(){const {data,error}=await db.auth.getSession();if(error)throw error;return data.session}
export async function login(id,password){if(String(id).trim().toLowerCase()!=='thenikahmatrimony')throw Error('Admin ID incorrect');if(!password)throw Error('Password enter karein');const {data,error}=await db.auth.signInWithPassword({email:EMAIL,password});if(error)throw error;return data}
export async function logout(){const {error}=await db.auth.signOut({scope:'local'});if(error)throw error}
export async function resetPassword(){const {error}=await db.auth.resetPasswordForEmail(EMAIL);if(error)throw error}
export async function syncNow(){
 const session=await getSession();if(!session)throw Error('Please login first');
 const local=read('tnm_records',[]).map(r=>({...r,recordUid:uid(r)})),deleted=read('tnm_deleted_ids',[]).filter(isUid);
 let remote=[];for(let from=0;;from+=500){const {data,error}=await db.from('tnm_profiles').select('profile_id,data,updated_at').order('updated_at',{ascending:true}).range(from,from+499);if(error)throw error;remote.push(...(data||[]));if(!data||data.length<500)break}
 const {data:tombs,error:te}=await db.from('tnm_deleted_profiles').select('profile_id,deleted_at');if(te)throw te;
 if(!local.length&&!remote.length)throw Error('Device aur cloud dono empty dikh rahe hain. Safety ke liye kuch overwrite nahi kiya.');
 const dead=new Set([...(tombs||[]).map(x=>String(x.profile_id)),...deleted]);
 const rm=new Map();for(const row of remote){const raw=row.data||{id:row.profile_id,shortId:row.profile_id},r={...raw,recordUid:uid(raw)},key=uid(r);if(!dead.has(key))rm.set(key,{...row,data:r})}
 const lm=new Map(local.map(r=>[uid(r),r])),merged=new Map();
 for(const [key,r] of lm){if(dead.has(key))continue;const rr=rm.get(key),lt=Number(r.updatedAt||0),rt=rr?Number(rr.data.updatedAt||new Date(rr.updated_at).getTime()||0):0;if(!rr||lt>=rt){const data=await cloudRecord(r);const {error}=await db.from('tnm_profiles').upsert({profile_id:key,data,updated_at:new Date(Math.max(Date.now(),lt)).toISOString()},{onConflict:'profile_id'});if(error)throw error;merged.set(key,r)}else merged.set(key,await deviceRecord(rr.data))}
 for(const [key,row] of rm)if(!lm.has(key)&&!dead.has(key))merged.set(key,await deviceRecord(row.data));
 for(const key of deleted){const {error}=await db.from('tnm_deleted_profiles').upsert({profile_id:key,deleted_at:new Date().toISOString()},{onConflict:'profile_id'});if(error)throw error;const {error:de}=await db.from('tnm_profiles').delete().eq('profile_id',key);if(de)throw de}
 for(const key of dead)merged.delete(key);
 const output=[...merged.values()];write('tnm_records',output);write('tnm_deleted_ids',[]);window.dispatchEvent(new Event('tnm-cloud-updated'));return output.length
}
window.TNMSupabase={getSession,login,logout,resetPassword,syncNow};
