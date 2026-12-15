import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import {team} from './lib/team.mjs'
import {open} from './lib/sqlite.mjs'
const {FLOW_ADMIN,GITHUB_CLIENT_ID,GITHUB_CLIENT_SECRET,BASE_URL,PORT='3000',DB_PATH='flow.sqlite',HOST='127.0.0.1'}=process.env
if(!BASE_URL||!GITHUB_CLIENT_ID||!GITHUB_CLIENT_SECRET||!/^\d+$/.test(FLOW_ADMIN||''))throw Error('Configure BASE_URL, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET e FLOW_ADMIN.')
const origin=new URL(BASE_URL).origin,secure=origin.startsWith('https:')
if(!secure&&!['localhost','127.0.0.1'].includes(new URL(origin).hostname))throw Error('Use HTTPS.')
const db=open(DB_PATH),page=readFileSync(new URL('./project.html',import.meta.url)),sessions=new Map()
const random=()=>randomBytes(32).toString('hex')
setInterval(()=>{for(const [k,s] of sessions)if(s.until<Date.now())sessions.delete(k)},60000).unref()
createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Frame-Options','DENY')
 const end=(status,text,type='text/plain; charset=utf-8')=>{res.writeHead(status,{'Content-Type':type});res.end(text)}
 const redirect=location=>{res.writeHead(303,{location});res.end()}
 const cookies=Object.fromEntries((req.headers.cookie||'').split('; ').map(p=>p.split('=')))
 const cookie=(key,value,seconds)=>key+'='+value+'; Max-Age='+seconds+'; HttpOnly; Path=/; SameSite=Lax'+(secure?'; Secure':'')
 try{
  const url=new URL(req.url,origin),path=url.pathname
  if(req.method==='GET'&&path==='/')return end(200,page,'text/html; charset=utf-8')
  if(path==='/login'){
   const state=random()
   res.setHeader('Set-Cookie',cookie('state',state,600))
   return redirect('https://github.com/login/oauth/authorize?'+new URLSearchParams({client_id:GITHUB_CLIENT_ID,state,redirect_uri:origin+'/callback'}))
  }
  if(path==='/callback'){
   if(!cookies.state||cookies.state!==url.searchParams.get('state')||!url.searchParams.get('code'))return end(403,'Acesso inválido. Volte ao início e tente novamente.')
   const response=await fetch('https://github.com/login/oauth/access_token',{method:'POST',headers:{Accept:'application/json'},body:new URLSearchParams({client_id:GITHUB_CLIENT_ID,client_secret:GITHUB_CLIENT_SECRET,code:url.searchParams.get('code'),redirect_uri:origin+'/callback'}),signal:AbortSignal.timeout(12000)})
   const token=(await response.json()).access_token
   if(!token)return end(401,'Não foi possível autenticar no GitHub.')
   const profile=await fetch('https://api.github.com/user',{headers:{Authorization:'Bearer '+token,'User-Agent':'ProjectFlow'},signal:AbortSignal.timeout(12000)})
   const user=await profile.json()
   if(!profile.ok||!Number.isSafeInteger(user.id))return end(401,'Conta indisponível.')
   const id=random()
   sessions.delete(cookies.flow)
   sessions.set(id,{login:String(user.id),name:user.login,until:Date.now()+28800000})
   res.setHeader('Set-Cookie',[cookie('flow',id,28800),cookie('state','',0)])
   return redirect('/')
  }
  if(path==='/logout'){sessions.delete(cookies.flow);res.setHeader('Set-Cookie',cookie('flow','',0));return redirect('/')}
  if(!['/api/works','/api/team'].includes(path)||!['GET','POST'].includes(req.method))return end(404,'Recurso inexistente.')
  const identity=sessions.get(cookies.flow)
  if(!identity||identity.until<Date.now())return end(401,JSON.stringify({error:'Entre com o GitHub para acessar o Project Flow.'}),'application/json')
  let body
  if(req.method==='POST'){
   if(req.headers.origin!==origin)return end(403,'Origem inválida.')
   let chunks=[],length=0
   for await(const part of req){length+=part.length;if(length>1800000)return end(413,'Arquivo muito grande.');chunks.push(part)}
   body=Buffer.concat(chunks)
  }
  const result=await team(new Request(url,{method:req.method,headers:req.headers,body}),db,identity,FLOW_ADMIN,'github')
  end(result.status,await result.text(),'application/json; charset=utf-8')
 }catch{end(500,'Não foi possível atender à solicitação.')}
}).listen(Number(PORT),HOST,()=>console.log('Project Flow em '+origin))
