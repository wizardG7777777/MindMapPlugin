import { pathToFileURL } from 'node:url';
import { basename } from 'node:path';
import { charts, checkBinding } from './chart-api.ts';
export { checkBinding };
import { bindFile, type BindingTransport } from './bind-file.ts';

/** Payload for the host's open_in_codex tool. The caller passes it through privately. */
export async function openEditable(path: string, transport: BindingTransport = 'file') {
  const binding = await bindFile(path, transport);
  return { panel: { placement: 'right', target: { type: 'browser', url: binding.url } }, close: binding.close };
}

if (process.argv[1] && /^open-editable\.(ts|mjs)$/.test(basename(process.argv[1])) && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--check' && process.argv.length === 4) {
    await checkBinding(process.argv[3]);
    console.log('MindMap host preflight OK');
  } else {
    if (process.argv.length !== 3) throw new Error('Usage: open-editable <graph.html> | --check <port>');
    const { url } = await charts.open(process.argv[2]);
    console.log(JSON.stringify({ placement:'right',target:{type:'browser',url} }));
  }
}
