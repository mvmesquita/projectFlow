export const messageReadsSchema = `CREATE TABLE IF NOT EXISTS message_reads (
 login TEXT NOT NULL, comment_id TEXT NOT NULL, PRIMARY KEY(login,comment_id)
)`

export async function activePeople(db,root){
 const {results}=await db.prepare(`SELECT name,sector,login FROM owner_profiles WHERE login=?
  UNION ALL SELECT name,sector,login FROM members WHERE active=1 AND login<>? AND role IN ('admin','editor','viewer')
  ORDER BY name COLLATE NOCASE`).bind(root,root).all()
 if(!results.some(person=>person.login===root))results.push({name:'',sector:'',login:root})
 return results
}
const normalized=value=>value.trim().toLowerCase()
export function responsibleAliases(people,login){
 const name=normalized(people.find(person=>person.login===login)?.name||'')
 const shared=people.some(person=>person.login!==login&&(normalized(person.name)===name||person.login===name))
 return name&&!shared&&name!==login?[login,name]:[login]
}
export function isResponsible(project,login,aliases){
 return project.ownerLogin?project.ownerLogin===login:aliases.includes(normalized(project.owner))
}
export async function readMessage(req,db,login,root){
 const body=await req.json().catch(()=>null)
 if(!body||typeof body.id!=='string'||!Number.isSafeInteger(body.projectId)||
    typeof body.commentId!=='string'||!/^[a-f0-9-]{36}$/.test(body.commentId))
  return {status:422,result:{error:'Mensagem inválida.'}}
 const row=await db.prepare('SELECT data FROM works WHERE id=?').bind(body.id).first()
 const work=row&&JSON.parse(row.data)
 const project=work?.list.find(project=>project.id===body.projectId)
 const comment=project?.comments?.find(comment=>comment.id===body.commentId)
 const unavailable={status:404,result:{error:'Mensagem indisponível para sua conta.'}}
 if(!comment||comment.author===login)return unavailable
 if(!work.participants?.includes(login)){
  const aliases=responsibleAliases(await activePeople(db,root),login)
  if(!isResponsible(project,login,aliases))return unavailable
 }
 await db.prepare('INSERT OR IGNORE INTO message_reads (login,comment_id) VALUES (?,?)').bind(login,comment.id).run()
 return {status:200,result:{read:comment.id}}
}
