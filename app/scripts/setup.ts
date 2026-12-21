import { createInterface } from 'node:readline/promises';
import { planSkill, skillStatus } from './agent-skills.ts';
import type { Catalog } from './agent-catalog.ts';
import { planCli } from './cli-install.ts';

export const setupHelp = `mindmap-cli init [--agent auto|ID[,ID...]|shared|all] [--skills-dir DIR] [--select] [--skip-skills]
                 [--prefix DIR] [--yes] [--dry-run] [--json]
mindmap-cli skills agents [--json]
mindmap-cli skills list [--skills-dir DIR]
mindmap-cli skills remove [--agent ID[,ID...]|all] [--skills-dir DIR] [--dry-run] [--json]
Default: shared ~/.agents/skills and detected Agents. Use --select for manual selection.
DeepSeek Harness: --agent deepseek-harness (alias: dsh) uses its shared skills directory.
--agent all includes every known user directory, even for clients not installed.`;

function showAgents(catalog:Catalog) {
  const choices=catalog.agents.filter(a=>a.globalSkillsDir);
  console.log('MindMap · Skills '+catalog.version+' · * 已检测到 · '+choices.length+' 个用户级目标');
  choices.forEach((a,i)=>console.log((a.detected?'* ':'  ')+String(i+1).padStart(2)+'  '+a.id.padEnd(20)+' '+a.globalSkillsDir));
  console.log('仅支持项目目录  '+catalog.agents.filter(a=>!a.globalSkillsDir).map(a=>a.id).join(', '));
  return choices;
}

export async function showSkills(action:string,args:string[]) {
  const {agentCatalog,resolveTargets}=await import('./agent-catalog.ts');
  const catalog=await agentCatalog();
  if(action==='agents') {
    if(args.length===1 && args[0]==='--json')console.log(JSON.stringify(catalog));
    else if(!args.length)showAgents(catalog);
    else throw Error(setupHelp);
    return;
  }
  const rest=args.filter(arg=>arg!=='--json');
  const dirs=rest.length===2 && rest[0]==='--skills-dir' && rest[1].trim()?[rest[1]]:[];
  if(rest.length && !dirs.length)throw Error(setupHelp);
  const targets=resolveTargets(catalog,['auto','all'],dirs);
  const statuses=targets.map(skillStatus).filter(s=>s.state!=='absent'||s.agent==='shared'||
    s.agent==='custom'||catalog.agents.some(a=>a.detected && s.agents.includes(a.id)));
  console.log(JSON.stringify(statuses));
}

async function selectAgents(catalog:Catalog) {
  if(!process.stdin.isTTY||!process.stdout.isTTY)throw Error('非交互安装请用 --agent 或 --skills-dir 指定目标。');
  const choices=showAgents(catalog);
  const rl=createInterface({input:process.stdin,output:process.stdout});
  try {
    console.log('回车自动安装。输入编号或 ID 指定目标，多个用逗号分隔。用 auto,trae 补选，none 跳过。');
    const answer=(await rl.question('选择 Agent [auto] > ')).trim()||'auto';
    if(answer==='none')return [];
    return answer.split(/[,，\s]+/).map(s=>/^\d+$/.test(s)?choices[Number(s)-1]?.id??s:s);
  } finally { rl.close(); }
}

export async function setup(remove:boolean,args:string[]) {
  if(args.includes('--help')||args.includes('-h'))return console.log(setupHelp);
  let prefix:string|undefined,skip=false,select=false,yes=false,dryRun=false,json=false;
  const ids:string[]=[],dirs:string[]=[];
  for(let i=0;i<args.length;i++) {
    const flag=args[i];
    const value=()=>{
      const arg=args[++i];
      if(!arg?.trim()||arg.startsWith('--'))throw Error(flag+' 需要参数。');
      return arg;
    };
    if(flag==='--agent') {
      do { ids.push(...value().split(',').map(s=>s.trim())); }
      while(args[i+1] && !args[i+1].startsWith('--'));
    }
    else if(flag==='--skills-dir')dirs.push(value());
    else if(!remove && flag==='--skip-skills')skip=true;
    else if(!remove && flag==='--select')select=true;
    else if(!remove && flag==='--prefix')prefix=value();
    else if(flag==='--dry-run')dryRun=true;
    else if(flag==='--yes')yes=true;
    else if(flag==='--json')json=true;
    else throw Error(setupHelp);
  }
  if(skip && (ids.length||dirs.length||select))throw Error('不能同时指定 --skip-skills 和技能目标。');
  if(select && (json||yes||ids.length))throw Error('--select 不能与 --json、--yes 或 --agent 同时使用。');
  if(remove && !ids.length && !dirs.length)throw Error('请用 --agent 或 --skills-dir 明确指定要移除的技能。');
  const {agentCatalog,resolveTargets}=await import('./agent-catalog.ts');
  const catalog=skip?undefined:await agentCatalog();
  if(catalog) {
    if(select)ids.push(...await selectAgents(catalog));
    else if(!ids.length && !dirs.length)ids.push('auto');
  }
  const targets=catalog?resolveTargets(catalog,ids,dirs):[];
  const detected=catalog?.agents.filter(a=>a.detected).map(a=>a.id)??[];
  const cli=remove?undefined:planCli(prefix);
  // Check every selected destination before writing the CLI or any skill.
  const skills=targets.map(target=>planSkill(target,cli && {version:cli.plan.version,cli:cli.plan.cli}));
  const check=dryRun?undefined:cli?.apply();
  const results=skills.map(s=>dryRun?s.plan:s.apply());
  if(json)return console.log(JSON.stringify({dryRun,cli:cli?.plan,check,detected,skills:results}));
  console.log(dryRun?'操作预览，未修改安装目录':remove?'已检查技能移除结果':'MindMap 安装验证通过');
  if(cli) {
    console.log('  mindmap-cli '+cli.plan.version+' · '+cli.plan.bin);
    if(check)console.log('  编辑器 '+check.runtime+' · '+check.themes+' 个主题 · 创建、读取和校验通过');
    if(!cli.plan.onPath)console.log('请将 '+cli.plan.bin+' 加入 PATH。也可使用 node "'+cli.plan.cli+'" 运行命令。');
  }
  if(ids.includes('auto'))console.log('检测到的 Agent  '+(detected.join(', ')||'无，使用共享目录'));
  const labels={install:'安装',current:'已是当前版本',update:'更新',remove:'移除',absent:'未安装'};
  for(const item of results) {
    const label=item.agents.length>6?item.agents.length+' 个 Agent':item.agents.join(', ')||item.agent;
    console.log('  '+label+' · '+labels[item.action]+' · '+item.dir);
    if('backup' in item && item.backup)console.log('  备份 '+item.backup);
  }
  if(!dryRun && results.length)console.log('请在 Agent 的技能列表中核对 mindmap-open。如未刷新，请重启客户端。');
  if(cli && !dryRun)console.log('试用命令  '+(cli.plan.onPath?'mindmap-cli':'node "'+cli.plan.cli+'"')+' create "项目管理.html" "项目管理"');
}
