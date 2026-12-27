// Local static equivalent of the public site. No routes accept document content.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import {locales} from '../../app/scripts/showcase-i18n.ts';
const site = new URL('../../site/', import.meta.url);
const pkg = JSON.parse(await readFile(new URL('../package.json', site), 'utf8'));
const archive = pkg.name.replace(/^@/, '').replace('/', '-') + '-' + pkg.version + '.tgz';
const config = JSON.parse(await readFile(new URL('vercel.json', site), 'utf8'));
export const files = {
  'index.html': 'text/html',
  'catalog.js': 'text/javascript',
  'languages.js': 'text/javascript',
  'showcase.js': 'text/javascript',
  'styles.css': 'text/css',
  'favicon.svg': 'image/svg+xml',
  ...Object.fromEntries(locales.filter(c=>c!=='zh-CN').map(c=>['demo-'+c+'.html','text/html'])),
  'demo.html': 'text/html',
  [archive]: 'application/octet-stream',
};
export async function serve() {
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://localhost').pathname;
    for (const route of config.routes) {
      if (
        !new RegExp('^' + route.src + '$').test(path) ||
        (route.methods && !route.methods.includes(req.method))
      )
        continue;
      for (const [key, value] of Object.entries(route.headers || {})) res.setHeader(key, value);
      if (route.status) {
        res.writeHead(route.status).end();
        return;
      }
    }
    const name = path === '/' ? 'index.html' : path.slice(1);
    if (!Object.hasOwn(files, name) || !['GET', 'HEAD'].includes(req.method)) {
      res.writeHead(404).end();
      return;
    }
    try {
      const bytes = await readFile(new URL(name, site));
      res.writeHead(200, { 'Content-Type': files[name] + '; charset=utf-8' }).end(bytes);
    } catch {
      res.writeHead(404).end('Run npm run build:site first');
    }
  });
  // Some Windows systems allocate browser-blocked ports such as 5060 from listen(0).
  for(let n=0; ;n++){
    try {
      await new Promise((resolve,reject)=>{
        server.once('error',reject).listen(30000+Math.floor(Math.random()*30000),'127.0.0.1',()=>{
          server.off('error',reject);
          resolve();
        });
      });
      break;
    }catch(err){
      if(n>=15||!['EADDRINUSE','EACCES'].includes(err.code))throw err;
    }
  }
  return { url: 'http://127.0.0.1:' + server.address().port + '/', close: () => server.close() };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) console.log((await serve()).url);
