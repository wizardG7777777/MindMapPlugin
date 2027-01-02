// Exercise the consumer's actual npx invocation outside the source tree.
// Redirect all persistent state before the first installer process starts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePackResult } from '../scripts/npm-pack.ts';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const work=realpathSync(mkdtempSync(join(tmpdir(),'mindmap 安装-')));
const profile=join(work,'user'),prefix=join(work,'global'),cache=join(work,'cache');
const win=process.platform==='win32';
const bin=win?prefix:join(prefix,'bin');
const npm=process.env.npm_execpath;
const npx=join(dirname(npm),'npx-cli.js');
const data=join(profile,'data');
// Isolate every Agent-specific home/config override, not just HOME.
const system=Object.fromEntries(Object.entries(process.env).filter(([key])=>
  /^(systemroot|windir|comspec|pathext|temp|tmp|tmpdir|lang|lc_all|term|path)$/i.test(key)));
const env={...system,HOME:profile,USERPROFILE:profile,MINDMAP_DATA_HOME:data,
  APPDATA:join(profile,'roaming'),LOCALAPPDATA:join(profile,'local'),
  DO_NOT_TRACK:'1',DISABLE_TELEMETRY:'1',
  npm_config_prefix:prefix,npm_config_cache:cache,npm_config_offline:'true',
  npm_config_ignore_scripts:'true',npm_config_update_notifier:'false',PATH:bin+delimiter+process.env.PATH};
const read=file=>readFileSync(file,'utf8');
const json=file=>JSON.parse(read(file));
const pkg=json(join(repo,'package.json'));
const [name]=Object.keys(pkg.bin);
const shim=join(bin,name+(win?'.cmd':''));
const codex=join(profile,'.agents/skills/mindmap-open');
const claude=join(profile,'.claude/skills/mindmap-open');
const trae=join(profile,'.trae/skills/mindmap-open');
function run(program,args,status=0,cwd=work,options=env) {
  const p=spawnSync(program,args,{cwd,env:options,windowsHide:true,timeout:90000,encoding:'utf8'});
  assert.equal(p.status,status,p.error?.message||p.stderr||p.stdout);
  return (status?p.stderr:p.stdout).trim();
}
const node=(args,...rest)=>run(process.execPath,args,...rest);
const command=(...args)=>JSON.parse(win ?
  run(process.env.ComSpec||'cmd.exe',['/d','/s','/c',name+'.cmd',...args]) : run(name,args));
