// npm 10/11 return an array. npm 12 keys each result by its full package name.
// All callers pack one known package, never a workspace or an arbitrary path.
export function parsePackResult(output:string, expected:{name:string,version:string}) {
  let result;
  try { result=JSON.parse(output); }
  catch { throw Error('npm pack --json 未返回有效的 JSON。'); }
  const {name,version}=expected;
  const packed=Array.isArray(result) ? (result.length===1 ? result[0] : undefined) :
    result && typeof result==='object' && Object.keys(result).length===1 && Object.hasOwn(result,name) ? result[name] : undefined;
  if(!packed || packed.name!==name || packed.version!==version)
    throw Error('npm pack --json 未返回预期的包 '+name+'@'+version+'。');
  const filename=name.replace(/^@/,'').replace('/','-')+'-'+version+'.tgz';
  if(packed.filename!==filename || /[/\\]/.test(filename))
    throw Error('npm pack --json 返回了非预期的安装包文件名。');
  return packed as {name:string,version:string,filename:string,files:{path:string}[],integrity:string};
}
