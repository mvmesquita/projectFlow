import {createServer} from 'node:http'
import {readFileSync} from 'node:fs'
import {team} from './lib/team.mjs'
import {gate} from './lib/mail.mjs'
import {open} from './lib/sqlite.mjs'
const {FLOW_ADMIN,FLOW_CIPHER,BREVO_API_KEY,MAIL_FROM,BASE_URL,PORT='3000',DB_PATH='flow.sqlite',HOST='127.0.0.1'}=process.env
if(!BASE_URL||!BREVO_API_KEY||!MAIL_FROM?.includes('@')||!FLOW_ADMIN?.includes('@')||!/^([0-9a-f]{64})$/i.test(FLOW_CIPHER||''))throw Error('Confira BASE_URL, FLOW_ADMIN, FLOW_CIPHER, MAIL_FROM e BREVO_API_KEY.')
const origin=new URL(BASE_URL).origin,secure=origin.startsWith('https:')
if(!secure&&!['localhost','127.0.0.1'].includes(new URL(origin).hostname))throw Error('Use HTTPS.')
const db=open(DB_PATH),page=readFileSync(new URL('./project.html',import.meta.url))
const admin=FLOW_ADMIN.trim().toLowerCase()
createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store')
 res.setHeader('X-Content-Type-Options','nosniff')
 res.setHeader('Referrer-Policy','no-referrer')
 res.setHeader('X-Frame-Options','DENY')
 const end=(status,text,type='text/plain; charset=utf-8')=>{res.writeHead(status,{'Content-Type':type});res.end(text)}
 try{
  const url=new URL(req.url,origin),path=url.pathname
  if(req.method==='GET'&&path==='/')return end(200,page,'text/html; charset=utf-8')
  if(!['/api/works','/api/team','/api/mail'].includes(path)||!['GET','POST'].includes(req.method))return end(404,'Recurso inexistente.')
  let body
  if(req.method==='POST'){
   if(req.headers.origin!==origin)return end(403,'Origem inválida.')
   let chunks=[],length=0
   for await(const part of req){length+=part.length;if(length>(path==='/api/mail'?4096:1800000))return end(413,'Arquivo muito grande.');chunks.push(part)}
   body=Buffer.concat(chunks)
  }
  const request=new Request(url,{method:req.method,headers:req.headers,body})
  const access=await gate(request,db,{admin,master:FLOW_CIPHER,secure,ip:req.socket.remoteAddress,config:{key:BREVO_API_KEY,sender:MAIL_FROM}})
  const result=access instanceof Response?access:await team(request,db,access,admin)
  const cookie=result.headers.get('set-cookie')
  if(cookie)res.setHeader('Set-Cookie',cookie)
  end(result.status,await result.text(),'application/json; charset=utf-8')
 }catch{end(500,'Não foi possível atender à solicitação.')}
}).listen(Number(PORT),HOST,()=>console.log('Project Flow em '+origin))