try {
  mkdirSync(profile);
  const archive=process.argv[2];
  let filename;
  if(archive) {
    filename='local.tgz';
    copyFileSync(resolve(archive),join(work,filename));
  } else {
    node([npm,'run','build'],0,repo,process.env);
    const packed=parsePackResult(node([npm,'pack','--json','--pack-destination',work,'--ignore-scripts'],0,repo),pkg);
    filename=packed.filename;
  }
  const init=(...args)=>[npx,'--offline','--yes','./'+filename,'init',...args,'--json'];
  // The actual command must be one invocation with an initially empty npx cache.
  for(const dir of ['.codex','.cursor','.claude','.trae','.dsh'])mkdirSync(join(profile,dir));
  const first=JSON.parse(node(init()));
  assert.equal(first.service.running,true);
  assert.equal(first.service.autostart,true);
  assert.ok(first.service.startup.startsWith(profile));
  assert.ok(existsSync(first.service.startup));
  assert.deepEqual(command('service','status'),first.service);
  assert.equal(first.cli.onPath,true);
  assert.equal(first.cli.action,'install');
  assert.equal(first.check.verified,true);
  assert.equal(first.check.themes,7);
  assert.equal(first.check.home,data);
  for(const id of ['codex','cursor','claude-code','trae','deepseek-harness'])assert.ok(first.detected.includes(id));
  assert.deepEqual(first.skills.map(s=>s.dir),[codex,claude,trae]);
  assert.ok(first.skills[0].agents.includes('codex') && first.skills[0].agents.includes('cursor'));
  assert.ok(first.skills[0].agents.includes('deepseek-harness'));
  assert.ok(!existsSync(join(profile,'.dsh','skills')));
  if(process.env.MINDMAP_TEST_DSH) {
    const probe=[join(repo,'app/test/dsh-skills.mjs'),resolve(process.env.MINDMAP_TEST_DSH)];
    const dedicated=join(profile,'.dsh','skills');
    console.log(node([...probe,codex,'user-agents']));
    command('init','--skills-dir',dedicated,'--json');
    console.log(node([...probe,join(dedicated,'mindmap-open'),'user-dsh']));
    command('skills','remove','--skills-dir',dedicated,'--json');
    assert.ok(existsSync(join(codex,'SKILL.md')));
  }
  const cli=first.cli.cli;
  assert.equal(cli,join(prefix,...win?[]:['lib'],'node_modules',pkg.name,pkg.bin[name]));
  // Reproduce an Agent sandbox, including an inaccessible client on PATH.
  // Only the CLI installation and the selected shared skill may be read.
  const denied=join(profile,'Library','Application Support','Antigravity');
  const limited={...env,PATH:denied+delimiter+bin,npm_config_user_agent:'npm/12.2.3'};
  const previewArgs=[cli,'init','--agent','codex','--dry-run','--json'];
  const allowed=['--permission','--allow-fs-read='+prefix];
  const result=JSON.parse(node([...allowed,'--allow-fs-read='+dirname(codex),...previewArgs],0,work,limited));
  assert.deepEqual(result.skills.map(item=>item.dir),[codex]);
  assert.ok(result.warnings.some(text=>text.includes(denied)));
  assert.ok(!result.warnings.some(text=>text.includes('自动检测')));
  const rejected=JSON.parse(node([...allowed,...previewArgs],2,work,limited));
  assert.equal(rejected.code,'ERR_ACCESS_DENIED');
  assert.match(rejected.stage,/^skills /);
  assert.match(rejected.hint,/--skills-dir/);
  assert.equal(rejected.stack,undefined);
  // Simulate invalid output from npm. Never call install or reference a real prefix.
  const badNpm=join(work,'npm-cli.js');
  writeFileSync(badNpm,"if(process.argv[2]!=='pack')process.exit(1); console.log('{}')");
  const bad=JSON.parse(node([cli,'init','--agent','codex','--prefix',join(work,'bad'),'--json'],2,work,
    {...env,PATH:join(work,'bad'),npm_execpath:badNpm,MINDMAP_DEBUG:'1',npm_config_user_agent:'npm/12.2.3'}));
  assert.equal(bad.stage,'npm pack --json');
  assert.equal(bad.node,process.version);
  assert.equal(bad.npm,'12.2.3');
  assert.match(bad.stack,/parsePackResult/);
  assert.ok(!existsSync(join(work,'bad')));
  console.log('PASS: restricted Codex preview, explicit permission failures and npm pack diagnostics');
  if(!archive) {
    // Cross-check discovery with the upstream CLI on build hosts. Consumers
    // only need Node and npm to test a prebuilt archive.
    const skillsCli=join(repo,'app/node_modules/skills/bin/cli.mjs');
    const listed=JSON.parse(node([skillsCli,'ls','--global','--json']));
    assert.ok(listed.some(s=>s.name==='mindmap-open' && s.scope==='global'));
    console.log('PASS: skills ls -g discovers mindmap-open');
  }
  for(const dir of [codex,claude,trae]) {
    const skill=read(join(dir,'SKILL.md'));
    assert.match(skill,/^---\r?\nname: mindmap-open\r?\ndescription: /);
    assert.match(skill,/mindmap-cli open/);
    assert.ok(skill.includes('](references/file-interface.md)'));
    assert.ok(!skill.includes('../../docs/'));
    assert.match(read(join(dir,'references/file-interface.md')),/revision/);
    assert.equal(json(join(dir,'.mindmap-install.json')).cli,cli);
  }
  rmSync(cache,{recursive:true,force:true});
  assert.equal(command('doctor').state,'ready');
  assert.equal(command('create','new.html','Example').chart.title,'Example');
  assert.equal(command('validate','new.html').valid,true);
  const stamp=statSync(join(codex,'SKILL.md')).mtimeMs;
  const second=JSON.parse(node(init('--agent','auto','--yes')));
  assert.equal(second.service.pid,first.service.pid);
  if(win){
    assert.equal(command('service','stop').running,false);
    // Exercise the actual login shortcut, including paths with CJK and spaces.
    const ps=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe');
    run(ps,['-NoProfile','-NonInteractive','-Command',
      '$ErrorActionPreference="Stop"; Start-Process -FilePath $env:MM_TEST_LOGIN -WindowStyle Hidden'],
      0,work,{...env,MM_TEST_LOGIN:first.service.startup});
    let restarted;
    for(let i=0;i<25&&!restarted?.running;i++){
      await new Promise(r=>setTimeout(r,250));
      restarted=command('service','status');
    }
    assert.equal(restarted.running,true);
    assert.notEqual(restarted.pid,first.service.pid);
    assert.equal(restarted.port,first.service.port);
    console.log('PASS: installed Windows login shortcut restarted service on the same port');
  }
  assert.equal(second.cli.action,'current');
  assert.deepEqual(second.skills.map(s=>s.action),['current','current','current']);
  assert.equal(statSync(join(codex,'SKILL.md')).mtimeMs,stamp);
  console.log('PASS: offline npx, persistent CLI after cache removal, auto-detection, shared directories and repeat install');

  const invoke=(...args)=>[cli,...args,'--json'];
  const fail=(...args)=>node(invoke(...args),2);
  const catalog=command('skills','agents','--json');
  const globalAgents=catalog.agents.filter(a=>a.globalSkillsDir);
  assert.ok(globalAgents.length>60);
  assert.ok(globalAgents.every(a=>a.globalSkillsDir.startsWith(profile)));
  const empty=join(work,'empty-user');
  mkdirSync(empty);
  const previewEmpty=JSON.parse(node(invoke('init','--dry-run'),0,work,{...env,HOME:empty,USERPROFILE:empty}));
  assert.deepEqual(previewEmpty.skills.map(s=>s.dir),[join(empty,'.agents/skills/mindmap-open')]);
  assert.ok(!previewEmpty.detected.includes('deepseek-harness'));
  const dshEnv={...env,HOME:empty,USERPROFILE:empty,DSH_HOME:'~/custom harness',DSH_AGENTS_HOME:'~/custom agents'};
  const dsh=JSON.parse(node(invoke('init','--agent','dsh','--dry-run'),0,work,dshEnv));
  assert.ok(dsh.detected.includes('deepseek-harness'));
  assert.deepEqual(dsh.skills.map(s=>s.dir),[join(empty,'custom agents/skills/mindmap-open')]);
  const explicit=command('init','--agent','deepseek-harness,codex','--dry-run','--json');
  assert.deepEqual(explicit.skills.map(s=>s.dir),[codex]);
  assert.ok(!existsSync(join(empty,'.agents')));
  const shared=command('init','--agent','cursor','codex','--dry-run','--json');
  assert.deepEqual(shared.skills.map(s=>s.agents),[['cursor','codex']]);
  assert.match(fail('skills','remove'),/--agent/);
  assert.match(fail('init','--agent','codex','--skip-skills'),/--skip-skills/);
  assert.match(fail('init','--agent','missing'),/--agent/);
  assert.match(fail('init','--agent','replit'),/--skills-dir/);
  assert.match(fail('init','--select'),/--select/);
  const custom=join(work,'自定义 Agent','skills');
  const manual=command('init','--agent','auto,codebuddy','--agent','gemini-cli','--skills-dir',custom,'--json');
  assert.equal(manual.skills.length,5);
  assert.ok(existsSync(join(custom,'mindmap-open/SKILL.md')));
  assert.ok(existsSync(join(profile,'.codebuddy/skills/mindmap-open/SKILL.md')));
  assert.equal(command('skills','remove','--skills-dir',custom,'--json').skills[0].action,'remove');
  assert.ok(!existsSync(join(custom,'mindmap-open')));
  assert.equal(command('skills','remove','--agent','codebuddy','--json').skills[0].action,'remove');
  const override=join(work,'alternate-claude');
  const alternate=JSON.parse(node(invoke('init','--agent','claude-code','--dry-run'),0,work,{...env,CLAUDE_CONFIG_DIR:override}));
  assert.equal(alternate.skills[0].dir,join(override,'skills/mindmap-open'));
  const plan=JSON.parse(node(invoke('skills','remove','--agent','all','--dry-run')));
  assert.equal(plan.skills.length,new Set(globalAgents.map(a=>a.globalSkillsDir)).size);
  assert.ok(!existsSync(join(profile,'.trae-cn')));
  // Exercise every distinct user target without creating directories in the actual home.
  const full=command('init','--agent','all','--json');
  assert.equal(full.skills.length,plan.skills.length);
  for(const agent of globalAgents) {
    assert.ok(existsSync(join(agent.globalSkillsDir,'mindmap-open','SKILL.md')),agent.id);
  }
  assert.equal(command('skills','remove','--agent','all','--json').skills.length,full.skills.length);
  for(const agent of globalAgents)assert.ok(!existsSync(join(agent.globalSkillsDir,'mindmap-open')));
  command('init','--agent','codex,claude,trae','--json');
  console.log('PASS:',globalAgents.length,'global Agent IDs covered by',full.skills.length,'directories, then removed');
  console.log('PASS: empty profile, manual additions, custom path, user config override and project-only exclusion');
  assert.ok(plan.dryRun && existsSync(codex) && existsSync(claude));
  const removed=command('skills','remove','--agent','claude','--json');
  assert.equal(removed.skills[0].action,'remove');
  assert.ok(!existsSync(claude) && existsSync(codex));
  assert.equal(command('skills','list').find(s=>s.dir===claude).state,'absent');
  assert.equal(command('init','--skip-skills','--json').skills.length,0);
  assert.ok(!existsSync(claude));
  const marker=join(codex,'.mindmap-install.json');
  writeFileSync(marker,JSON.stringify({...json(marker),version:'0.0.1'}));
  const updated=command('init','--agent','codex','--json').skills[0];
  assert.equal(updated.action,'update');
  assert.equal(json(join(updated.backup,'.mindmap-install.json')).version,'0.0.1');
  writeFileSync(join(codex,'SKILL.md'),'custom');
  assert.match(fail('init','--agent','all'),/保留/);
  assert.match(fail('skills','remove','--agent','codex'),/保留/);
  assert.equal(read(join(codex,'SKILL.md')),'custom');
  assert.ok(!existsSync(claude));
  mkdirSync(claude,{recursive:true});
  writeFileSync(join(claude,'SKILL.md'),'unmanaged');
  assert.match(fail('init','--agent','claude'),/保留/);
  assert.equal(read(join(claude,'SKILL.md')),'unmanaged');
  const states=command('skills','list');
  assert.equal(states.find(s=>s.dir===codex).state,'modified');
  assert.equal(states.find(s=>s.dir===claude).state,'unmanaged');
  console.log('PASS: explicit targets, dry run, skip, removal, upgrade backup and custom file protection');

  const other=join(work,'other');
  // A subsequent init from the installed CLI must retain a custom prefix
  // even if the new terminal has a different npm default.
  const changed={...env,npm_config_prefix:other};
  const retained=JSON.parse(node(invoke('init','--skip-skills','--dry-run'),0,work,changed));
  assert.equal(retained.cli.cli,cli);
  assert.equal(retained.cli.action,'current');
  const isolated={...env,PATH:join(work,'empty-path'),MINDMAP_DATA_HOME:join(other,'data')};
  const preview=JSON.parse(node(invoke('init','--skip-skills','--prefix',other,'--dry-run'),0,work,isolated));
  assert.equal(preview.cli.onPath,false);
  assert.ok(!existsSync(other));
  const collision=join(preview.cli.bin,name+(win?'.cmd':''));
  mkdirSync(preview.cli.bin,{recursive:true});
  writeFileSync(collision,'foreign command');
  assert.match(node(invoke('init','--skip-skills','--prefix',other),2,work,isolated),/同名命令/);
  assert.equal(read(collision),'foreign command');
  assert.ok(!existsSync(preview.cli.cli));
  assert.equal(command('service','remove').installed,false);
  assert.ok(!existsSync(first.service.startup));
  const skipped=command('init','--skip-skills','--skip-service','--json');
  assert.equal(skipped.service,undefined);
  assert.equal(command('service','status').installed,false);
  assert.ok(!existsSync(first.service.startup));
  console.log('PASS: --skip-service leaves the file service and login item uninstalled');
  node([npm,'uninstall','--global','--prefix',prefix,'--ignore-scripts',pkg.name]);
  assert.ok(!existsSync(shim) && !existsSync(cli));
  assert.ok(existsSync(join(work,'new.html')) && existsSync(join(data,'registry.json')));
  console.log('PASS: PATH warning, command collision and uninstall preserve user documents and resources');
} finally {
  if(existsSync(shim)&&existsSync(join(data,'file-service','settings.json')))command('service','remove');
  rmSync(work,{recursive:true,force:true});
}
