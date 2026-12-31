import { documentEnvelope } from './document-codec.ts';
import { DOCUMENT_FORMAT } from './document.ts';

/** Hosts can decorate a live DOM. Capture only the chart's own data and
 * runtime before mounting React. The strict file parser still validates
 * this snapshot and all reads of the original HTML. */
export function browserEntry(doc:Document,script:HTMLScriptElement|null):string {
  const raw=()=> '<!doctype html>\n'+doc.documentElement.outerHTML;
  // A binding's fallback needs its original resource attributes until
  // restoreEntry has removed the transient URLs.
  if(!script || script.hasAttribute('data-mindmap-runtime'))return raw();
  const formats=doc.head.querySelectorAll<HTMLMetaElement>('meta[name="format"]');
  if(formats.length!==1||formats[0].content!==DOCUMENT_FORMAT)return raw();
  const titles=doc.head.querySelectorAll('title');
  const sections=doc.body.querySelectorAll('section.map');
  const payloads=doc.querySelectorAll('[id="mindmap-data"]');
  const data=payloads[0];
  // Fail closed on ambiguous entries. Preserve the raw JSON text so
  // duplicate keys cannot disappear before validation.
  if(titles.length!==1 || sections.length!==1 || payloads.length!==1 ||
    data.parentElement!==sections[0] || !data.matches('script[type="application/json"]:not([src])'))return raw();
  const src=script.getAttribute('src')??'';
  const release=src.match(/(?:^|\/)runtime\/([\w.-]+)\/app\.js$/)?.[1];
  if(!release || !script.defer)return raw();
  const suffix='runtime/'+release+'/app.css';
  const css=Array.from(doc.head.querySelectorAll('link[rel="stylesheet"]'),el=>el.getAttribute('href')??'')
    .filter(ref=>ref===suffix||ref.endsWith('/'+suffix));
  if(css.length!==1)return raw();
  return documentEnvelope({
    format:DOCUMENT_FORMAT,title:titles[0].textContent??'',lang:doc.documentElement.lang,
    classes:Array.from(sections[0].classList),resources:{scripts:[src],css},
  },(data.textContent??'').trim());
}
