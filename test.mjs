import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {team} from './lib/team.mjs'
import {changes} from './lib/audit.mjs'
import {open} from './lib/sqlite.mjs'
import vm from 'node:vm'
const js=readFileSync(new URL('./project.html',import.meta.url),'utf8').split('<script>')[1].split('</script>')[0]
const {merge,demo,schedule,task}=vm.runInNewContext(js.slice(0,js.indexOf("$('#works').innerHTML"))+js.slice(js.indexOf('const disciplines='),js.indexOf('function projectFields'))+js.slice(js.indexOf('const same='),js.indexOf('async function api'))+';({merge,demo,schedule,task})',{structuredClone})
test('Acesso, gravações concorrentes, revisão, pendências e revogação',async()=>{
 const db=open(':memory:')
 const api=(login,data,path='works')=>team(new Request('https://example.org/api/'+path,data?{method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(data)}:{}),db,login?{login,name:login}:null,'1','github')
 assert.equal((await api(null)).status,401)
 assert.equal((await api('2')).status,403)
 assert.equal((await api('1',{account:'2',action:'add'},'team')).status,200)
 assert.equal((await api('2',null,'team')).status,403)
 schedule(demo.list)
 const o={...demo,id:'demo',revision:0}
 assert.equal((await api('1',o)).status,200)
 const read=async user=>(await (await api(user)).json()).works[0]
 const a=await read('1'),b=await read('2'),base=structuredClone(a)
 a.list.push(task(9,'A','',0,0,7,[],[],8))
 b.list.push(task(9,'B','',0,1,8,[],[],8))
 schedule(a.list);schedule(b.list)
 const results=await Promise.all([api('1',a),api('2',b)])
 assert.deepEqual(results.map(x=>x.status).sort(),[200,409])
 let remote=await read('2')
 let c=merge(base,results[0].ok?b:a,remote)
 assert.equal((await api('2',c)).status,200)
 let v=await read('1');assert.equal(v.list.length,11);assert.equal(new Set(v.list.map(x=>x.id)).size,11)
 const l=structuredClone(v),r=structuredClone(v)
 l.list[0].items.push({t:'Um',ok:true});r.list[0].items.push({t:'Dois',ok:true})
 assert.equal(merge(v,l,r).list[0].items.length,2)
 l.list[0].name='A';r.list[0].name='B';assert.throws(()=>merge(v,l,r))
 assert.equal((await api('1',{action:'remove',account:'2',revision:1},'team')).status,200)
 assert.equal((await api('2',c)).status,403)
 db.close()
})
test('Administração privada, proteção do proprietário e controle de perfis',async()=>{
 const db=open(':memory:')
 const api=(email,body,path='team')=>team(new Request('https://example.org/api/'+path,body?{method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(body)}:{}),db,{login:email+'@example.org',name:email},'root@example.org')
 const manage=(actor,action,who,revision,role)=>api(actor,{action,account:who+'@example.org',revision,role})
 assert.equal((await manage('root','add','reader',0,'viewer')).status,200)
 assert.equal((await manage('root','add','reader',0,'admin')).status,409)
 assert.equal((await api('reader',{},'works')).status,403)
 assert.equal((await api('reader')).status,403)
 assert.equal((await (await api('reader',null,'works')).json()).role,'viewer')
 assert.equal((await manage('root','add','manager',0,'admin')).status,200)
 assert.equal((await manage('manager','add','tester',0,'admin')).status,403)
 assert.equal((await manage('manager','remove','root',1)).status,403)
 assert.equal((await manage('root','suspend','root',1)).status,403)
 assert.equal((await manage('manager','suspend','reader',1)).status,200)
 assert.equal((await api('reader',null,'works')).status,403)
 assert.equal((await manage('manager','activate','reader',1)).status,409)
 assert.equal((await manage('manager','activate','reader',2)).status,200)
 assert.equal((await manage('manager','update','reader',3,'editor')).status,200)
 schedule(demo.list)
 const o={...demo,id:'demo',revision:0}
 assert.equal((await api('reader',o,'works')).status,200)
 assert.equal((await api('reader',o,'works')).status,409)
 const panel=await (await api('root')).json()
 assert.equal(panel.events.length,6)
 assert.equal(panel.events[0].actor,'reader@example.org')
 assert.equal(panel.members.length,2)
 assert.equal((await manage('root','remove','manager',1)).status,200)
 assert.equal((await api('manager')).status,403)
 db.close()
})
import {gate} from './lib/mail.mjs'
import {randomBytes} from 'node:crypto'
test('Código por e-mail e configuração do proprietário',async()=>{
 const db=open(':memory:'),admin='admin@example.org',opts={admin,master:randomBytes(32).toString('hex'),config:{sender:admin,key:'dummy'}}
 let deliveries=[]
 const send=async(key,sender,to,code)=>deliveries.push({to,code})
 const request=(body,cookie='',path='mail')=>new Request('https://example.org/api/'+path,{method:body?'POST':'GET',headers:{cookie,'x-flow':'1','content-type':'application/json'},body:body?JSON.stringify(body):undefined})
 const call=(action,email=admin,code='',cookie='')=>gate(request({action,email,code},cookie),db,opts,send)
 const check=cookie=>gate(request(null,cookie,'works'),db,opts,send)
 assert.equal((await check('')).status,401)
 await call('send','nobody@example.org')
 assert.equal(deliveries.length,0)
 await call('send');await call('send')
 assert.equal(deliveries.length,1)
 const pin=deliveries[0].code
 assert.match(pin,/^\d{6}$/)
 const answers=await Promise.all([call('verify',admin,pin),call('verify',admin,pin)])
 assert.deepEqual(answers.map(r=>r.status).sort(),[200,400])
 const cookie=answers.find(r=>r.ok).headers.get('set-cookie').split(';')[0]
 assert.equal((await check(cookie)).login,admin)
 await call('logout',admin,'',cookie)
 assert.equal((await check(cookie)).status,401)
 await call('send')
 const next=deliveries.at(-1).code
 for(let i=0;i<5;i++)await call('verify',admin,next==='123456'?'654321':'123456')
 assert.equal((await call('verify',admin,next)).status,400)
 db.prepare('DELETE FROM mail_codes').run()
 await call('send')
 db.prepare('UPDATE mail_codes SET sent=sent-301000').run()
 assert.equal((await call('verify',admin,deliveries.at(-1).code)).status,400)
 opts.site={email:admin,id:'demo',name:'Teste'}
 const trial=()=>gate(request({action:'test',sender:admin,key:'dummycredential123'}),db,opts,send)
 assert.equal((await trial()).status,200)
 assert.equal((await check('')).login,admin)
 assert.equal((await call('activate',admin,deliveries.at(-1).code)).status,200)
 assert.equal((await check('')).status,401)
 db.prepare('DELETE FROM mail_codes').run()
 assert.equal((await call('send','different@example.org')).status,200)
 assert.equal(deliveries.at(-1).to,admin)
 assert.equal((await call('verify',admin,deliveries.at(-1).code)).status,200)
 opts.site.email='other@example.org'
 assert.equal((await trial()).status,403)
 const log=db.prepare('SELECT actor,action,target,created FROM activity ORDER BY id').all().results
 assert.equal(log.length,3)
 assert.ok(log.every(e=>e.actor===admin&&e.action==='Login realizado'&&e.target==='Acesso ao Project Flow'&&Number.isInteger(e.created)))
 db.close()
})
test('Setor, orçamento facultativo, permissões e histórico completo',async()=>{
 const db=open(':memory:')
 const call=(login,path,body)=>team(new Request('https://example.org/api/'+path,body?{method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(body)}:{}),db,{login:login+'@example.org'},'root@example.org')
 const admin=body=>call('root','team',body)
 const profile=await (await admin({action:'profile',account:'root@example.org',revision:0,sector:'GOO'})).json()
 assert.equal(profile.profile.sector,'GOO')
 const panel=await (await admin({action:'add',account:'user@example.org',sector:' GPE '})).json()
 assert.equal(panel.members[0].sector,'GPE')
 await admin({action:'add',account:'manager@example.org',role:'admin'})
 const work={id:'demo',name:'Obra',revision:0,list:[task(0,'Orçamento da obra','GOO',0,1,2,[],[],7)]}
 schedule(work.list)
 assert.equal((await call('user','works',work)).status,200)
 work.revision++
 assert.equal((await call('user','works',{...work,list:[{...work.list[0],budget:false}]})).status,403)
 assert.equal((await call('user','works',{...work,list:[]})).status,200)
 assert.equal((await call('manager','works',{...work,list:[]})).status,409)
 const log=await (await admin()).json()
 assert.equal(log.events.length,5)
 const event=log.events[0]
 assert.equal(event.actor,'user@example.org')
 const path='team?event='+event.id
 assert.equal((await call('user',path)).status,403)
 const {detail}=await (await call('root',path)).json()
 assert.equal(detail[0].list[0].name,'Orçamento da obra')
 assert.equal(detail[1].list.length,0)
 const render=vm.runInNewContext(js.slice(js.indexOf('function auditDiff'),js.indexOf('function accountAction'))+';auditDiff',{same:(x,y)=>JSON.stringify(x)===JSON.stringify(y),states:['A iniciar'],disciplines:[],br:String,E:String})
 assert.match(render(...detail),/Excluído/)
 work.revision++
 work.list=[task(1,'Estrutura','',0,1,1,[],[],1)]
 schedule(work.list)
 assert.equal((await call('user','works',work)).status,200)
 work.revision++
 for(let i=0;i<100;i++){
  work.list[0].notes='Nota '+i
  assert.equal((await call('user','works',work)).status,200)
  work.revision++
 }
 const latest=await (await admin()).json()
 assert.equal(latest.more,true)
 const older=await (await call('root','team?before='+latest.events.at(-1).id)).json()
 assert.equal(older.events.length,6)
 assert.equal(older.events[1].id,event.id)
 assert.equal((await call('user','works',{...work,list:[]})).status,200)
 db.close()
})

