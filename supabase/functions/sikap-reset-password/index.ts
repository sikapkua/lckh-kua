import { createClient } from 'npm:@supabase/supabase-js@2';
const cors={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'authorization, x-client-info, apikey, content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store'};
function canReset(caller,target,callerId,targetId){
 if(!caller?.aktif||caller.wajib_ganti_sandi||!target?.aktif||callerId===targetId)return false;
 if(caller.peran==='super_admin')return ['pegawai','admin_kua'].includes(target.peran);
 return caller.peran==='admin_kua'&&target.peran==='pegawai'&&!!caller.kua_id&&caller.kua_id===target.kua_id;
}
function temporaryPassword(){const bytes=crypto.getRandomValues(new Uint8Array(24));return 'Si!9'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');}
Deno.serve(async req=>{
 const reply=(status,body)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json'}});
 if(req.method==='OPTIONS')return new Response(null,{headers:cors});
 if(req.method!=='POST')return reply(405,{error:'Metode tidak diizinkan.'});
 try{
  const token=(req.headers.get('Authorization')||'').match(/^Bearer (.+)$/i)?.[1];
  if(!token)return reply(401,{error:'Silakan login kembali.'});
  const admin=createClient(Deno.env.get('SUPABASE_URL'),Deno.env.get('SUPABASE_SERVICE_ROLE_KEY'),{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:auth,error:authError}=await admin.auth.getUser(token);
  if(authError||!auth.user)return reply(401,{error:'Sesi tidak valid.'});
  const body=await req.json();const targetId=body?.user_id;
  if(typeof targetId!=='string'||!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(targetId))return reply(400,{error:'ID pengguna tidak valid.'});
  async function account(id){
   const [p,r]=await Promise.all([admin.from('sikap_profil').select('user_id,kua_id,aktif,wajib_ganti_sandi').eq('user_id',id).single(),admin.from('sikap_peran').select('peran').eq('user_id',id).single()]);
   if(p.error||r.error)return null;return {...p.data,peran:r.data.peran};
  }
  const [caller,target]=await Promise.all([account(auth.user.id),account(targetId)]);
  if(!canReset(caller,target,auth.user.id,targetId))return reply(403,{error:'Anda tidak berwenang mereset sandi akun ini.'});
  // Set the first-login gate before changing credentials. Fail closed if either write fails.
  const {data:flag,error:flagError}=await admin.from('sikap_profil').update({wajib_ganti_sandi:true}).eq('user_id',targetId).select('user_id').single();
  if(flagError||!flag)return reply(500,{error:'Penanda wajib ganti sandi gagal disimpan. Sandi belum diubah.'});
  const password=temporaryPassword();
  const {error:updateError}=await admin.auth.admin.updateUserById(targetId,{password});
  if(updateError)return reply(500,{error:'Reset sandi belum berhasil. Akun sudah ditandai wajib ganti sandi. Periksa akun sebelum mencoba lagi.'});
  return reply(200,{user_id:targetId,temporary_password:password,message:'Sandi berhasil direset. Pengguna wajib mengganti sandi setelah login.'});
 }catch{return reply(500,{error:'Permintaan belum dapat diselesaikan. Periksa status akun sebelum mencoba ulang.'});}
});
