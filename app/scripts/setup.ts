import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { agentHome, agents, planSkill, skillStatus, type Agent } from './agent-skills.ts';
import { planCli } from './cli-install.ts';

export const setupHelp = `mindmap-cli init [--agent codex|claude|all | --skip-skills] [--prefix DIR] [--yes] [--dry-run] [--json]
mindmap-cli skills list
mindmap-cli skills remove --agent codex|claude|all [--dry-run] [--json]
Without --agent, run init interactively to choose your Agent. CLI installation is offline.`;

function targets(value:string) {
  if(value==='all')return agents;
  const selected=agents.filter(a=>a===value);
  if(!selected.length)throw Error('请指定 --agent codex、--agent claude 或 --agent all。');
  return selected;
}

export async function setup(remove:boolean,args:string[]) {
  const json=args.includes('--json');
  if(args.includes('--help')||args.includes('-h'))return console.log(setupHelp);
  let prefix:string|undefined,skip=false,yes=false,dryRun=false;
  const selected=new Set<Agent>();
  for(let i=0;i<args.length;i++) {
    const flag=args[i];
    if(flag==='--agent')targets(args[++i]).forEach(a=>selected.add(a));
    else if(!remove && flag==='--skip-skills')skip=true;
    else if(!remove && flag==='--prefix' && args[i+1] && !args[i+1].startsWith('--'))prefix=args[++i];
    else if(flag==='--dry-run')dryRun=true;
    else if(flag==='--yes')yes=true;
    else if(flag!=='--json')throw Error(setupHelp);
  }
  if(skip && selected.size)throw Error('不能同时指定 --agent 和 --skip-skills。');
  if(!selected.size && !skip) {
    if(remove || yes || json || !process.stdin.isTTY || !process.stdout.isTTY)
      throw Error('请明确指定 --agent codex、--agent claude、--agent all'+(remove?'。':' 或 --skip-skills。'));
    const suggested=agents.filter(a=>existsSync(agentHome(a)) || (a==='codex' && existsSync(join(homedir(),'.codex'))));
    const choice=suggested.length>1?'all':suggested[0]||'codex';
    const rl=createInterface({input:process.stdin,output:process.stdout});
    try {
      console.log('MindMap · 安装命令行工具、离线编辑器和主题');
      for(const agent of agents)console.log('  '+agent+'  '+skillStatus(agent).dir);
      const answer=(await rl.question('注册技能到 codex / claude / all / none，回车选择 '+choice+' > ')).trim()||choice;
      if(answer!=='none')targets(answer).forEach(a=>selected.add(a));
    } finally { rl.close(); }
  }
  const cli=remove?undefined:planCli(prefix);
  // Check every selected destination before making changes to any of them.
  const skills=[...selected].map(agent=>planSkill(agent,cli && {version:cli.plan.version,cli:cli.plan.cli}));
  const check=dryRun?undefined:cli?.apply();
  const results=skills.map(s=>dryRun?s.plan:s.apply());
  if(json)return console.log(JSON.stringify({dryRun,cli:cli?.plan,check,skills:results}));
  console.log(dryRun?'操作预览，未修改安装目录':remove?'已检查技能移除结果':'MindMap 安装验证通过');
  if(cli) {
    console.log('  mindmap-cli '+cli.plan.version+' · '+cli.plan.bin);
    if(check)console.log('  编辑器 '+check.runtime+' · '+check.themes+' 个主题 · 创建、读取和校验通过');
    if(!cli.plan.onPath)console.log('请将 '+cli.plan.bin+' 加入 PATH。也可使用 node "'+cli.plan.cli+'" 运行命令。');
  }
  const labels={install:'安装',current:'已是当前版本',update:'更新',remove:'移除',absent:'未安装'};
  for(const item of results) {
    console.log('  '+item.agent+' · '+labels[item.action]+' · '+item.dir);
    if('backup' in item && item.backup)console.log('  备份 '+item.backup);
  }
  if(!dryRun && results.length)console.log('请在 Agent 的技能列表中核对 mindmap-open。如未刷新，请重启客户端。');
  if(cli && !dryRun)console.log('试用命令  '+(cli.plan.onPath?'mindmap-cli':'node "'+cli.plan.cli+'"')+' create "项目管理.html" "项目管理"');
}

export function listSkills() {
  return agents.map(skillStatus);
}
