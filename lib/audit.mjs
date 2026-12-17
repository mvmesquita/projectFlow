export const profileSchema = `CREATE TABLE IF NOT EXISTS owner_profiles (
 login TEXT PRIMARY KEY, name TEXT NOT NULL, sector TEXT NOT NULL,
 created INTEGER NOT NULL, revision INTEGER NOT NULL DEFAULT 1
)`

export const auditSchema = `CREATE TABLE IF NOT EXISTS activity_details (
 event INTEGER NOT NULL, side INTEGER NOT NULL, data TEXT NOT NULL,
 PRIMARY KEY(event,side)
)`

// All statements run in one transaction. A failed revision check writes no history.
function eventStatement(db,actor,action,target,now){
 return db.prepare('INSERT INTO activity (actor,action,target,created) SELECT ?,?,?,? WHERE changes()=1').bind(actor,action,target,now)
}
export async function recordEvent(db,stmt,actor,action,target,now){
 return (await db.batch([stmt,eventStatement(db,actor,action,target,now)]))[0]
}
export async function record(db,stmt,actor,action,target,now,before,after){
 const log=eventStatement(db,actor,action,target,now)
 const details=[before,after].map((value,side)=>db.prepare(
  'INSERT INTO activity_details(event,side,data) SELECT (SELECT MAX(id) FROM activity),?,? WHERE changes()=1'
 ).bind(side,JSON.stringify(value)))
 return (await db.batch([stmt,log,...details]))[0]
}

export async function events(db,cursor=0,admin=true){
 const rows=await db.prepare(`SELECT a.*, EXISTS(SELECT 1 FROM activity_details d WHERE d.event=a.id) AS detailed
 FROM activity a WHERE a.id<? ORDER BY a.id DESC LIMIT 101`).bind(cursor||Number.MAX_SAFE_INTEGER).all()
 const page=rows.results.slice(0,100)
 return {
  events:admin?page:page.map(({target,detailed,...event})=>({
   ...event,target:target.includes('@')&&/^(Cadastro|Edição|Reativação|Suspensão|Remoção de acesso|Perfil do proprietário)/.test(event.action)?'Cadastro de usuário':target
  })),
  more:rows.results.length>100
 }
}

export async function details(db,id){
 const rows=await db.prepare('SELECT data FROM activity_details WHERE event=? ORDER BY side').bind(id).all()
 return rows.results.map(r=>JSON.parse(r.data))
}

// Store only changed projects, keeping both sides separately within D1 row limits.
export function changes(id,revision,old,next){
 const prior=new Map((old?.list||[]).map(t=>[t.id,t]))
 const current=new Map(next.list.map(t=>[t.id,t]))
 const deleted=[...prior.values()].filter(t=>!current.has(t.id))
 const changed=new Set([...prior.keys(),...current.keys()].filter(k=>
  JSON.stringify(prior.get(k))!==JSON.stringify(current.get(k))))
 const snapshot=(o,v)=>o?{id,revision:v,name:o.name,demo:o.demo,order:o.list.map(t=>t.id),list:o.list.filter(t=>changed.has(t.id))}:null
 const sameProjects=prior.size===current.size&&!deleted.length
 const reordered=sameProjects&&old&&old.list.some((t,i)=>t.id!==next.list[i].id)
 const label=deleted.length?'Exclusão de projeto/atividade · '+deleted.map(t=>t.name).join(', ').slice(0,180):
  (!old?'Nova demanda':current.size>prior.size?'Inclusão de projeto/atividade':reordered&&changed.size===0?'Reordenação no Kanban':'Atualização da demanda')
 return {deleted,label:label+' · v'+(revision+1),before:snapshot(old,revision),after:snapshot(next,revision+1)}
}