test('Orçamento pelo catálogo mantém vínculos, evita duplicidade e preserva o formulário',()=>{
 const L=[],fields={preset:{value:''},type:{},title:{focus(){}},detail:{},owner:{value:'',dataset:{}}}
 const rel={options:[{}],dataset:{},value:''}
 const editor={elements:{namedItem:name=>fields[name]},querySelectorAll:()=>[rel]}
 const ctx={L,E:String,$:key=>key==='#editor'?editor:{}}
 const {projectFields,bindProject,selectedProject,sectors}=vm.runInNewContext(
  js.slice(js.indexOf('const catalog='),js.indexOf('function edit('))+
  js.slice(js.indexOf('const sectors='),js.indexOf('function personForm'))+
  ';({projectFields,bindProject,selectedProject,sectors})',ctx)
 assert.deepEqual([...sectors],['GOO','GPE','GFO','GE','GME','GMA'])
 const x=task(1,'','',0,0,2,[],[],8)
 assert.match(projectFields(x),/value="budget">Orçamento da obra/)
 bindProject(x,()=>{})
 const select=v=>{fields.preset.value=v;fields.preset.onchange()}
 select('budget')
 assert.equal(fields.owner.value,'GOO')
 assert.equal(rel.value,'TI')
 assert.equal(rel.options[0].disabled,true)
 assert.equal(selectedProject(null,x).name,'Orçamento da obra')
 fields.owner.value='Equipe';fields.owner.oninput()
 rel.value='TT'
 select('Projeto elétrico')
 assert.equal(x.budget,false)
 assert.equal(rel.value,'')
 assert.equal(rel.options[0].disabled,false)
 assert.equal(fields.owner.value,'Equipe')
 select('budget')
 assert.equal(rel.value,'TT')
 assert.equal(fields.type.value,7)
 L.push(x)
 assert.match(projectFields({}),/value="budget" disabled/)
 assert.doesNotMatch(projectFields({},true),/value="budget"/)
})

