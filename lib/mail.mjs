const utf=new TextEncoder()
const hex=a=>Array.from(new Uint8Array(a),n=>n.toString(16).padStart(2,'0')).join('')
const bin=s=>new Uint8Array(s.match(/../g).map(t=>parseInt(t,16)))
const random=n=>crypto.getRandomValues(new Uint8Array(n))
const hash=async s=>hex(await crypto.subtle.digest('SHA-256',utf.encode(s)))
const response=(data,status=200,cookie)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store',...(cookie?{'Set-Cookie':cookie}:{})}})
const valid=s=>typeof s==='string'&&s.length<=254&&/^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(s)
async function mac(secret,txt){
 const key=await crypto.subtle.importKey('raw',utf.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
 return hex(await crypto.subtle.sign('HMAC',key,utf.encode(txt)))
}
async function seal(master,value,read=false){
 const key=await crypto.subtle.importKey('raw',bin(master),'AES-GCM',false,['encrypt','decrypt'])
 const iv=read?bin(value.slice(0,24)):random(12)
 const params={name:'AES-GCM',iv}
 if(read)return new TextDecoder().decode(await crypto.subtle.decrypt(params,key,bin(value.slice(24))))
 return hex(iv)+hex(await crypto.subtle.encrypt(params,key,utf.encode(value)))
}
export async function deliver(key,sender,to,code){
 const r=await fetch('https://api.brevo.com/v3/smtp/email',{method:'POST',headers:{'api-key':key,'Content-Type':'application/json',Accept:'application/json'},body:JSON.stringify({sender:{name:'Project Flow',email:sender},to:[{email:to}],subject:'Seu código de acesso ao Project Flow',textContent:'Código de acesso: '+code+'\n\nVálido por 5 minutos e para um único uso. Não compartilhe este código. Se você não solicitou o acesso, ignore esta mensagem.'}),signal:AbortSignal.timeout(10000)})
 if(!r.ok)throw Error('mail')
}
async function stamp(db,login,admin,subject){
 if(!valid(login))return null
 if(login===admin)return 'owner:'+subject
 const m=await db.prepare('SELECT created,revision,active FROM members WHERE login=?').bind(login).first()
 return m?.active?subject+':'+m.created+':'+m.revision:null
}
async function throttle(db,id,n,now){
 const bucket=await hash(id+':'+Math.floor(now/3600000))
 const hit=await db.prepare('INSERT INTO mail_limits (bucket,hits,expires) VALUES (?,1,?) ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits').bind(bucket,now+3600000).first()
 return hit.hits<=n
}
function digits(){
 let v
 do{v=crypto.getRandomValues(new Uint32Array(1))[0]}while(v>=4294000000)
 return String(v%1000000).padStart(6,'0')
}
export async function gate(req,db,opts,send=deliver){
 const {admin,master,site,secure=true,ip='local'}=opts
 const url=new URL(req.url),auth=url.pathname==='/api/mail',now=Date.now(),subject=site?.id||''
 const setup=site?await db.prepare("SELECT * FROM mail_setup WHERE id='active'").first():opts.config
 const name=secure?'__Host-pfaccess':'pfaccess'
 const raw=(req.headers.get('cookie')||'').split(/; */).find(c=>c.startsWith(name+'='))?.slice(name.length+1)||''
 const token=raw?await hash(raw):''
 const cookie=(v,t)=>name+'='+v+'; HttpOnly; SameSite=Lax; Path=/; Max-Age='+t+(secure?'; Secure':'')
 const who=site?.email?.trim().toLowerCase()
 let current=null
 if(token){
  const row=await db.prepare('SELECT login,stamp FROM mail_proofs WHERE token=? AND expires>?').bind(token,now).first()
  if(row&&(!site||row.login===who)&&row.stamp===await stamp(db,row.login,admin,subject))current=row.login
 }
 const canSetup=site&&who===admin&&(!setup||current===admin)
 if(!auth){
  if(site&&!setup){
   if(who!==admin)return response({error:'O proprietário precisa ativar o envio de códigos por e-mail.'},403)
   return {login:who,name:site.name}
  }
  if(!current)return response({error:'Confirme o acesso pelo e-mail cadastrado.',mail:true,email:who},401)
  return {login:current,name:site?.name||current}
 }
 if(req.method==='GET'){
  if(!canSetup)return response({},403)
  return response({sender:setup?.sender||'',email:who})
 }
 if(req.method!=='POST'||req.headers.get('x-flow')!=='1'||req.headers.get('content-type')!=='application/json'||req.headers.get('sec-fetch-site')==='cross-site')return response({},403)
 const body=await req.json().catch(()=>null)
 if(!body)return response({},400)
 if(body.action==='logout'){
  if(token)await db.prepare('DELETE FROM mail_proofs WHERE token=?').bind(token).run()
  return response({ok:true},200,cookie('',0))
 }
 const test=body.action==='test'||body.action==='activate'
 if(test&&!canSetup)return response({},403)
 const login=who||String(body.email||'').trim().toLowerCase()
 if(!valid(login))return response({error:'Confira o e-mail cadastrado.'},400)
 const marker=await stamp(db,login,admin,subject)
 const id=(test?'test:':'login:')+login
 if(body.action==='send'||body.action==='test'){
  if(!test&&!setup)return response({error:'Remetente ainda não configurado.'},503)
  const ok=response({requested:true})
  if(!await throttle(db,'ip:'+ip,100,now))return response({error:'Limite de solicitações atingido. Tente mais tarde.'},429)
  if(!marker)return ok
  const sender=test?String(body.sender||'').trim():setup.sender
  if(!valid(sender)||test&&(typeof body.key!=='string'||body.key.length<15||body.key.length>500))return response({error:'Confira o remetente e a chave da API.'},400)
  const code=digits(),proof=await mac(master,JSON.stringify([id,marker,code]))
  const sent=await db.prepare('INSERT INTO mail_codes (login,proof,stamp,sent,tries) VALUES (?,?,?,?,0) ON CONFLICT(login) DO UPDATE SET proof=excluded.proof,stamp=excluded.stamp,sent=excluded.sent,tries=0 WHERE sent<=?').bind(id,proof,marker,now,now-60000).run()
  if(!sent.meta.changes)return test?response({error:'Aguarde 60 segundos antes de repetir o teste.'},429):ok
  if(!await throttle(db,'mail:'+login,8,now))return test?response({error:'Limite de envio por hora atingido.'},429):ok
  try{
   const key=test?body.key.trim():site?await seal(master,setup.secret,true):setup.key
   if(test)await db.prepare("INSERT OR REPLACE INTO mail_setup(id,secret,sender,created) VALUES ('pending',?,?,?)").bind(await seal(master,key),sender,now).run()
   await send(key,sender,login,code)
  }catch{
   if(test)await db.prepare("DELETE FROM mail_setup WHERE id='pending' AND created=?").bind(now).run()
   await db.prepare('DELETE FROM mail_codes WHERE login=? AND proof=?').bind(id,proof).run()
   return response({error:'Falha no envio. Confira a chave, o remetente e a disponibilidade do Brevo.'},503)
  }
  await db.batch([db.prepare('DELETE FROM mail_limits WHERE expires<?').bind(now),db.prepare('DELETE FROM mail_proofs WHERE expires<?').bind(now),db.prepare('DELETE FROM mail_codes WHERE sent<?').bind(now-300000),db.prepare("DELETE FROM mail_setup WHERE id='pending' AND created<?").bind(now-300000)])
  return ok
 }
 if(!['verify','activate'].includes(body.action))return response({},400)
 const denied=()=>response({error:'Código inválido ou expirado. Confira a mensagem mais recente ou solicite outro.'},400)
 if(!marker||!/^\d{6}$/.test(body.code))return denied()
 const proof=await mac(master,JSON.stringify([id,marker,String(body.code)]))
 const used=await db.prepare('DELETE FROM mail_codes WHERE login=? AND stamp=? AND proof=? AND sent>? AND tries<5 RETURNING sent').bind(id,marker,proof,now-300000).first()
 if(!used){
  await db.prepare('UPDATE mail_codes SET tries=tries+1 WHERE login=? AND tries<5').bind(id).run()
  return denied()
 }
 if(test){
  const set=await db.prepare("UPDATE OR REPLACE mail_setup SET id='active' WHERE id='pending' AND created=?").bind(used.sent).run()
  if(!set.meta.changes)return denied()
 }
 const key=hex(random(32))
 await db.batch([
  db.prepare('INSERT INTO mail_proofs(token,login,stamp,expires) VALUES (?,?,?,?)').bind(await hash(key),login,marker,now+28800000),
  db.prepare('INSERT INTO activity (actor,action,target,created) VALUES (?,?,?,?)').bind(login,'Login realizado','Acesso ao Project Flow',now)
 ])
 return response({ok:true},200,cookie(key,28800))
}
