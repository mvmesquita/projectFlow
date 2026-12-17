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

const statuses=['A iniciar','Em elaboração','Em revisão','Concluído']
const different=(a,b)=>JSON.stringify(a)!==JSON.stringify(b)

function stageActions(before,after){
 const items=new Map()
 for(const [side,list] of [before,after].entries()){
  for(const item of list){
   if(!items.has(item.t))items.set(item.t,[[0,0],[0,0]])
   items.get(item.t)[side][Number(item.ok)]++
  }
 }
 const actions=['inclusão de etapas','exclusão de etapas','conclusão de etapas','reabertura de etapas']
 const totals=actions.map(()=>({count:0,names:[]}))
 for(const [name,[[oldOpen,oldDone],[newOpen,newDone]]] of items){
  const delta=newOpen+newDone-oldOpen-oldDone
  const counts=[delta,-delta,Math.min(oldOpen-newOpen,newDone-oldDone),Math.min(oldDone-newDone,newOpen-oldOpen)]
  counts.forEach((count,index)=>{
   if(count<=0)return
   totals[index].count+=count
   if(totals[index].names.length<3)totals[index].names.push(name.slice(0,85))
  })
 }
 return totals.flatMap(({count,names},index)=>count?[[actions[index],count+' · '+names.join(', ')+(count>names.length?'…':'')]]:[])
}

function projectActions(before,after){
 if(!before)return [['inclusão de projeto/atividade']]
 if(!after)return [['exclusão de projeto/atividade']]
 const actions=[]
 if(before.s!==after.s)actions.push(['mudança de situação',statuses[before.s]+' → '+statuses[after.s]])
 if(before.name!==after.name)actions.push(['alteração de nome',before.name.slice(0,100)+' → '+after.name.slice(0,100)])
 if(before.owner!==after.owner||before.ownerLogin!==after.ownerLogin)actions.push(['alteração de responsável',(before.owner||'Sem responsável').slice(0,80)+' → '+(after.owner||'Sem responsável').slice(0,80)])
 if(['planA','planB','a','b'].some(key=>before[key]!==after[key])){
  const br=value=>value.split('-').reverse().join('/')
  actions.push(['alteração de datas',br(before.a)+'–'+br(before.b)+' → '+br(after.a)+'–'+br(after.b)])
 }
 if(different(before.deps,after.deps)||different(before.links,after.links))actions.push(['alteração de dependências'])
 if(before.autoDates!==after.autoDates)actions.push(['alteração do modo de agendamento'])
 if(before.color!==after.color)actions.push(['alteração da cor do cartão'])
 if(before.notes!==after.notes)actions.push(['alteração de observações'])
 if(['type','standard','custom','detail','budget'].some(key=>different(before[key],after[key])))
  actions.push(['alteração da classificação'])
 if(different(before.items,after.items)){
  const stages=stageActions(before.items,after.items)
  actions.push(...(stages.length?stages:[['alteração das etapas']]))
 }
 return actions
}

// Store only changed projects, keeping both sides separately within D1 row limits.
export function changes(id,revision,old,next){
 const prior=new Map((old?.list||[]).map(t=>[t.id,t]))
 const current=new Map(next.list.map(t=>[t.id,t]))
 const deleted=[...prior.values()].filter(t=>!current.has(t.id))
 const changed=new Set([...prior.keys(),...current.keys()].filter(k=>
  JSON.stringify(prior.get(k))!==JSON.stringify(current.get(k))))
 const previous=old?.participants||[], participants=next.participants||[]
 const added=participants.filter(login=>!previous.includes(login))
 const removed=previous.filter(login=>!participants.includes(login))
 const snapshot=(o,v)=>o?{id,revision:v,name:o.name,demo:o.demo,...(old?.color!==next.color&&(old?.color||next.color)?{color:o.color||''}:{}),...(added.length||removed.length?{participants:o.participants||[]}:{}),order:o.list.map(t=>t.id),list:o.list.filter(t=>changed.has(t.id))}:null
 const sameProjects=prior.size===current.size&&!deleted.length
 const reordered=sameProjects&&old&&old.list.some((t,i)=>t.id!==next.list[i].id)
 if(!old)return {deleted,label:'Nova demanda · v1',target:next.name+(added.length?'\nParticipantes indicados: '+added.length:''),before:null,after:snapshot(next,1)}
 const labels=new Set()
 const rows=[]
 if(old.name!==next.name){
  labels.add('renomeação da demanda')
  rows.push(old.name.slice(0,100)+' → '+next.name.slice(0,100))
 }
 if(added.length||removed.length){
  labels.add('alteração de participantes')
  if(added.length)rows.push('Participantes adicionados: '+added.length)
  if(removed.length)rows.push('Participantes removidos: '+removed.length)
 }
 if((old.color||'')!==(next.color||''))labels.add('alteração da cor da demanda')
 if(reordered){
  labels.add('reordenação no Kanban')
  const positions=new Map(old.list.map((project,i)=>[project.id,i+1]))
  for(const [i,project] of next.list.entries()){
   const previous=positions.get(project.id)
   if(previous!==i+1)rows.push(project.name.slice(0,120)+' · posição '+previous+' → '+(i+1))
  }
 }
 for(const id of changed){
  const before=prior.get(id),after=current.get(id)
  const actions=projectActions(before,after)
  if(!actions.length)continue
  for(const [label] of actions)labels.add(label)
  const description=actions.map(([label,value])=>value?label+' ('+value+')':label).join(', ')
  rows.push((after||before).name.slice(0,120)+' · '+description)
 }
 const summary=[...labels].join(' · ')||'gravação da demanda'
 const label=summary[0].toUpperCase()+summary.slice(1)
 const more=rows.length>8?'\nMais '+(rows.length-8)+' itens alterados.':''
 const target=[next.name,...rows.slice(0,8)].join('\n')+more
 return {deleted,label:label+' · v'+(revision+1),target,before:snapshot(old,revision),after:snapshot(next,revision+1)}
}
