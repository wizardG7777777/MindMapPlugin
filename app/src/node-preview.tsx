import React, { useEffect, useState } from 'react';
import Markdown,{defaultUrlTransform} from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';

const imageWarning = '图片无法显示：此处应有一张图片，但资源已失效或无法加载。';
function ImagePreview({ src, alt }: { src?: string; alt?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  return failed || !src ? <span className="image-warning">{imageWarning}</span> : <img src={src} alt={alt ?? ''} onError={() => setFailed(true)} />;
}
export function Preview({ source, hideImages, base, images }: { images?:Record<string,string>; source: string; hideImages: boolean; base: string | null }) {
  return <Markdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex]}
    urlTransform={(url,key)=>key==='src'&&images&&Object.hasOwn(images,url)?images[url]:defaultUrlTransform(url)}
    components={{ img: ({ src, alt }) => {
      if (hideImages) return null;
      let resolved: string | undefined;
      try { resolved = /^(https?:|data:image\/)/i.test(src ?? '') ? src : base ? new URL(src ?? '', base).href : undefined; } catch { /* Fixed failure preview. */ }
      return <ImagePreview src={resolved} alt={alt} />;
    } }}>{source}</Markdown>;
}

export function ExpandIcon() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d="M4 20 20 4M12 4h8v8M4 12v8h8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>;
}
