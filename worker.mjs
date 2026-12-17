import {messageReadsSchema} from './lib/messages.mjs'
import {auditSchema,profileSchema} from './lib/audit.mjs'
import page from './project.html'
import {gate} from './lib/mail.mjs'
import {team} from './lib/team.mjs'

const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer'
}
const error = (status, error) => Response.json({error}, {status, headers})
let ready = false
async function initialize(db) {
  if (ready) return
  const found = await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='mail_proofs'").first()
  if (!found) await db.batch(schema.map(sql => db.prepare(sql)))
  await db.batch([db.prepare(auditSchema),db.prepare(profileSchema),db.prepare(messageReadsSchema)])
  const hasSector=async()=> (await db.prepare('PRAGMA table_info(members)').all()).results.some(c=>c.name==='sector')
  if (!await hasSector()) {
    try { await db.prepare("ALTER TABLE members ADD COLUMN sector TEXT NOT NULL DEFAULT ''").run() }
    catch (err) { if (!await hasSector()) throw err }
  }
  ready = true
}
export default {
  async fetch(req, env) {
    try {
      const url = new URL(req.url)
      if (url.protocol !== 'https:') return error(403, 'Use HTTPS.')
      if (url.pathname === '/' && req.method === 'GET')
        return new Response(page, {headers: {...headers, 'Content-Type': 'text/html; charset=utf-8'}})
      if (!['/api/mail','/api/team','/api/works'].includes(url.pathname) ||
          !['GET','POST'].includes(req.method)) return error(404, 'Recurso inexistente.')
      if (req.method === 'POST') {
        if (req.headers.get('origin') !== url.origin) return error(403, 'Origem inválida.')
        const max = url.pathname === '/api/works' ? 1800000 : 4096
        const length = req.headers.get('content-length')
        if (Number(length) > max) return error(413, 'Tamanho inválido.')
        if (!length && req.body) {
          const chunks = []
          let size = 0
          for await (const chunk of req.body) {
            size += chunk.byteLength
            if (size > max) return error(413, 'Tamanho inválido.')
            chunks.push(chunk)
          }
          req = new Request(url, {method:'POST', headers:req.headers, body:new Blob(chunks)})
        }
      }
      const admin = env.FLOW_ADMIN?.trim().toLowerCase()
      const sender = env.MAIL_FROM?.trim()
      const key = env.BREVO_API_KEY?.trim()
      const valid = s => /^[^@\s,;<>]+@[^@\s,;<>]+\.[^@\s,;<>]+$/.test(s || '')
      if (!env.DB || !valid(admin) || !valid(sender) || !key || key.length < 15)
        return error(503, 'Configuração da Cloudflare incompleta. Consulte o administrador.')
      await initialize(env.DB)
      // Separate the OTP signing context from the provider credential.
      const master = await crypto.subtle.digest('SHA-256',
        new TextEncoder().encode('project-flow/otp/v1/' + key))
      const access = await gate(req, env.DB, {
        admin, master: Array.from(new Uint8Array(master)).join('.'), secure: true,
        ip: req.headers.get('CF-Connecting-IP') || 'unknown', config: {key, sender}
      })
      const result = access instanceof Response ? access : await team(req, env.DB, access, admin)
      for (const [name,value] of Object.entries(headers)) result.headers.set(name,value)
      return result
    } catch {
      return error(500, 'Não foi possível atender à solicitação.')
    }
  }
}

const schema = [
  "CREATE TABLE IF NOT EXISTS works(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,data TEXT NOT NULL,author TEXT NOT NULL,updated INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS members(login TEXT PRIMARY KEY,created INTEGER NOT NULL, role TEXT DEFAULT 'editor' NOT NULL, name TEXT DEFAULT '' NOT NULL, active INTEGER DEFAULT 1 NOT NULL, revision INTEGER DEFAULT 1 NOT NULL)",
  "CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,created INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS mail_codes ( login text PRIMARY KEY NOT NULL, proof text NOT NULL, stamp text NOT NULL, sent integer NOT NULL, tries integer NOT NULL )",
  "CREATE TABLE IF NOT EXISTS mail_limits ( bucket text PRIMARY KEY NOT NULL, hits integer NOT NULL, expires integer NOT NULL )",
  "CREATE TABLE IF NOT EXISTS mail_proofs ( token text PRIMARY KEY NOT NULL, login text NOT NULL, stamp text NOT NULL, expires integer NOT NULL )",
  "CREATE TABLE IF NOT EXISTS mail_setup ( id text PRIMARY KEY NOT NULL, secret text NOT NULL, sender text NOT NULL, created integer NOT NULL )"
]
