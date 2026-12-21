import { createHash, randomUUID } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { seeds } from './resource-store.ts';

const name = 'mindmap-open';
const marker = '.mindmap-install.json';
const reference = 'references/file-interface.md';
const files = ['SKILL.md',reference];
const owner = 'MindMapPlugin/mindmap-open';
const agentRoots = {codex:'.agents',claude:'.claude'};
export type Agent = keyof typeof agentRoots;
export const agents = Object.keys(agentRoots) as Agent[];

export function agentHome(agent:Agent) {
  return join(homedir(), agentRoots[agent]);
}
function digest(dir:string) {
  const hash = createHash('sha256');
  for(const file of files) hash.update(createHash('sha256').update(readFileSync(join(dir,file))).digest());
  return hash.digest('hex');
}
const present = (dir:string) => lstatSync(dir,{throwIfNoEntry:false});
const containsOnly = (dir:string, expected:string[]) => {
  const names = readdirSync(dir);
  return names.length===expected.length && expected.every(n=>names.includes(n));
};

// Never use paths from an installed manifest to decide which files to modify.
function existing(dir:string) {
  const stat = present(dir);
  if(!stat)return {state:'absent'} as const;
  if(!stat.isDirectory() || !present(join(dir,marker))?.isFile())return {state:'unmanaged'} as const;
  try {
    const record = JSON.parse(readFileSync(join(dir,marker),'utf8'));
    if(record.owner!==owner || typeof record.version!=='string' || typeof record.cli!=='string')
      return {state:'unmanaged'} as const;
    if(!containsOnly(dir,['SKILL.md','references',marker]) ||
      !present(join(dir,'references'))?.isDirectory() ||
      !containsOnly(join(dir,'references'),['file-interface.md']) ||
      !files.every(file=>present(join(dir,file))?.isFile()) || record.sha256!==digest(dir))
      return {state:'modified'} as const;
    return {state:'managed',version:record.version as string,cli:record.cli as string,sha256:record.sha256 as string} as const;
  } catch {
    return {state:'modified'} as const;
  }
}
export function skillStatus(agent:Agent) {
  const dir = join(agentHome(agent),'skills',name);
  return {agent,dir,...existing(dir)};
}
export function planSkill(agent:Agent,install?:{version:string,cli:string}) {
  const status = skillStatus(agent);
  const {state,dir} = status;
  if(state==='modified'||state==='unmanaged')
    throw Error('保留已有技能，检测到自定义文件或无法确认归属。请先备份并移出 '+dir);
  const source = join(seeds,'skills',name);
  const record = install && {owner,...install,sha256:digest(source)};
  const action = !record ? (state==='absent'?'absent':'remove') : state==='absent'?'install':
    record.cli===status.cli && record.version===status.version && record.sha256===status.sha256?'current':'update';
  const plan = {agent,dir,action,previous:status.version} as const;
  function apply() {
    if(JSON.stringify(skillStatus(agent))!==JSON.stringify(status))throw Error('技能目录已变化，请重试 '+dir);
    if(action==='current'||action==='absent')return plan;
    // Stage outside the discovery directory so an Agent cannot see incomplete or duplicate skills.
    const base = agentHome(agent);
    mkdirSync(dirname(dir),{recursive:true});
    const temp = mkdtempSync(join(base,'.mindmap-stage-'));
    let backup:string|undefined;
    try {
      if(record) {
        mkdirSync(join(temp,'references'));
        for(const file of files)writeFileSync(join(temp,file),readFileSync(join(source,file)),{flag:'wx'});
        writeFileSync(join(temp,marker),JSON.stringify(record,null,2)+'\n',{flag:'wx'});
        if(existing(temp).state!=='managed')throw Error('技能文件校验失败。');
      }
      if(state==='managed') {
        backup=join(base,'.mindmap-backup-'+randomUUID());
        renameSync(dir,backup);
      }
      if(record) {
        try { renameSync(temp,dir); }
        catch(e) {
          if(backup && !existsSync(dir))renameSync(backup,dir);
          throw e;
        }
      }
      return {...plan,backup};
    } finally {
      rmSync(temp,{force:true,recursive:true});
    }
  }
  return {plan,apply};
}