test('Reordenação de cartões, exclusão da última obra e histórico compartilhado',async()=>{
 const db=open(':memory:')
 const call=(user,path,body)=>team(new Request('https://example.org/api/'+path,body?{method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(body)}:{}),db,{login:user+'@example.org'},'root@example.org')
 assert.equal((await call('root','team',{action:'add',account:'editor@example.org'})).status,200)
 const work={id:'demo',name:'Obra teste',revision:0,list:[task(1,'A','',0,1,2,[],[],1),task(2,'B','',0,1,2,[],[],1)]}
 schedule(work.list)
 assert.equal((await call('editor','works',work)).status,200)
 const code=js.slice(js.indexOf('function positionProject'),js.indexOf('function dropCard'))
 const {positionProject,columnOrderChanged}=vm.runInNewContext(code+';({positionProject,columnOrderChanged})',{states:[0,1,2,3],same:(a,b)=>JSON.stringify(a)===JSON.stringify(b)})
 const reordered=positionProject(work.list,work.list[0],0,2,true)
 assert.equal(columnOrderChanged(work.list,reordered),true)
 assert.deepEqual([...reordered.map(t=>t.id)],[2,1])
 assert.equal((await call('editor','works',{...work,revision:1,list:reordered})).status,200)
 const deletion={id:work.id,revision:2,action:'deleteWork'}
 assert.equal((await call('editor','works',deletion)).status,403)
 assert.equal((await call('root','works',{...deletion,revision:1})).status,409)
 assert.equal((await call('root','works',deletion)).status,200)
 assert.deepEqual((await (await call('editor','works')).json()).works,[])
 const {events}=await (await call('editor','works?activity=1')).json()
 assert.match(events[0].action,/Exclusão da demanda/)
 assert.match(events[1].action,/Reordenação/)
 assert.equal(events[0].detailed,undefined)
 assert.equal((await call('editor','team?event='+events[0].id)).status,403)
 const {detail}=await (await call('root','team?event='+events[0].id)).json()
 assert.deepEqual(detail[0].list.map(t=>t.id),[2,1])
 assert.equal(detail[1],null)
 db.close()
})

test('Cor do cartão, responsável opcional e sugestões a partir de contas ativas',async()=>{
 const db=open(':memory:')
 try{
  const request=(user,path,body)=>team(new Request('https://example.org/api/'+path,
   body?{method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(body)}:{}),
   db,{login:user+'@example.org'},'root@example.org')
  const add=(account,name,role)=>request('root','team',{action:'add',account:account+'@example.org',name,role,sector:'GPE'})
  assert.equal((await add('colab','Ana Lima','editor')).status,200)
  assert.equal((await add('leitor','Bruno Souza','viewer')).status,200)
  assert.equal((await add('inativo','Conta inativa','editor')).status,200)
  await request('root','team',{action:'suspend',account:'inativo@example.org',revision:1})
  const {assignees}=await (await request('colab','works?assignees=1')).json()
  assert.deepEqual(assignees,[{name:'Ana Lima',sector:'GPE'},{name:'Bruno Souza',sector:'GPE'},{name:'root@example.org',sector:''}])
  assert.equal((await request('leitor','works?assignees=1')).status,403)
  const work={id:'demo',name:'Obra teste',revision:0,list:[{...task(1,'Estrutura','',0,1,2,[],[],1),color:'#1d4ed8'}]}
  schedule(work.list)
  assert.equal((await request('colab','works',work)).status,200)
  const {works:[base]}=await (await request('colab','works')).json()
  assert.equal(base.list[0].owner,'')
  assert.equal(base.list[0].color,'#1d4ed8')
  const local=structuredClone(base),remote=structuredClone(base)
  delete local.list[0].color
  remote.list[0].owner='Nome digitado manualmente'
  const merged=merge(base,local,remote)
  assert.equal(merged.list[0].color,undefined)
  assert.equal(merged.list[0].owner,'Nome digitado manualmente')
  assert.equal((await request('colab','works',merged)).status,200)
  merged.revision++
  merged.list[0].color='azul;'
  assert.equal((await request('colab','works',merged)).status,422)
 }finally{db.close()}
})

test('Registro de projeto já concluído conserva as datas realizadas e encerra suas etapas',async()=>{
 const source=js.slice(0,js.indexOf("$('#works').innerHTML"))
 const {completed,ordinary}=vm.runInNewContext(source+`
  const project=task(10,'Projeto executado','',3,-20,-15,[11],['Conferência'],1)
  const predecessor=task(11,'Predecessor','',3,-20,-18,[],[],1)
  L=schedule([predecessor])
  ;({completed:forecast(project,undefined,true),ordinary:forecast(project,undefined)})
 `,{})
 assert.equal(completed.copy.s,3)
 assert.equal(completed.copy.a,completed.copy.planA)
 assert.equal(completed.copy.b,completed.copy.planB)
 assert.ok(completed.copy.a<ordinary.copy.a)
 assert.equal(completed.copy.items[0].ok,true)
 assert.equal(ordinary.copy.items[0].ok,false)
 const db=open(':memory:')
 try{
  const body={id:'demo',name:'Obra em andamento',revision:0,list:completed.list}
  const request=new Request('https://example.org/api/works',{method:'POST',
   headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(body)})
  assert.equal((await team(request,db,{login:'root@example.org'},'root@example.org')).status,200)
 }finally{db.close()}
})

test('Datas em branco no cadastro de projeto concluído assumem a data atual',()=>{
 const formFields=Object.fromEntries(['start','end','duration','state','alreadyCompleted'].map(name=>[name,{value:'',required:true}]))
 let toggle
 formFields.alreadyCompleted.addEventListener=(_,handler)=>{toggle=handler}
 const ui={editor:{elements:{namedItem:name=>formFields[name]},addEventListener(){}},forecast:{},startLabel:{},endLabel:{}}
 const {read,now}=vm.runInNewContext(js.slice(0,js.indexOf("$('#works').innerHTML"))+`
 L=[]
 ;({read:bindDates(task(11,'Orçamento','',0,0,7,[],[],7),undefined,[]).read,now})
 `,{document:{querySelector:key=>ui[key.slice(1)]},FormData:class{get(){return null}}})
 formFields.alreadyCompleted.checked=true
 toggle()
 assert.equal(formFields.start.required,false)
 assert.equal(formFields.end.required,false)
 assert.equal(read().planA,now)
 assert.equal(read().planB,now)
 assert.equal(formFields.duration.value,1)
 formFields.start.value='2020-01-02'
 assert.equal(read().planA,'2020-01-02')
 assert.equal(read().planB,now)
 formFields.alreadyCompleted.checked=false
 toggle()
 assert.equal(formFields.start.required,true)
 assert.equal(formFields.end.required,true)
})

