import {activePeople} from './messages.mjs'
import {record,recordEvent,changes,events} from './audit.mjs'
const reply=(obj,status=200)=>Response.json(obj,{status,headers:{'Cache-Control':'private, no-store'}})
const demandId=id=>typeof id==='string'&&/^([a-f0-9-]{36}|demo)$/.test(id)
const exceedsLimit=data=>new TextEncoder().encode(data).length>1500000
const date=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&d>='0001-01-01'&&isFinite(Date.parse(d))&&new Date(d).toISOString().slice(0,10)===d
function valid(o){
 const a=o.list
 if(typeof o.name!=='string'||!o.name.trim()||!Array.isArray(a)||a.length>1000||a.filter(t=>t.budget).length>1)return false
 const index=new Map(a.map(t=>[t.id,t])),seen=new Set(),stack=new Set()
 function check(t){
  if(!t||stack.has(t))throw Error()
  if(seen.has(t))return
  stack.add(t)
  if(!Number.isSafeInteger(t.id)||t.id<0||t.id>1e9||![0,1,2,3].includes(t.s)||!Number.isInteger(t.type)||t.type<0||t.type>20||
    (t.autoDates!==undefined&&typeof t.autoDates!=='boolean')||
    (t.color!==undefined&&(typeof t.color!=='string'||!/^#[0-9a-f]{6}$/i.test(t.color)))||
    typeof t.budget!=='boolean'||![t.name,t.owner,t.notes].every(x=>typeof x==='string')||!t.name.trim()||
    ![t.a,t.b,t.planA,t.planB].every(date)||t.a>t.b||t.planA>t.planB||!Array.isArray(t.items)||!t.items.every(i=>typeof i.t==='string'&&typeof i.ok==='boolean'&&(t.s!==3||i.ok))||!Array.isArray(t.deps))throw Error()
  const direct=t.budget?a.filter(y=>!y.budget):t.deps.map(id=>index.get(id))
  if(t.links&&Object.entries(t.links).some(([id,k])=>!direct.some(y=>String(y.id)===id)||!['TI','II','TT','IT'].includes(k)))throw Error()
  for(const y of direct){
   if(y.budget)throw Error()
   check(y)
   const k=t.links?.[y.id]??'TI'
   if((k[1]==='I'?t.s>0:t.s===3)&&(k[0]==='T'?y.s!==3:y.s===0))throw Error()
  }
  stack.delete(t);seen.add(t)
 }
 a.forEach(check)
 return index.size===a.length
}
// A comment only changes the selected card. The login is taken from the session.
async function addComment(req,db,user,actor){
 const body=await req.json().catch(()=>null)
 if(!body||!demandId(body.id)||!Number.isSafeInteger(body.revision)||body.revision<1||
    !Number.isSafeInteger(body.projectId)||typeof body.text!=='string'||!body.text.trim()||body.text.length>2000)
  return reply({error:'Informe um comentário de até 2.000 caracteres.'},422)
 const {id,revision,projectId}=body
 const row=await db.prepare('SELECT data FROM works WHERE id=? AND revision=?').bind(id,revision).first()
 if(!row)return reply({error:'A demanda mudou. Copie o texto, reabra o cartão e tente novamente.'},409)
 const work=JSON.parse(row.data)
 if(work.archivedAt)return reply({error:'Demandas arquivadas estão disponíveis para consulta.'},403)
 const project=work.list.find(t=>t.id===projectId)
 if(!project)return reply({error:'Projeto/atividade não encontrado.'},404)
 const created=Date.now()
 const comment={id:crypto.randomUUID(),text:body.text.trim(),author:actor,created}
 project.comments=[...(project.comments||[]),comment]
 const data=JSON.stringify(work)
 if(exceedsLimit(data))return reply({error:'A demanda atingiu o limite de armazenamento.'},413)
 const stmt=db.prepare('UPDATE works SET data=?,revision=revision+1,author=?,updated=? WHERE id=? AND revision=?')
  .bind(data,user,created,id,revision)
 const result=await recordEvent(db,stmt,actor,'Comentário no cartão',work.name+' · '+project.name,created)
 if(!result.meta.changes)return reply({error:'A demanda mudou. Copie o texto, reabra o cartão e tente novamente.'},409)
 return reply({comment,revision:revision+1,author:user,updated:created},201)
}
// Original creators of older demands are recorded in the creation audit event.
const creationEvents=`SELECT json_extract(d.data,'$.id') AS id, a.actor
 FROM activity a JOIN activity_details d ON d.event=a.id AND d.side=1
 WHERE a.action='Nova demanda · v1'`
const mayEditDemand=(creator,participants,actor,admin,viewer)=>!viewer&&(admin||creator===actor||participants.includes(actor))
export async function serve(req,db,user,actor=user,admin=false,root=actor,viewer=false){
 if(!user)return reply({error:'Entre com a conta autorizada para acessar a equipe.'},401)
 const url=new URL(req.url)
 if(req.method==='GET'&&url.searchParams.has('activity')){
  return reply(await events(db,Number(url.searchParams.get('before'))||0,admin))
 }
 if(req.method==='GET'){
  const meta=await db.prepare('SELECT id,revision,author,updated FROM works ORDER BY rowid').all()
  const version=meta.results.map(r=>r.id+':'+r.revision).join(',')
  if(url.searchParams.get('v')===version)return reply({version,user})
  const records=await db.prepare('SELECT * FROM works ORDER BY rowid').all()
  const works=records.results.map(({data,...row})=>({...JSON.parse(data),...row}))
  const legacy=new Map()
  if(!admin&&!viewer&&works.some(work=>work.createdBy===undefined)){
   const {results}=await db.prepare(creationEvents+' ORDER BY a.id').all()
   for(const {id,actor} of results)legacy.set(id,actor)
  }
  for(const work of works){
   const creator=work.createdBy===undefined?legacy.get(work.id):work.createdBy
   work.canEditDemand=mayEditDemand(creator,work.participants||[],actor,admin,viewer)
   delete work.createdBy
  }
  return reply({user,version:works.map(r=>r.id+':'+r.revision).join(','),works})
 }
 if(req.method!=='POST'||req.headers.get('x-flow')!=='1'||req.headers.get('content-type')!=='application/json'||req.headers.get('sec-fetch-site')==='cross-site')return reply({},403)
 if(url.searchParams.has('comment'))return addComment(req,db,user,actor)
 let id,revision,data,action,participants,color
 try{
  const o=await req.json()
  id=o.id;revision=o.revision;action=o.action
  if(viewer&&action!=='archiveWork')return reply({error:'Seu perfil permite apenas consulta e arquivamento de demandas concluídas.'},403)
  const workAction=['deleteWork','archiveWork','restoreWork'].includes(action)
  if(action&&!workAction)throw Error()
  if(!demandId(id)||!Number.isSafeInteger(revision)||revision<0||(workAction?revision===0:!valid(o)))throw Error()
  if(action==='deleteWork'&&!admin)return reply({error:'Apenas administradores podem excluir demandas.'},403)
  if(!workAction&&o.participants!==undefined){
   if(!Array.isArray(o.participants)||o.participants.length>1000||
      !o.participants.every(login=>typeof login==='string'&&login.trim()&&login.length<=254))
    return reply({error:'Confira os participantes selecionados.'},422)
   participants=[...new Set(o.participants.map(login=>login.trim().toLowerCase()))].sort()
  }
  color=o.color
  if(!workAction&&color!==undefined&&(typeof color!=='string'||!/^(#[0-9a-f]{6})?$/i.test(color)))
   return reply({error:'Confira a cor da demanda.'},422)
  data=JSON.stringify({name:o.name,list:o.list,demo:o.demo===undefined?undefined:!!o.demo})
  if(exceedsLimit(data))return reply({error:'A demanda excede 1,5 MB. Reduza o tamanho das observações.'},413)
 }catch{return reply({error:'Dados inconsistentes. Confira as datas, dependências e situações.'},422)}
 const row=revision?await db.prepare('SELECT data FROM works WHERE id=? AND revision=?').bind(id,revision).first():null
 if(revision&&!row)return reply({error:'Versão mais recente disponível.'},409)
 const old=row?JSON.parse(row.data):null
 if(action==='deleteWork'){
  const stmt=db.prepare('DELETE FROM works WHERE id=? AND revision=?').bind(id,revision)
  const result=await record(db,stmt,actor,'Exclusão da demanda',old.name,Date.now(),{...old,id,revision},null)
  if(!result.meta.changes)return reply({error:'A demanda mudou. Atualize e confirme novamente.'},409)
  return reply({deleted:true})
 }
 if(action==='archiveWork'||action==='restoreWork'){
  const archive=action==='archiveWork'
  if(archive===!!old.archivedAt)return reply({error:'A demanda já está nesta situação.'},409)
  if(archive&&(!old.list.length||old.list.some(project=>project.s!==3)))
   return reply({error:'Conclua todos os projetos/atividades antes de arquivar a demanda.'},422)
  const updated=Date.now()
  const archivedAt=archive?updated:null
  const stmt=db.prepare('UPDATE works SET data=?,revision=revision+1,author=?,updated=? WHERE id=? AND revision=?')
   .bind(JSON.stringify({...old,archivedAt}),user,updated,id,revision)
  const label=archive?'Arquivamento de demanda':'Reabertura de demanda'
  const result=await record(db,stmt,actor,label,old.name,updated,
   {name:old.name,archived:!!old.archivedAt},{name:old.name,archived:archive})
  if(!result.meta.changes)return reply({error:'A demanda mudou. Atualize e tente novamente.'},409)
  return reply({archivedAt,revision:revision+1,author:user,updated})
 }
 if(old?.archivedAt)return reply({error:'Reabra a demanda arquivada para editar os projetos/atividades.'},403)
 const next=JSON.parse(data)
 if(!old)next.createdBy=actor
 else if(old.createdBy!==undefined)next.createdBy=old.createdBy
 else{
  const entry=await db.prepare(creationEvents+" AND json_extract(d.data,'$.id')=? ORDER BY a.id DESC LIMIT 1").bind(id).first()
  next.createdBy=entry?.actor??null
 }
 next.demo=next.demo??!!old?.demo
 const previous=old?.participants||[]
 next.participants=participants??previous
 next.color=color??old?.color??''
 const metadataChanged=old&&(next.name!==old.name||next.color!==(old.color||'')||next.demo!==!!old.demo||
  next.participants.length!==previous.length||next.participants.some(login=>!previous.includes(login)))
 if(metadataChanged&&!mayEditDemand(next.createdBy,previous,actor,admin,viewer))
  return reply({error:'Somente o criador, os participantes com perfil de colaborador e os administradores podem editar o cadastro.'},403)
 const oldProjects=new Map(old?.list.map(t=>[t.id,t]))
 const rosterNeeded=next.list.some(t=>t.ownerLogin&&t.ownerLogin!==oldProjects.get(t.id)?.ownerLogin)
 const active=new Set(rosterNeeded? (await activePeople(db,root)).map(p=>p.login):[])
 const added=next.participants.filter(login=>!previous.includes(login)&&login!==root)
 if(added.length){
  const roster=await db.prepare("SELECT login FROM members WHERE active=1 AND role IN ('admin','editor','viewer')").all()
  const active=new Set(roster.results.map(({login})=>login))
  if(added.some(login=>!active.has(login)))return reply({error:'Um participante não faz mais parte da equipe ativa. Confira a seleção.'},422)
 }
 for(const project of next.list){
  delete project.comments
  const prior=oldProjects.get(project.id)
  if(project.ownerLogin===undefined&&project.owner===prior?.owner)project.ownerLogin=prior.ownerLogin
  if(project.ownerLogin&&project.ownerLogin!==prior?.ownerLogin&&!active.has(project.ownerLogin))
   return reply({error:'Selecione um responsável cadastrado e ativo.'},422)
  if(project.ownerLogin!==undefined&&project.ownerLogin!==null&&typeof project.ownerLogin!=='string')
   return reply({error:'Responsável inválido.'},422)
  const comments=prior?.comments
  if(comments?.length)project.comments=comments
 }
 data=JSON.stringify(next)
 if(exceedsLimit(data))return reply({error:'A demanda excede 1,5 MB. Reduza o tamanho das observações.'},413)
 const delta=changes(id,revision,old,next)
 if(!admin&&old?.list.some(t=>t.budget&&next.list.some(y=>y.id===t.id&&!y.budget)))
  return reply({error:'Exclua o orçamento para retirar essa etapa do cronograma.'},403)
 const updated=Date.now()
 const stmt=revision===0?
  db.prepare('INSERT INTO works (id,revision,data,author,updated) VALUES (?,1,?,?,?) ON CONFLICT(id) DO NOTHING').bind(id,data,user,updated):
  db.prepare('UPDATE works SET data=?,revision=revision+1,author=?,updated=? WHERE id=? AND revision=?').bind(data,user,updated,id,revision)
 const result=await record(db,stmt,actor,delta.label,delta.target,updated,delta.before,delta.after)
 if(result.meta.changes!==1)return reply({error:'Versão mais recente disponível.'},409)
 const canEditDemand=mayEditDemand(next.createdBy,next.participants,actor,admin,viewer)
 return reply({revision:revision+1,author:user,updated,participants:next.participants,color:next.color,canEditDemand})
}
