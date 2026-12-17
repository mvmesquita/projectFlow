import {activePeople,responsibleAliases,readMessage} from './messages.mjs'
import {record,events,details} from './audit.mjs'
import {serve} from './works.mjs'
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
  const ownerProfile=()=>db.prepare("SELECT *, 'admin' AS role, 1 AS active FROM owner_profiles WHERE login=?").bind(root).first()
  const params=new URL(req.url).searchParams
  if(req.method==='GET'&&params.has('event'))return response({detail:await details(db,Number(params.get('event'))||0)})
  if(req.method==='GET'&&params.has('before'))return response(await events(db,Number(params.get('before'))||0))
  if(req.method==='POST'){
   if(req.headers.get('x-flow')!=='1'||req.headers.get('content-type')!=='application/json'||req.headers.get('sec-fetch-site')==='cross-site')return response({},403)
   const {account,action,name='',sector,role='editor',revision}=await req.json().catch(()=>({}))||{}
   let key=String(account||'').trim().toLowerCase()
   const profile=primary&&key===root&&action==='profile'
   if(!profile&&(key===root||key===login))return response({error:'Essa conta está protegida.'},403)
   if((sector!==undefined&&(typeof sector!=='string'||sector.length>120))||key.length>254||!(mode==='email'?/^[^@\s]+@[^@\s]+\.[^@\s]+$/:/^\d{1,20}$/).test(key)||typeof name!=='string'||name.length>100||typeof role!=='string'||!Object.hasOwn(roles,role))return response({error:'Confira o identificador, nome e perfil.'},400)
   const existing=profile?await ownerProfile():await lookup(key)
   if(!primary&&(existing?.role==='admin'||role==='admin'))return response({error:'Somente o proprietário pode gerenciar administradores.'},403)
   const now=Date.now()
   let stmt,label
   const unit=sector?.trim()??existing?.sector??''
   if(profile){
    if((existing?.revision??0)!==revision)return response({error:'Atualize o painel.'},409)
    stmt=existing?db.prepare('UPDATE owner_profiles SET name=?,sector=?,revision=revision+1 WHERE login=? AND revision=?').bind(name.trim(),unit,key,revision):
     db.prepare("INSERT INTO owner_profiles (login,created,name,sector) VALUES (?,?,?,?) ON CONFLICT(login) DO NOTHING").bind(key,now,name.trim(),unit)
    label='Perfil do proprietário'
   }else if(action==='add'){
    if(existing)return response({error:'Conta já cadastrada. Edite o cadastro existente.'},409)
    stmt=db.prepare('INSERT INTO members (login,created,name,role,sector) VALUES (?,?,?,?,?) ON CONFLICT(login) DO NOTHING').bind(key,now,name.trim(),role,unit)
    label='Cadastro · '+roles[role]
   }else{
    if(!existing||revision!==existing.revision)return response({error:'Cadastro alterado. Atualize o painel e confira a conta.'},409)
    if(action==='update'){
     stmt=db.prepare('UPDATE members SET name=?,role=?,sector=?,revision=revision+1 WHERE login=? AND revision=?').bind(name.trim(),role,unit,key,revision)
     const fields=[
      ['nome',existing.name!==name.trim()],['setor',existing.sector!==unit],['perfil',existing.role!==role]
     ].filter(([,changed])=>changed).map(([field])=>field)
     label=fields.length?'Edição de cadastro · '+fields.join(', '):'Edição de cadastro'
    }else if(action==='suspend'||action==='activate'){
     const active=Number(action==='activate')
     stmt=db.prepare('UPDATE members SET active=?,revision=revision+1 WHERE login=? AND revision=? AND active<>?').bind(active,key,revision,active)
     label=active?'Reativação':'Suspensão'
    }else if(action==='remove'){
     stmt=db.prepare('DELETE FROM members WHERE login=? AND revision=?').bind(key,revision)
     label='Remoção de acesso'
    }else return response({},400)
   }
   const before=existing||null
   const after=action==='remove'?null:{
    login:key,created:existing?.created??now,revision:(existing?.revision??0)+1,
    ...(['suspend','activate'].includes(action)?
     {name:existing.name,sector:existing.sector,role:existing.role,active:Number(action==='activate')}:
     {name:name.trim(),sector:unit,role:profile?'admin':role,active:existing?.active??1})
   }
   const result=await record(db,stmt,login,label,key,now,before,after)
   if(!result.meta.changes)return response({error:'Cadastro mudou. Atualize o painel.'},409)
  }
  const members=(await db.prepare('SELECT * FROM members ORDER BY active DESC,login').all()).results
  return response({login,mode,members:members.filter(m=>m.login!==root),profile:await ownerProfile(),root,primary,...await events(db)})
 }
 const requestUrl=new URL(req.url)
 if(req.method==='GET'&&requestUrl.pathname==='/api/works'&&(requestUrl.searchParams.has('assignees')||requestUrl.searchParams.has('participants'))){
  if(member.role==='viewer')return response({error:'Seu perfil permite apenas consulta.'},403)
  const people=await activePeople(db,root)
  if(requestUrl.searchParams.has('participants'))return response({participants:people.map(({name,sector,login})=>({name:name.trim()||login,sector,login}))})
  return response({assignees:people.map(({name,sector,login})=>({name:name.trim()||login,sector}))})
 }
 if(req.method==='POST'&&requestUrl.searchParams.has('readMessage')){
  if(req.headers.get('x-flow')!=='1'||req.headers.get('content-type')!=='application/json'||req.headers.get('sec-fetch-site')==='cross-site')return response({},403)
  const {status,result}=await readMessage(req,db,login,root)
  return response(result,status)
 }
 const r=await serve(req,db,identity.name||login,login,admin,root,member.role==='viewer')
 if(req.method==='GET'&&r.ok){
  const data=await r.json()
  if(!requestUrl.searchParams.has('activity')){
   const [people,reads]=await Promise.all([activePeople(db,root),db.prepare('SELECT comment_id FROM message_reads WHERE login=?').bind(login).all()])
   data.responsibleAliases=responsibleAliases(people,login)
   data.readMessages=reads.results.map(row=>row.comment_id)
  }
  return response({...data,admin,role:member.role,mode,login})
 }
 return r
}
