import {createHash,randomBytes} from 'node:crypto';
import {mkdirSync,readFileSync,realpathSync,writeFileSync,renameSync,unlinkSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {dataHome} from './resource-store.ts';
import type {DocumentModel} from '../src/document.ts';
import {RELEASE} from '../src/model.ts';
import {DOCUMENT_FORMAT} from '../src/document.ts';
import type {Graph} from '../src/model.ts';

export type ServiceConfig={port:number;control:string;cli:string;startup:string;startupHash:string;version:string};
export const serviceDir=()=>join(dataHome(),'file-service');
export const configPath=()=>join(serviceDir(),'settings.json');
export const hex=(value:string|Buffer)=>createHash('sha256').update(value).digest('hex');
export const token=()=>randomBytes(32).toString('hex');

export function privateJSON(file:string,value:unknown) {
  mkdirSync(dirname(file),{recursive:true,mode:0o700});
  const temp=file+'.'+token()+'.tmp';
  writeFileSync(temp,JSON.stringify(value),{flag:'wx',mode:0o600,flush:true});
  try{renameSync(temp,file)}catch(error){unlinkSync(temp);throw error}
}
export function config():ServiceConfig|undefined{
  let raw:string;
  try{raw=readFileSync(configPath(),'utf8')}
  catch(error){if((error as NodeJS.ErrnoException).code==='ENOENT')return;throw error}
  const c=JSON.parse(raw);
  if(!Number.isInteger(c.port)||c.port<1024||c.port>65535||!/^[a-f0-9]{64}$/.test(c.control)||
    ![c.cli,c.startup,c.version].every(v=>typeof v==='string'&&v))throw Error('本机文件服务配置无效。');
  return c;
}
export function fileKey(path:string,id:string){
  const pathname=decodeURIComponent(pathToFileURL(path).pathname);
  return hex(id+'\n'+pathname);
}

// Only trusted local file creation commands enroll a path. The network
// listener cannot create registrations. The document carries no write key.
export function prepareRegistration(chart:DocumentModel|Graph){
  if(chart.format!==DOCUMENT_FORMAT)return;
  delete chart.localOpen;
  if(process.env.MINDMAP_INSTALL_CHECK==='1')return;
  if(!chart.resources.scripts[0]?.endsWith('/runtime/'+RELEASE+'/app.js'))return;
  let settings;
  try{settings=config()}catch{return} // Portable exports also work without access to the user store.
  if(settings)chart.localOpen={port:settings.port,id:token()};
}
export function registerFile(file:string,chart:DocumentModel|Graph){
  if(chart.format!==DOCUMENT_FORMAT||!chart.localOpen)return;
  const path=realpathSync.native(resolve(file));
  const {id}=chart.localOpen;
  privateJSON(join(serviceDir(),'files',fileKey(path,id)+'.json'),{path,id});
}
export function registeredPath(key:string){
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('无效文件编号。');
  const {path,id}=JSON.parse(readFileSync(join(serviceDir(),'files',key+'.json'),'utf8'));
  if(!/^[a-f0-9]{64}$/.test(id)||fileKey(path,id)!==key||realpathSync.native(path)!==path)
    throw Error('登记文件位置已发生变化。');
  return {path,id};
}
