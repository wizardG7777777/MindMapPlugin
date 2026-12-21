import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { detectAgents, getSupportedAgents, version } from 'skills';
import type { SkillTarget } from './agent-skills.ts';

// Mirror @deepseek-ai/dsh-home-paths without introducing a Cordis runtime dependency.
function dshRoot(value:string|undefined,fallback:string) {
  if(!value?.trim())return join(homedir(),fallback);
  if(value==='~')return homedir();
  if(/^~[\\/]/.test(value))return join(homedir(),...value.slice(2).split(/[\\/]+/));
  return resolve(value);
}

// Use the same registry and filesystem probes as skills add. Only MindMap
// writes the skill, so an update cannot replace an unrelated local directory.
export async function agentCatalog() {
  const detected=new Set((await detectAgents()).agents.map(agent=>agent.id));
  const agents=getSupportedAgents().map(({id,name,globalSkillsDir,projectSkillsDir})=>({
    id,name,globalSkillsDir,projectSkillsDir,detected:detected.has(id),
  }));
  // DSH reads the shared root by default. A second copy in .dsh/skills
  // would take precedence and could hide subsequent updates to the first.
  if(!agents.some(a=>a.id==='deepseek-harness')) {
    const home=dshRoot(process.env.DSH_HOME,'.dsh');
    agents.push({
      id:'deepseek-harness',name:'DeepSeek Harness',projectSkillsDir:'.dsh/skills',
      globalSkillsDir:join(dshRoot(process.env.DSH_AGENTS_HOME,'.agents'),'skills'),
      detected:existsSync(home)||!!process.env.DSH_HOME?.trim()||!!process.env.DSH_AGENTS_HOME?.trim(),
    });
  }
  return {version,agents};
}
export type Catalog = Awaited<ReturnType<typeof agentCatalog>>;

export function resolveTargets(catalog:Catalog, ids:string[], extraDirs:string[]):SkillTarget[] {
  const targets=new Map<string,SkillTarget>();
  function add(id:string,skillsDir:string) {
    if(!isAbsolute(skillsDir))throw Error('请为 '+id+' 设置绝对路径，当前目录为 '+skillsDir);
    // Distinct clients often use the same directory, including via junctions.
    const path=existsSync(skillsDir)?realpathSync.native(skillsDir):resolve(skillsDir);
    const key=process.platform==='win32'?path.toLowerCase():path;
    const target=targets.get(key)??{agent:id,agents:[],skillsDir};
    if(id!=='shared' && id!=='custom' && !target.agents.includes(id))target.agents.push(id);
    targets.set(key,target);
  }
  const shared=join(homedir(),'.agents','skills');
  for(const id of ids) {
    if(id==='auto'||id==='all') {
      if(id==='auto')add('shared',shared);
      for(const entry of catalog.agents) {
        if(entry.globalSkillsDir && (id==='all'||entry.detected))add(entry.id,entry.globalSkillsDir);
      }
    } else if(id==='shared')add('shared',shared);
    else {
      const canonical=id==='claude'?'claude-code':id==='dsh'?'deepseek-harness':id;
      const entry=catalog.agents.find(a=>a.id===canonical);
      if(!entry)throw Error('未知 --agent '+id+'。运行 mindmap-cli skills agents 查看列表，或用 --skills-dir 指定目录。');
      if(!entry.globalSkillsDir)throw Error(entry.name+' 仅支持项目级技能。请用 --skills-dir 明确指定目标项目的技能目录。');
      add(entry.id,entry.globalSkillsDir);
    }
  }
  for(const dir of extraDirs)add('custom',resolve(dir));
  return [...targets.values()];
}