test('Datas compatíveis mostram o limite de cada vínculo e combinam os predecessores',()=>{
 const {single:scenarios,combined}=vm.runInNewContext(js.slice(0,js.indexOf("$('#works').innerHTML"))+`
 const mother=task(10,'Projeto mãe','',0,2,7,[],[],1)
 const child=task(11,'Projeto vinculado','',0,0,3,[10],[],1)
 L=[mother]
 const daysAfterToday=(date)=>(Date.parse(date)-Date.parse(now))/day
 const single=Object.keys(relations).map(relation=>{
  child.links={[mother.id]:relation}
  const {copy,list}=forecast(child)
  const parent=list.find(t=>t.id===mother.id)
  return {
   start:daysAfterToday(copy.a),end:daysAfterToday(copy.b),
   conflict:conflict(copy,parent),display:dependencyDates(copy,[parent]),
   limit:br(dependencyLimit(parent,relation))
  }
 })
 const second=task(12,'Segundo predecessor','',0,4,15,[],[],2)
 L.push(second)
 child.deps.push(second.id)
 child.links={[mother.id]:'TI',[second.id]:'TT'}
 const combined=forecast(child).copy
 ;({single,combined:[daysAfterToday(combined.a),daysAfterToday(combined.b)]})
 `,{})
 assert.deepEqual(Array.from(scenarios,({start,end})=>[start,end]),[[7,10],[2,5],[4,7],[0,3]])
 for(const {conflict,display,limit} of scenarios){
  assert.equal(conflict,false)
  assert.ok(display.includes(limit))
 }
 assert.deepEqual(Array.from(combined),[12,15])
 assert.match(scenarios[0].display,/Projeto mãe · TI.*Início mínimo/)
 assert.match(scenarios[2].display,/Projeto mãe · TT.*Término mínimo/)
})

test('Datas realizadas precisam cumprir os vínculos sem serem deslocadas automaticamente',()=>{
 const result=vm.runInNewContext(js.slice(0,js.indexOf("$('#works').innerHTML"))+`
 const parent=task(10,'Arquitetura','',3,-12,-8,[],[],0)
 L=schedule([parent])
 const rejected=Object.keys(relations).map(relation=>{
  const child=task(11,'Estrutura','',3,-14,-13,[10],[],1)
  child.links={[parent.id]:relation}
  const draft=forecast(child,undefined,true).copy
  return {error:realizedDateError(draft,[parent]),preserved:draft.a===child.a&&draft.b===child.b}
 })
 const compatible=Object.keys(relations).map(relation=>{
  const day=dependencyLimit(parent,relation)
  const child={s:3,a:day,b:day,links:{[parent.id]:relation}}
  return realizedDateError(child,[parent])
 })
 ;({rejected,compatible})
 `,{})
 for(const [i,relation] of ['TI','II','TT','IT'].entries()){
  assert.match(result.rejected[i].error,new RegExp('^'+relation+' · Arquitetura'))
  assert.equal(result.rejected[i].preserved,true)
  assert.equal(result.compatible[i],'')
 }
})

test('Sugestão de datas realizadas usa todos os predecessores e conserva a duração',()=>{
 const result=vm.runInNewContext(js.slice(0,js.indexOf("$('#works').innerHTML"))+`
 const parent={id:10,a:'2026-10-01',b:'2026-10-05'}
 const other={id:11,a:'2026-10-05',b:'2026-10-09'}
 const project={s:3,links:{10:'TI',11:'TT'}}
 const predecessors=[parent,other]
 ;[
  suggestRealizedInterval(project,predecessors,'',''),
  suggestRealizedInterval(project,predecessors,'2026-10-01','2026-10-03'),
  suggestRealizedInterval(project,predecessors,'2026-10-11','2026-10-13')
 ]
 `,{})
 assert.deepEqual(JSON.parse(JSON.stringify(result)),[
  {start:'2026-10-09',end:'2026-10-09'},
  {start:'2026-10-07',end:'2026-10-09'},
  {start:'2026-10-11',end:'2026-10-13'}
 ])
})

test('Selecionar TI, II, TT ou IT preenche as datas mantendo a duração',()=>{
 const fields=Object.fromEntries(['start','end','duration','state'].map(name=>[name,{value:''}]))
 const events={}
 const ui={editor:{elements:{namedItem:name=>fields[name]},addEventListener:(name,handler)=>{events[name]=handler}},forecast:{},startLabel:{},endLabel:{}}
 const relations={}
 const editor=vm.runInNewContext(js.slice(0,js.indexOf("$('#works').innerHTML"))+`
  const predecessor=task(10,'Arquitetura','',3,-17,-12,[],[],0)
  const other=task(11,'Outro predecessor','',3,-14,-6,[],[],1)
  const project=task(12,'Estrutura','',0,4,8,[],[],1)
  L=schedule([predecessor,other])
  ;({form:bindDates(project,undefined,L),predecessor,other})
 `,{document:{querySelector:key=>ui[key.slice(1)]},
  FormData:class{get(name){return relations[name]||null}}})
 const select=(id,relation)=>{
  const name='rel'+id
  relations[name]=relation
  events.input({target:{name,value:relation,matches:()=>true}})
  const result=editor.form.read()
  assert.equal(Number(fields.duration.value),5)
  assert.equal((Date.parse(result.b)-Date.parse(result.a))/86400000,4)
  return result
 }
 assert.equal(select(10,'TI').a,editor.predecessor.b)
 assert.equal(select(10,'II').a,editor.predecessor.a)
 assert.equal(select(10,'TT').b,editor.predecessor.b)
 assert.equal(select(10,'IT').b,editor.predecessor.a)
 assert.equal(select(11,'TT').b,editor.other.b)
 const combined=select(10,'TI')
 assert.ok(combined.a>=editor.predecessor.b)
 assert.equal(combined.b,editor.other.b)
})

