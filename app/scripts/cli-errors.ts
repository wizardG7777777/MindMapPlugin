export function accessDenied(error:unknown) {
  return ['EPERM','EACCES','EROFS','ERR_ACCESS_DENIED'].includes((error as NodeJS.ErrnoException)?.code??'');
}

type Failure=NodeJS.ErrnoException & {stage?:string,hint?:string};

// Keep the original stack and the innermost failed step when calls are nested.
export function atStage<T>(stage:string,run:()=>T,permissionHint?:string):T {
  try { return run(); }
  catch(error) {
    if(error instanceof Error) {
      const failure=error as Failure;
      failure.stage??=stage;
      if(accessDenied(error))failure.hint??=permissionHint;
    }
    throw error;
  }
}

export function failureDetails(error:unknown,action:string,npm?:string) {
  const e:Failure=error instanceof Error ? error : Error(String(error));
  return {
    error:e.message,stage:e.stage??action,code:e.code,node:process.version,npm,hint:e.hint,
    stack:process.env.MINDMAP_DEBUG==='1'?e.stack:undefined,
  };
}
