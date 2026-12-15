import {serve,record} from './works.mjs'
const response=(obj,status=200)=>Response.json(obj,{status,headers:{'Cache-Control':'private, no-store'}})
const roles={admin:'Administrador',editor:'Colaborador',viewer:'Consulta'}
export async function team(req,db,identity,owner,mode='email'){
 if(!identity?.login)return response({error:'Entre com uma conta autorizada.'},401)
 const login=identity.login.toLowerCase(),root=owner?.trim().toLowerCase(),primary=login===root
 if(!root)return response({error:'Administrador ainda não configurado.'},503)
 const lookup=key=>db.prepare('SELECT * FROM members WHERE login=?').bind(key).first()
 const member=primary?{role:'admin',active:1}:await lookup(login)
 if(!member?.active||!Object.hasOwn(roles,member.role))return response({error:'Acesso indisponível. Consulte o administrador do Project Flow.'},403)
 const admin=member.role==='admin'
 if(new URL(req.url).pathname==='/api/team'){
  if(!admin)return response({error:'Somente o administrador gerencia a equipe.'},403)
  if(req.method==='POST'){
   if(req.headers.get('x-flow')!=='1'||req.headers.get('content-type')!=='application/json'||req.headers.get('sec-fetch-site')==='cross-site')return response({},403)
   const {account,action,name='',role='editor',revision}=await req.json().catch(()=>({}))||{}
   let key=String(account||'').trim().toLowerCase()
   if(key===root||key===login)return response({error:'Essa conta está protegida.'},403)
   if(key.length>254||!(mode==='email'?/^[^@\s]+@[^@\s]+\.[^@\s]+$/:/^\d{1,20}$/).test(key)||typeof name!=='string'||name.length>100||typeof role!=='string'||!Object.hasOwn(roles,role))return response({error:'Confira o identificador, nome e perfil.'},400)
   const existing=await lookup(key)
   if(!primary&&(existing?.role==='admin'||role==='admin'))return response({error:'Somente o proprietário pode gerenciar administradores.'},403)
   const now=Date.now()
   let stmt,label
   if(action==='add'){
    if(existing)return response({error:'Conta já cadastrada. Edite o cadastro existente.'},409)
    stmt=db.prepare('INSERT INTO members (login,created,name,role) VALUES (?,?,?,?) ON CONFLICT(login) DO NOTHING').bind(key,now,name.trim(),role)
    label='Cadastro · '+roles[role]
   }else{
    if(!existing||revision!==existing.revision)return response({error:'Cadastro alterado. Atualize o painel e confira a conta.'},409)
    if(action==='update'){
     stmt=db.prepare('UPDATE members SET name=?,role=?,revision=revision+1 WHERE login=? AND revision=?').bind(name.trim(),role,key,revision)
     label='Edição · '+roles[role]
    }else if(action==='suspend'||action==='activate'){
     const active=Number(action==='activate')
     stmt=db.prepare('UPDATE members SET active=?,revision=revision+1 WHERE login=? AND revision=? AND active<>?').bind(active,key,revision,active)
     label=active?'Reativação':'Suspensão'
    }else if(action==='remove'){
     stmt=db.prepare('DELETE FROM members WHERE login=? AND revision=?').bind(key,revision)
     label='Remoção de acesso'
    }else return response({},400)
   }
   const result=await record(db,stmt,login,label,key,now)
   if(!result.meta.changes)return response({error:'Cadastro mudou. Atualize o painel.'},409)
  }
  const members=(await db.prepare('SELECT * FROM members ORDER BY active DESC,login').all()).results
  const events=(await db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT 100').all()).results
  return response({login,mode,members,root,primary,events})
 }
 if(member.role==='viewer'&&req.method!=='GET')return response({error:'Seu perfil permite apenas consulta.'},403)
 const r=await serve(req,db,identity.name||login,login)
 if(req.method==='GET'&&r.ok)return response({...await r.json(),admin,role:member.role,mode})
 return r
}