test('Alterar o predecessor antecipa e adia previsões automáticas em cadeia',()=>{
 const result=vm.runInNewContext(js.slice(0,js.indexOf("$('#works').innerHTML"))+`
 const parent=task(10,'Arquitetura','',0,-12,-9,[],[],0)
 const auto={...task(11,'Estrutura','',0,-9,-7,[10],[],1),autoDates:true}
 const legacy=task(12,'Instalações','',0,-7,-5,[11],[],2)
 const manual={...task(13,'Climatização','',0,-4,-2,[11],[],4),autoDates:false}
 const realized=task(14,'Levantamento','',3,-7,-6,[11],[],9)
 const projects=schedule([parent,auto,legacy,manual,realized])
 restoreAutomaticDates(projects)
 const revised=(start,end)=>{
  const list=projects.map(t=>({...t}))
  list[0].planA=date(start)
  list[0].planB=date(end)
  const result=schedule(list)
  return result.slice(1).map(t=>[t.a,t.b].map(value=>(Date.parse(value)-Date.parse(now))/day))
 }
 ;({legacyAutomatic:legacy.autoDates,early:revised(-17,-14),late:revised(-8,-5)})
 `,{})
 assert.equal(result.legacyAutomatic,true)
 assert.deepEqual(JSON.parse(JSON.stringify(result.early)),[[-14,-12],[-12,-10],[-4,-2],[-7,-6]])
 assert.deepEqual(JSON.parse(JSON.stringify(result.late)),[[-5,-3],[-3,-1],[-3,-1],[-7,-6]])
})

test('Ao editar um predecessor, a prévia e o salvamento deslocam projetos com datas manuais e realizadas',()=>{
 const result=vm.runInNewContext(js.slice(0,js.indexOf("$('#works').innerHTML"))+`
 const main=task(20,'Arquitetura','',0,-30,-25,[],[],0)
 const manual={...task(21,'Estrutura','',0,-22,-20,[20],[],1),autoDates:false}
 const downstream={...task(22,'Elétrica','',0,-19,-17,[21],[],2),autoDates:false}
 const completed=task(23,'Obra existente','',3,-19,-18,[21],[],1)
 L=schedule([main,manual,downstream,completed])
 const serialize=list=>list.filter(t=>t.id!==main.id).sort((a,b)=>a.id-b.id)
  .map(t=>[t.a,t.b].map(value=>(Date.parse(value)-Date.parse(now))/day))
 const edit=()=>({...main,planA:date(-30),planB:date(-20)})
 const proposed=forecast(edit(),main).list
 const saved=schedule([edit(),{...manual},{...downstream},{...completed}],L)
 const stable=schedule(saved.map(t=>({...t})),saved)
 const earlier=schedule([{...saved[0],planB:date(-28)},...saved.slice(1).map(t=>({...t}))],saved)
 ;({preview:serialize(proposed),saved:serialize(saved),stable:serialize(stable),earlier:serialize(earlier)})
 `,{})
 const expected=[[-17,-15],[-14,-12],[-15,-14]]
 assert.deepEqual(JSON.parse(JSON.stringify(result)),{preview:expected,saved:expected,stable:expected,earlier:[[-25,-23],[-22,-20],[-15,-14]]})
})

test('Recalcular um projeto concluído preserva a duração e rejeita datas futuras',()=>{
 const planner=js.slice(0,js.indexOf("$('#works').innerHTML"))
 const result=vm.runInNewContext(planner+`
  const predecessor=task(30,'Arquitetura','',3,-12,-8,[],[],0)
  const child={...task(31,'Estrutura','',3,-8,-6,[30],[],1),links:{30:'TI'}}
  L=schedule([predecessor,child])
  const review=end=>forecast({...predecessor,planB:date(end)},predecessor).list.find(t=>t.id===31)
  const shifted=review(-5)
  let error=''
  try{review(-1)}catch(e){error=e.message}
  ;({start:shifted.a,end:shifted.b,status:shifted.s,expected:[date(-5),date(-3)],error})
 `,{})
 assert.equal(result.status,3)
 assert.equal(result.start,result.expected[0])
 assert.equal(result.end,result.expected[1])
 assert.match(result.error,/datas realizadas de “Estrutura” depois de hoje/)
})

test('Obra só pode ser arquivada com todos os projetos concluídos e pode ser reaberta',async()=>{
 const db=open(':memory:')
 try{
  const call=(login,path,body)=>team(new Request('https://example.org/api/'+path,body?{
   method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(body)
  }:{}),db,{login:login+'@example.org'},'root@example.org')
  await call('root','team',{action:'add',account:'editor@example.org',role:'editor'})
  await call('root','team',{action:'add',account:'reader@example.org',role:'viewer'})
  const post=body=>call('editor','works',body)
  const archive=(revision)=>({id:'demo',revision,action:'archiveWork'})
  const project=task(1,'Arquitetura','',0,0,1,[],[],1)
  schedule([project])
  assert.equal((await post({id:'demo',revision:0,name:'Obra',list:[]})).status,200)
  assert.equal((await post(archive(1))).status,422)
  const work={id:'demo',revision:1,name:'Obra',list:[project]}
  assert.equal((await post(work)).status,200)
  assert.equal((await post(archive(2))).status,422)
  project.s=3
  assert.equal((await post({...work,revision:2})).status,200)
  assert.equal((await post(archive(2))).status,409)
  const r=await call('reader','works',archive(3))
  assert.equal(r.status,200)
  assert.ok((await r.json()).archivedAt)
  const {works:[archived]}=await (await call('reader','works')).json()
  assert.equal(archived.list[0].s,3)
  assert.ok(archived.archivedAt)
  assert.equal((await post({...archived,name:'Não salvar'})).status,403)
  assert.equal((await post({...archive(4),action:'restoreWork'})).status,200)
  const {works:[restored]}=await (await call('editor','works')).json()
  assert.equal(restored.archivedAt,null)
  assert.equal(restored.name,'Obra')
  const {events}=await (await call('root','team')).json()
  assert.deepEqual(events.slice(0,2).map(event=>event.action),['Reabertura de demanda','Arquivamento de demanda'])
  assert.deepEqual(events.slice(0,2).map(event=>event.actor),['editor@example.org','reader@example.org'])
 }finally{db.close()}
})

