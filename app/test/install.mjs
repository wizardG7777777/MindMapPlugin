// Exercise the consumer's actual npx invocation outside the source tree.
// Redirect all persistent state before the first installer process starts.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo=fileURLToPath(new URL('../../',import.meta.url));
const work=realpathSync(mkdtempSync(join(tmpdir(),'mindmap 安装-')));
const profile=join(work,'user'),prefix=join(work,'global'),cache=join(work,'cache');
const win=process.platform==='win32';
const bin=win?prefix:join(prefix,'bin');
const npm=process.env.npm_execpath;
const npx=join(dirname(npm),'npx-cli.js');
const data=join(profile,'data');
const env={...process.env,HOME:profile,USERPROFILE:profile,MINDMAP_DATA_HOME:data,
  npm_config_prefix:prefix,npm_config_cache:cache,npm_config_offline:'true',
  npm_config_ignore_scripts:'true',npm_config_update_notifier:'false',PATH:bin+delimiter+process.env.PATH};
const read=file=>readFileSync(file,'utf8');
const json=file=>JSON.parse(read(file));
const pkg=json(join(repo,'package.json'));
const [name]=Object.keys(pkg.bin);
const shim=join(bin,name+(win?'.cmd':''));
const codex=join(profile,'.agents/skills/mindmap-open');
const claude=join(profile,'.claude/skills/mindmap-open');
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
    const [packed]=JSON.parse(node([npm,'pack','--json','--pack-destination',work,'--ignore-scripts'],0,repo));
    filename=packed.filename;
  }
  const init=(...args)=>[npx,'--offline','--yes','./'+filename,'init',...args,'--json'];
  // The actual command must be one invocation with an initially empty npx cache.
  const first=JSON.parse(node(init('--agent','all')));
  assert.equal(first.cli.onPath,true);
  assert.equal(first.cli.action,'install');
  assert.equal(first.check.verified,true);
  assert.equal(first.check.themes,7);
  assert.equal(first.check.home,data);
  assert.deepEqual(first.skills.map(s=>s.dir),[codex,claude]);
  const cli=first.cli.cli;
  assert.equal(cli,join(prefix,...win?[]:['lib'],'node_modules',pkg.name,pkg.bin[name]));
  for(const dir of [codex,claude]) {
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
  const second=JSON.parse(node(init('--agent','all','--yes')));
  assert.equal(second.cli.action,'current');
  assert.deepEqual(second.skills.map(s=>s.action),['current','current']);
  assert.equal(statSync(join(codex,'SKILL.md')).mtimeMs,stamp);
  console.log('PASS: offline npx, persistent CLI after cache removal, resources, both skills and repeat install');

  const invoke=(...args)=>[cli,...args,'--json'];
  const fail=(...args)=>node(invoke(...args),2);
  assert.match(fail('init'),/--agent/);
  assert.match(fail('init','--agent','codex','--skip-skills'),/--skip-skills/);
  assert.match(fail('init','--agent','missing'),/--agent/);
  const plan=JSON.parse(node(invoke('skills','remove','--agent','all','--dry-run')));
  assert.ok(plan.dryRun && existsSync(codex) && existsSync(claude));
  const removed=command('skills','remove','--agent','claude','--json');
  assert.equal(removed.skills[0].action,'remove');
  assert.ok(!existsSync(claude) && existsSync(codex));
  assert.equal(command('skills','list')[1].state,'absent');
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
  assert.deepEqual(command('skills','list').map(s=>s.state),['modified','unmanaged']);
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
  node([npm,'uninstall','--global','--prefix',prefix,'--ignore-scripts',pkg.name]);
  assert.ok(!existsSync(shim) && !existsSync(cli));
  assert.ok(existsSync(join(work,'new.html')) && existsSync(join(data,'registry.json')));
  console.log('PASS: PATH warning, command collision and uninstall preserve user documents and resources');
} finally {
  rmSync(work,{recursive:true,force:true});
}
