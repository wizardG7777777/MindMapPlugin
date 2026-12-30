import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { detectAgents, getSupportedAgents, version, type AgentInfo } from 'skills';
import { skipDenied, type SkillTarget } from './agent-skills.ts';
import { atStage } from './cli-errors.ts';

const shared=()=>join(homedir(),'.agents','skills');
const canonical=(id:string)=>id==='claude'?'claude-code':id==='dsh'?'deepseek-harness':id;

// Mirror @deepseek-ai/dsh-home-paths without introducing a Cordis runtime dependency.
function dshRoot(value:string|undefined,fallback:string) {
  if(!value?.trim())return join(homedir(),fallback);
  if(value==='~')return homedir();
  if(/^~[\\/]/.test(value))return join(homedir(),...value.slice(2).split(/[\\/]+/));
  return resolve(value);
}

// Use the same registry and filesystem probes as skills add. Only MindMap
// writes the skill, so an update cannot replace an unrelated local directory.
export async function agentCatalog(ids:string[]=['auto']) {
  const requested=new Set(ids.map(canonical));
  const auto=requested.has('auto'),all=auto||requested.has('all');
  const warnings:string[]=[];
  const detected=new Set<string>();
  if(auto) {
    try { for(const agent of (await detectAgents()).agents)detected.add(agent.id); }
    catch(error) { skipDenied(error,true,warnings,'自动检测'); }
  }
  // Even getSupportedAgents() probes other clients' legacy directories.
  // Codex and DSH use the known shared root and need no host registry.
  const registry=[...requested].some(id=>!['auto','shared','codex','deepseek-harness'].includes(id));
  const agents:(Omit<AgentInfo,'universal'>&{detected:boolean})[]=[];
  if(auto||registry) {
    try {
      const entries=atStage('skills catalog',getSupportedAgents,'请允许读取 Agent 配置，或用 --skills-dir 直接指定技能目录。');
      for(const {id,name,globalSkillsDir,projectSkillsDir} of entries) {
        if(all||requested.has(id))agents.push({id,name,globalSkillsDir,projectSkillsDir,detected:detected.has(id)});
      }
    } catch(error) { skipDenied(error,!registry,warnings,'Agent 目录表'); }
  }
  if((all||requested.has('codex'))&&!agents.some(a=>a.id==='codex'))
    agents.push({id:'codex',name:'Codex',globalSkillsDir:shared(),projectSkillsDir:'.agents/skills',detected:detected.has('codex')});
  // DSH reads the shared root by default. A second copy in .dsh/skills
  // would take precedence and could hide subsequent updates to the first.
  if((all||requested.has('deepseek-harness'))&&!agents.some(a=>a.id==='deepseek-harness')) {
    let installed=!!process.env.DSH_HOME?.trim()||!!process.env.DSH_AGENTS_HOME?.trim();
    if(auto&&!installed) {
      try { installed=existsSync(dshRoot(process.env.DSH_HOME,'.dsh')); }
      catch(error) { skipDenied(error,true,warnings,'DeepSeek Harness 检测'); }
    }
    agents.push({
      id:'deepseek-harness',name:'DeepSeek Harness',projectSkillsDir:'.dsh/skills',
      globalSkillsDir:join(dshRoot(process.env.DSH_AGENTS_HOME,'.agents'),'skills'),
      detected:installed,
    });
  }
  return {version,agents,warnings};
}
export type Catalog = Awaited<ReturnType<typeof agentCatalog>>;

export function resolveTargets(catalog:Catalog, ids:string[], extraDirs:string[],listing=false):SkillTarget[] {
  const targets=new Map<string,SkillTarget>();
  function add(id:string,skillsDir:string,optional=false) {
    if(!isAbsolute(skillsDir))throw Error('请为 '+id+' 设置绝对路径，当前目录为 '+skillsDir);
    // Distinct clients often use the same directory, including via junctions.
    let path:string;
    try { path=existsSync(skillsDir)?realpathSync.native(skillsDir):resolve(skillsDir); }
    catch(error) { return skipDenied(error,optional,catalog.warnings,'技能目录 '+skillsDir); }
    const key=process.platform==='win32'?path.toLowerCase():path;
    const target=targets.get(key)??{agent:id,agents:[],skillsDir,optional};
    target.optional &&= optional;
    if(id!=='shared' && id!=='custom' && !target.agents.includes(id))target.agents.push(id);
    targets.set(key,target);
  }
  for(const id of ids) {
    if(id==='auto'||id==='all') {
      if(id==='auto')add('shared',shared(),listing);
      for(const entry of catalog.agents) {
        if(entry.globalSkillsDir && (id==='all'||entry.detected))add(entry.id,entry.globalSkillsDir,listing||id==='auto');
      }
    } else if(id==='shared')add('shared',shared());
    else {
      const entry=catalog.agents.find(a=>a.id===canonical(id));
      if(!entry)throw Error('未知 --agent '+id+'。运行 mindmap-cli skills agents 查看列表，或用 --skills-dir 指定目录。');
      if(!entry.globalSkillsDir)throw Error(entry.name+' 仅支持项目级技能。请用 --skills-dir 明确指定目标项目的技能目录。');
      add(entry.id,entry.globalSkillsDir);
    }
  }
  for(const dir of extraDirs)add('custom',resolve(dir));
  return [...targets.values()];
}
