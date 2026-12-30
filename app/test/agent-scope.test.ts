import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { getSupportedAgents } from 'skills';
import { agentCatalog, resolveTargets } from '../scripts/agent-catalog.ts';
import { probeSkills, type SkillTarget } from '../scripts/agent-skills.ts';

// The remove preview exercises setup's target selection without npm, a prior
// build or permission to write anything. No real profile files are involved.
const root=fileURLToPath(new URL('../../',import.meta.url));
const home=join(root,'..','restricted-'+randomUUID());
const shared=join(home,'.agents','skills');
function preview(allowed:string,...args:string[]) {
  const p=spawnSync(process.execPath,['--permission','--allow-fs-read='+root,
    '--allow-fs-read='+allowed+'*','app/scripts/mindmap.ts','skills','remove',...args,'--dry-run','--json'],{
    cwd:root,encoding:'utf8',windowsHide:true,
    env:{...process.env,HOME:home,USERPROFILE:home,DSH_AGENTS_HOME:'',DSH_HOME:''},
  });
  assert.equal(p.status,0,p.error?.message||p.stderr);
  return JSON.parse(p.stdout);
}

test('explicit Codex and custom directories work without read access to other clients',async()=>{
  const codex=preview(shared,'--agent','codex');
  assert.equal(codex.skills.length,1);
  assert.equal(codex.skills[0].dir,join(shared,'mindmap-open'));
  assert.equal(codex.warnings,undefined);
  const custom=join(home,'manual','skills');
  const manual=preview(custom,'--skills-dir',custom);
  assert.equal(manual.skills[0].dir,join(custom,'mindmap-open'));
  assert.equal(manual.warnings,undefined);
  const direct=await agentCatalog(['codex']);
  assert.equal(direct.agents[0].globalSkillsDir,getSupportedAgents().find(a=>a.id==='codex')?.globalSkillsDir);
});

test('restricted automatic discovery still previews the shared target and explains omissions',()=>{
  const auto=preview(shared,'--agent','auto');
  assert.equal(auto.skills.length,1);
  assert.equal(auto.skills[0].dir,join(shared,'mindmap-open'));
  assert.match(auto.warnings.join(' '),/权限/);
});

test('only optional permission errors may be skipped, including after merging duplicate targets',async()=>{
  const catalog=await agentCatalog(['codex']);
  const dir=join(home,'client','skills');
  catalog.agents.push({id:'client',name:'Client',projectSkillsDir:'skills',globalSkillsDir:dir,detected:true});
  const denied=Object.assign(Error('denied'),{code:'EPERM'});
  const inspect=(target:SkillTarget)=>{
    if(target.skillsDir===dir)throw denied;
    return target.agent;
  };
  const warnings:string[]=[];
  const automatic=resolveTargets(catalog,['auto'],[]);
  assert.deepEqual(probeSkills(automatic,inspect,warnings),['shared']);
  assert.equal(warnings.length,1);
  assert.ok(warnings[0].includes(dir));
  const explicit=resolveTargets(catalog,['auto','client'],[]);
  assert.throws(()=>probeSkills(explicit,inspect,warnings),denied);
  const alias=resolveTargets(catalog,['auto'],[dir]);
  assert.throws(()=>probeSkills(alias,inspect,warnings),denied);
  assert.throws(()=>probeSkills(automatic,()=>{throw denied},warnings),denied);
  assert.throws(()=>probeSkills(automatic.slice(1),()=>{throw Error('conflict')},warnings),/conflict/);
});
