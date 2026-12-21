// Optional integration with a trusted, already built DeepSeek Harness checkout.
// install.mjs provides a fresh user profile, a separate cwd and an installed skill.
import assert from 'node:assert/strict';
import {readFileSync,realpathSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';

const [checkout,dir,source]=process.argv.slice(2);
const fromPreset=createRequire(join(checkout,'packages/preset/agent-preset/package.json'));
const load=name=>import(pathToFileURL(fromPreset.resolve('@deepseek-ai/'+name)).href);
const {Context}=await load('cordis');
const {default:Registry,isModelInvocable,isUserInvocable}=await load('dsh-skill');
const filesystem=await load('dsh-skill-filesystem');
const ctx=new Context();
try {
  await ctx.plugin(Registry);
  await ctx.plugin(filesystem,{watch:false});
  const options={cwd:process.cwd()};
  const catalog=await ctx.skills.list(options);
  assert.equal(catalog.filter(s=>s.name==='mindmap-open').length,1);
  const skill=await ctx.skills.get('mindmap-open',options);
  assert.equal(skill?.source,source);
  assert.equal(realpathSync(skill.path),realpathSync(join(dir,'SKILL.md')));
  assert.ok(isModelInvocable(skill) && isUserInvocable(skill));
  assert.match(skill.content,/mindmap-cli open/);
  assert.match(skill.content,/\]\(references\/file-interface\.md\)/);
  assert.equal(skill.resourceBase.kind,'directory');
  assert.match(readFileSync(join(skill.resourceBase.path,'references/file-interface.md'),'utf8'),/revision/);
  console.log('PASS: DeepSeek Harness',source,'catalog, model/user invocation, instructions and local reference');
} finally {
  await ctx.fiber.dispose();
}
