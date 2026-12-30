import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePackResult } from '../scripts/npm-pack.ts';

const pkg={name:'@magic_mindmap/cli',version:'1.0.1'};
const item={...pkg,filename:'magic_mindmap-cli-1.0.1.tgz',files:[{path:'package.json'}],integrity:'sha512-abc'};

test('npm pack understands both the array and npm 12 keyed result',()=>{
  for(const value of [[item],{[pkg.name]:item}])
    assert.deepEqual(parsePackResult(JSON.stringify(value),pkg),item);
});

test('npm pack rejects wrong or ambiguous packages and paths outside the pack directory',()=>{
  for(const value of [null,{},[],[item,item],{other:item},{[pkg.name]:null},{[pkg.name]:item,other:item},
    [{...item,name:'other'}],{[pkg.name]:{...item,version:'1.0.0'}},
    [{...item,filename:'../other.tgz'}],[{...item,filename:'C:\\other.tgz'}]])
    assert.throws(()=>parsePackResult(JSON.stringify(value),pkg),/npm pack --json/);
  assert.throws(()=>parsePackResult('invalid output',pkg),/npm pack --json/);
});
