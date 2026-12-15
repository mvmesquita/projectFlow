import {serve} from './works.mjs'
const response=(obj,status=200)=>Response.json(obj,{status,headers:{'Cache-Control':'private, no-store'}})
export async function team(req,db,identity,owner,mode='email'){
 if(!identity?.login)return response({error:'Entre com uma conta autorizada.'},401)
 const login=identity.login.toLowerCase(),admin=login===owner?.trim().toLowerCase()
 if(!owner)return response({error:'Administrador ainda não configurado.'},503)
 if(!admin&&!await db.prepare('SELECT login FROM members WHERE login=?').bind(login).first())return response({error:'Peça ao administrador para cadastrar sua conta no Project Flow.'},403)
 if(new URL(req.url).pathname==='/api/team'){
  if(!admin)return response({error:'Somente o administrador gerencia a equipe.'},403)
  if(req.method==='POST'){
   if(req.headers.get('x-flow')!=='1'||req.headers.get('content-type')!=='application/json'||req.headers.get('sec-fetch-site')==='cross-site')return response({},403)
   const {account,action}=await req.json().catch(()=>({}))||{}
   let key=String(account||'').trim().toLowerCase()
   if(key===login||key.length>254||!(mode==='email'?/^[^@\s]+@[^@\s]+\.[^@\s]+$/:/^\d{1,20}$/).test(key))return response({error:'Conta inválida ou reservada ao administrador.'},400)
   if(action==='add')await db.prepare('INSERT INTO members (login,created) VALUES (?,?) ON CONFLICT(login) DO NOTHING').bind(key,Date.now()).run()
   else if(action==='remove')await db.prepare('DELETE FROM members WHERE login=?').bind(key).run()
   else return response({},400)
  }
  const members=(await db.prepare('SELECT login FROM members ORDER BY login').all()).results
  return response({login,mode,members})
 }
 const r=await serve(req,db,identity.name||login)
 if(req.method==='GET'&&r.ok)return response({...await r.json(),admin,mode})
 return r
}
