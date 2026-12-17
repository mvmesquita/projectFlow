import {messageReadsSchema} from './messages.mjs'
import {auditSchema,profileSchema} from './audit.mjs'
import {DatabaseSync} from 'node:sqlite'
export function open(file){
 const sql=new DatabaseSync(file)
 sql.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS works(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,data TEXT NOT NULL,author TEXT NOT NULL,updated INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS members(login TEXT PRIMARY KEY,created INTEGER NOT NULL);`)
 sql.exec(`CREATE TABLE IF NOT EXISTS activity(id INTEGER PRIMARY KEY AUTOINCREMENT,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,created INTEGER NOT NULL)`)
 sql.exec(`CREATE TABLE IF NOT EXISTS mail_codes (
	login text PRIMARY KEY NOT NULL,
	proof text NOT NULL,
	stamp text NOT NULL,
	sent integer NOT NULL,
	tries integer NOT NULL
);

CREATE TABLE IF NOT EXISTS mail_limits (
	bucket text PRIMARY KEY NOT NULL,
	hits integer NOT NULL,
	expires integer NOT NULL
);

CREATE TABLE IF NOT EXISTS mail_proofs (
	token text PRIMARY KEY NOT NULL,
	login text NOT NULL,
	stamp text NOT NULL,
	expires integer NOT NULL
);

CREATE TABLE IF NOT EXISTS mail_setup (
	id text PRIMARY KEY NOT NULL,
	secret text NOT NULL,
	sender text NOT NULL,
	created integer NOT NULL
);
`)
 sql.exec(auditSchema)
 sql.exec(profileSchema)
 sql.exec(messageReadsSchema)
 const cols=sql.prepare('PRAGMA table_info(members)').all()
 for(const [col,type] of Object.entries({sector:"TEXT DEFAULT ''",role:"TEXT DEFAULT 'editor'",name:"TEXT DEFAULT ''",active:'INTEGER DEFAULT 1',revision:'INTEGER DEFAULT 1'})){
  if(!cols.some(c=>c.name===col))sql.exec('ALTER TABLE members ADD '+col+' '+type+' NOT NULL')
 }
 return {batch(stmts){
  sql.exec('BEGIN IMMEDIATE')
  try{const result=stmts.map(s=>s.run());sql.exec('COMMIT');return result}
  catch(e){sql.exec('ROLLBACK');throw e}
 },prepare(query){
  const stmt=sql.prepare(query)
  let params=[]
  return {bind(...args){params=args;return this},run(){return {meta:stmt.run(...params)}},first(){return stmt.get(...params)},all(){return {results:stmt.all(...params)}}}
 },close(){sql.close()}}
}