test('Catálogo ampliado apresenta atividades e aceita as sete novas categorias no servidor',async()=>{
 const source=js.slice(js.indexOf('const disciplines='),js.indexOf('function edit('))
 const {standards,html}=vm.runInNewContext(source+`
 ;({standards:[...standards],html:projectFields({name:''},false)})
 `,{types:[],tones:[],L:[],E:String})
 assert.equal(standards.filter(([,type])=>type>=14).length,42)
 assert.match(html,/Outro projeto ou atividade/)
 assert.match(html,/Orçamento da obra/)
 const examples=new Map(standards)
 assert.equal(examples.get('Elaboração de despacho'),15)
 assert.equal(examples.get('Gestão de contrato'),19)
 assert.equal(examples.get('Homologação de sistema'),20)
 const db=open(':memory:')
 try{
  const work={id:'demo',name:'Demanda de teste',revision:0,list:[14,15,16,17,18,19,20].map((type,id)=>
   task(id,standards.find(([,candidate])=>type===candidate)[0],'',0,0,1,[],[],type))}
  schedule(work.list)
  const makeRequest=()=>new Request('https://example.org/api/works',{
   method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(work)
  })
  assert.equal((await team(makeRequest(),db,{login:'root@example.org'},'root@example.org')).status,200)
  const record=db.prepare("SELECT data FROM works WHERE id='demo'").first()
  assert.deepEqual(JSON.parse(record.data).list.map(project=>project.type),[14,15,16,17,18,19,20])
 }finally{db.close()}
})

test('Comentários ficam no cartão com o autor autenticado e sobrevivem a edições',async()=>{
 const db=open(':memory:')
 try{
  const owner='root@example.org',viewer='leitor@example.org'
  const call=(login,path,body)=>team(new Request('https://example.org/api/'+path,body?{
   method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(body)
  }:{}),db,login&&{login},owner)
  assert.equal((await call(owner,'team',{action:'add',account:viewer,role:'viewer'})).status,200)
  const project=task(0,'Atividade','',3,-4,-1,[],[],15)
  schedule([project])
  const work={id:'demo',revision:0,name:'Demanda',list:[project]}
  assert.equal((await call(owner,'works',work)).status,200)
  const body={id:'demo',revision:1,projectId:0,text:' Conferido pela equipe. ',author:owner}
  assert.equal((await call(null,'works?comment=1',body)).status,401)
  const posted=await call(viewer,'works?comment=1',body)
  assert.equal(posted.status,201)
  const {comment}=await posted.json()
  assert.equal(comment.author,viewer)
  assert.equal(comment.text,'Conferido pela equipe.')
  assert.equal((await call(viewer,'works?comment=1',body)).status,409)
  assert.equal((await call(viewer,'works',{...work,revision:2})).status,403)
  project.comments=[{author:owner,text:'substituição'}]
  assert.equal((await call(owner,'works',{...work,revision:2})).status,200)
  const {works:[saved]}=await (await call(viewer,'works')).json()
  assert.deepEqual(saved.list[0].comments,[comment])
  assert.equal((await call(owner,'works',{id:'demo',revision:3,action:'archiveWork'})).status,200)
  assert.equal((await call(viewer,'works?comment=1',{...body,revision:4})).status,403)
  const {events}=await (await call(owner,'team')).json()
  assert.equal(events.filter(e=>e.action==='Comentário no cartão'&&e.actor===viewer).length,1)
 }finally{db.close()}
})

test('Histórico descreve as operações e os cartões afetados em cada gravação',()=>{
 const prior=task(0,'Vistoria','Ana',0,-4,-1,[],['Conferir planta'],16)
 const unchanged=task(1,'Laudo','',0,1,3,[],[],16)
 schedule([prior,unchanged])
 const old={name:'Inspeção',list:[prior,unchanged]}
 const updated={...prior,s:1,owner:'Bruno',a:prior.b,items:[{t:'Conferir planta',ok:true}]}
 const result=changes('demo',1,old,{name:'Inspeção predial',list:[unchanged,updated]})
 assert.match(result.label,/Renomeação da demanda/)
 assert.match(result.label,/reordenação no Kanban/)
 assert.match(result.label,/mudança de situação/)
 assert.match(result.label,/alteração de datas/)
 assert.match(result.target,/Vistoria · posição 1 → 2/)
 assert.match(result.target,/A iniciar → Em elaboração/)
 assert.match(result.target,/alteração de responsável \(Ana → Bruno\)/)
 assert.match(result.target,/conclusão de etapas \(1 · Conferir planta\)/)
 assert.equal(result.before.list[0].owner,'Ana')
 assert.equal(result.after.list[0].owner,'Bruno')
})

test('Participantes da demanda são persistidos, auditados e preservados no arquivamento',async()=>{
 const db=open(':memory:')
 const root='root@example.org', editor='editor@example.org', reader='reader@example.org'
 const api=async (login,path='works',body)=>{
  const request=new Request('https://example.org/api/'+path,body?{
   method:'POST', headers:{'x-flow':'1','content-type':'application/json'}, body:JSON.stringify(body)
  }:{})
  const result=await team(request,db,{login,name:'Mesmo nome'},root)
  return {status:result.status,...await result.json()}
 }
 assert.equal((await api(root,'team',{action:'add',account:editor,sector:'GPE'})).status,200)
 assert.equal((await api(root,'team',{action:'add',account:reader,role:'viewer'})).status,200)
 const directory=await api(editor,'works?participants=1')
 assert.equal(directory.participants.find(p=>p.login===editor).sector,'GPE')
 assert.deepEqual(directory.participants.map(p=>p.login).sort(),[editor,reader,root])
 assert.equal((await api(reader,'works?participants=1')).status,403)
 const id=crypto.randomUUID()
 const work={id,name:'Demanda',revision:0,list:schedule([task(1,'Etapa','',3,-7,-3,[],[],8)])}
 assert.equal((await api(editor,'works',{...work,participants:['desconhecido@example.org']})).status,422)
 assert.equal((await api(editor,'works',{...work,participants:[editor.toUpperCase(),reader,editor]})).status,200)
 const read=async()=> (await api(editor)).works[0]
 let saved=await read()
 assert.deepEqual(saved.participants,[editor,reader])
 assert.equal((await api(reader)).login,reader)
 const {participants,...olderClient}=saved
 assert.equal((await api(editor,'works',{...olderClient,name:'Demanda revisada'})).status,200)
 saved=await read()
 assert.deepEqual(saved.participants,[editor,reader])
 assert.equal((await api(root,'team',{action:'suspend',account:reader,revision:1})).status,200)
 assert.equal((await api(editor,'works',{...saved,participants:[root,editor,reader]})).status,200)
 saved=await read()
 const history=await api(root,'works?activity=1')
 assert.match(history.events[0].action,/Alteração de participantes/)
 const detail=await api(root,'team?event='+history.events[0].id)
 assert.deepEqual(detail.detail.map(o=>o.participants),[[editor,reader],[editor,reader,root]])
 assert.equal((await api(editor,'works',{id,revision:saved.revision,action:'archiveWork'})).status,200)
 saved=await read()
 assert.ok(saved.archivedAt)
 assert.deepEqual(saved.participants,[editor,reader,root])
 db.close()
})

