import { pathToFileURL } from 'node:url';
import { bindFile } from './bind-file.ts';

/** Payload for the host's open_in_codex tool. The caller passes it through privately. */
export async function openEditable(path: string) {
  const binding = await bindFile(path);
  return { panel: { placement: 'right', target: { type: 'browser', url: binding.url } }, close: binding.close };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 3) throw new Error('Usage: open-editable <graph.html>');
  const { panel } = await openEditable(process.argv[2]);
  console.log(JSON.stringify(panel));
}
