import {DatabaseSync} from 'node:sqlite'
export function open(file){
 const sql=new DatabaseSync(file)
 sql.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS works(id TEXT PRIMARY KEY,revision INTEGER NOT NULL,data TEXT NOT NULL,author TEXT NOT NULL,updated INTEGER NOT NULL);
 CREATE TABLE IF NOT EXISTS members(login TEXT PRIMARY KEY,created INTEGER NOT NULL);`)
 return {prepare(query){
  const stmt=sql.prepare(query)
  let params=[]
  return {bind(...args){params=args;return this},run(){return {meta:stmt.run(...params)}},first(){return stmt.get(...params)},all(){return {results:stmt.all(...params)}}}
 },close(){sql.close()}}
}