test('Minhas demandas abre em cartões e cada cartão entra no Kanban',async()=>{
 const works=[
  {id:'active',name:'Ativa minha',color:'#9333ea',participants:['minha'],list:[]},
  {id:'archive',name:'Arquivo meu',participants:['minha'],archivedAt:1,list:[{id:42,name:'Projeto concluído',owner:'Mesmo nome',ownerLogin:'minha',s:3,items:[],comments:[{id:'a',author:'equipe',text:'Revisar planilha',created:1}]},
   {id:43,name:'Outro projeto da demanda',owner:'outra',s:3,items:[],comments:[
    {id:'b',author:'equipe',text:'Mensagem geral',created:2},
    {id:'c',author:'minha',text:'Comentário da conta',created:3}
   ]}]},

  {id:'other',name:'Outra conta',participants:['outra'],list:[{id:11,owner:'outra',comments:[{id:'d',author:'equipe',text:'Comentário de outra demanda',created:4}]}]},
  {id:'old',name:'Demanda antiga',list:[]}
 ]
 let role='viewer'
 const nodes=new Map()
 function $(selector){
  if(!nodes.has(selector))nodes.set(selector,{
   innerHTML:'',value:'',open:false,hidden:false,
   classList:{toggle(){}},setAttribute(){},removeAttribute(){},close(){},focus(){},replaceChildren(){}
  })
  return nodes.get(selector)
 }
 const {refresh,selectWork,openMyWorks,setGantt,openId}=vm.runInNewContext(
  'let db={i:-1,works:[]},w,L,view=0,owner="",filter="",version=null,snapshot,fetching=false,generation=0,'+
  'isAdmin=false,readOnly=false,currentLogin="",disconnected=false,focusId,homePage="mine",responsibleAliases=[],readMessages=new Set();'+
  js.slice(js.indexOf('function reset(){'),js.indexOf("$('#works').innerHTML"))+
  js.slice(js.indexOf('function draw(){'),js.indexOf('const cardColors='))+
  js.slice(js.indexOf('function selectWork'),js.indexOf('async function changeArchive'))+
  js.slice(js.indexOf('function adopt'),js.indexOf('function localValue'))+
  js.slice(js.indexOf('async function refresh(force'),js.indexOf('async function writeWork'))+
  ';({refresh,selectWork,openMyWorks,setGantt:()=>{view=1},openId:()=>w?.id})',
  {$,structuredClone,I:()=>'',E:s=>s,states:['A iniciar','Em elaboração','Em revisão','Concluído'],
   icons:[],colors:[],restoreAutomaticDates:()=>{},schedule:list=>list,
   pending:()=>[],card:project=>project.name,statusText:()=>{},idle:()=>true,
   localValue:key=>key==='flowSelection'?'other':null,document:{body:{classList:{toggle(){}}}},
   when:()=> 'Agora', gantt:()=> 'Outro modo', same:(a,b)=>JSON.stringify(a)===JSON.stringify(b), cardColor:value=>value,
   api:async()=>({login:'minha',user:'Conta pessoal',role,admin:role==='admin',works,version:'test'})}
 )
 await refresh(true)
 assert.match($('#top').innerHTML,/Minhas demandas/)
 assert.match($('#content').innerHTML,/Ativas.*demand-card.*selectWork\(0\).*Ativa minha.*Arquivadas.*demand-card.*selectWork\(1\).*Arquivo meu/)
 assert.doesNotMatch($('#content').innerHTML,/Outra conta|Demanda antiga/)
 assert.doesNotMatch($('#top').innerHTML,/Nova demanda/)
 assert.equal($('.bar').hidden,true)
 assert.equal(openId(),undefined)
 setGantt()
 selectWork(1)
 assert.equal(openId(),'archive')
 assert.match($('nav').innerHTML,/class="on" onclick="view=0;draw\(\)">Kanban/)
 assert.match($('#content').innerHTML,/class="board".*Projeto concluído/)
 selectWork(0)
 assert.match($('#content').innerHTML,/class="board"/)
 selectWork(1)
 await refresh(true)
 assert.equal(openId(),'archive')
 openMyWorks()
 await refresh(true)
 assert.equal(openId(),undefined)
 assert.match($('#top').innerHTML,/Minhas demandas/)
 assert.equal($('#unread').textContent,'2')
 assert.match($('#unread').title,/1 em item sob sua responsabilidade/)
 openMyWorks('messages')
 assert.match($('#content').innerHTML,/Revisar planilha.*openMessageCard\(1,42\)/)
 assert.match($('#content').innerHTML,/Você é responsável.*Revisar planilha.*Mensagem geral.*Comentário da conta/)
 assert.doesNotMatch($('#content').innerHTML,/Comentário de outra demanda/)
 assert.equal(($('#content').innerHTML.match(/Marcar como lida/g)||[]).length,2)
 role='admin'
 await refresh(true)
 openMyWorks('team')
 assert.match($('#top').innerHTML,/Demandas da equipe/)
 assert.match($('#content').innerHTML,/--demand-color:#9333ea/)
 assert.match($('#content').innerHTML,/Outra conta/)
 assert.match($('#content').innerHTML,/Prontas para arquivar.*Arquivadas/)
 assert.match($('#content').innerHTML,/deleteWork\(0\)/)
})

test('Edições simultâneas preservam as alterações dos participantes de cada usuário',()=>{
 const base={name:'Demanda',list:[],participants:['a','b']}
 const merged=merge(base,{...base,participants:['b','c']},{...base,participants:['a','b','d']})
 assert.deepEqual([...merged.participants],['b','c','d'])
})

test('Participantes e responsável podem registrar suas próprias leituras',async()=>{
 const db=open(':memory:')
 const root='root@example.org', editor='equipe@example.org', reader='responsavel@example.org', other='homonimo@example.org'
 const call=async (login,path,body)=>{
  const request=new Request('https://example.org/api/'+path,body?{
   method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(body)
  }:{})
  const result=await team(request,db,{login},root)
  return {status:result.status,...await result.json()}
 }
 try{
  for(const [account,name,role] of [[editor,'Equipe','editor'],[reader,'Mesmo nome','viewer'],[other,'Mesmo nome','editor']]){
   assert.equal((await call(root,'team',{action:'add',account,name,role})).status,200)
  }
  const [project]=schedule([task(8,'Projeto','Mesmo nome',3,-5,-2,[],[],8)])
  const work={id:'demo',revision:0,name:'Demanda',list:[{...project,ownerLogin:reader}],color:'#7e22ce',participants:[other]}
  assert.equal((await call(editor,'works',{...work,list:[{...project,ownerLogin:'desconhecido@example.org'}]})).status,422)
  assert.equal((await call(editor,'works',{...work,color:'inválida'})).status,422)
  assert.equal((await call(editor,'works',work)).status,200)
  assert.equal((await call(editor,'works',{id:work.id,revision:1,action:'deleteWork'})).status,403)
  const {comment}=await call(editor,'works?comment=1',{id:work.id,revision:1,projectId:8,text:'Confira o projeto.'})
  const input={id:work.id,projectId:8,commentId:comment.id}
  const inbox=await call(reader,'works')
  assert.deepEqual(inbox.responsibleAliases,[reader])
  assert.deepEqual(inbox.readMessages,[])
  assert.equal((await call(root,'works?readMessage=1',input)).status,404)
  assert.equal((await call(reader,'works?readMessage=1',input)).status,200)
  assert.deepEqual((await call(reader,'works?v='+encodeURIComponent(inbox.version))).readMessages,[comment.id])
  assert.deepEqual((await call(other,'works')).readMessages,[])
  assert.equal((await call(other,'works?readMessage=1',input)).status,200)
  assert.deepEqual((await call(other,'works')).readMessages,[comment.id])
  assert.equal((await call(reader,'works',{id:work.id,revision:2,action:'archiveWork'})).status,200)
  const [saved]=(await call(reader,'works')).works
  assert.equal(saved.color,work.color)
  assert.equal(saved.list[0].ownerLogin,reader)
  assert.equal(saved.list[0].comments[0].text,'Confira o projeto.')
  assert.equal((await call(root,'works',{id:work.id,revision:3,action:'deleteWork'})).status,200)
 }finally{db.close()}
})

test('Criador, colaboradores participantes e administradores editam o cadastro da demanda',async()=>{
 const db=open(':memory:')
 const root='root@example.org', creator='criador@example.org', participant='participante@example.org'
 const outsider='externo@example.org', viewer='consulta@example.org'
 const call=async (login,path,body)=>{
  const request=new Request('https://example.org/api/'+path,body?{
   method:'POST',headers:{'x-flow':'1','content-type':'application/json'},body:JSON.stringify(body)
  }:{}),dbCall=await team(request,db,{login},root)
  return {status:dbCall.status,...await dbCall.json()}
 }
 try{
  for(const account of [creator,participant,outsider])assert.equal((await call(root,'team',{action:'add',account})).status,200)
  assert.equal((await call(root,'team',{action:'add',role:'viewer',account:viewer})).status,200)
  const list=schedule([task(1,'Projeto','',0,0,2,[],[],1)])
  const work={id:crypto.randomUUID(),name:'Demanda',list,revision:0,participants:[participant,viewer]}
  assert.equal((await call(creator,'works',work)).canEditDemand,true)
  db.prepare("UPDATE works SET data=json_remove(data,'$.createdBy') WHERE id=?").bind(work.id).run()
  const read=async login=>(await call(login,'works')).works[0]
  assert.equal((await read(creator)).canEditDemand,true)
  assert.equal((await read(root)).canEditDemand,true)
  assert.equal((await read(participant)).canEditDemand,true)
  assert.equal((await read(viewer)).canEditDemand,false)
  const current=await read(outsider)
  assert.equal(current.canEditDemand,false)
  assert.equal((await call(viewer,'works',{...current,name:'Outra demanda'})).status,403)
  for(const change of [{name:'Outro nome'},{participants:[...current.participants,outsider]},{color:'#2255aa'},{demo:true}]){
   assert.equal((await call(outsider,'works',{...current,...change,createdBy:outsider,canEditDemand:true})).status,403)
  }
  const permitted=await read(participant)
  assert.equal((await call(participant,'works',{...permitted,name:'Cadastro pelo participante',color:'#123456',list:[{...permitted.list[0],notes:'Atualização no projeto'}]})).status,200)
  const leaving=await read(participant)
  const removed=await call(participant,'works',{...leaving,participants:[viewer]})
  assert.equal(removed.status,200)
  assert.equal(removed.canEditDemand,false)
  assert.equal((await call(participant,'works',{...await read(participant),name:'Após saída'})).status,403)
  const latest=await read(creator)
  assert.equal(latest.canEditDemand,true)
  assert.equal(latest.list[0].notes,'Atualização no projeto')
  assert.equal((await call(creator,'works',{...latest,name:'Cadastro revisado'})).status,200)
  assert.equal((await call(root,'works',{...await read(root),color:'#2255aa'})).status,200)
 }finally{db.close()}
})
