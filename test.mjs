import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {team} from './lib/team.mjs'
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
 assert.equal((await api('1',{action:'remove',account:'2'},'team')).status,200)
 assert.equal((await api('2',c)).status,403)
 db.close()
})
