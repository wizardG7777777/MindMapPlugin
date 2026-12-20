import React from 'react';
import type { NaturePalette } from './chart-palettes.ts';

const motifs = {
  sky: <><path d="M3 10 21 3l-6 18-4-8-8-3Z" fill="currentColor" fillOpacity=".16"/>
    <path d="M11 13 21 3M3 16l4-2M4 21l4-4"/></>,
  ocean: <><path d="M12 3 4 14h8ZM15 8v6h5Z" fill="currentColor" fillOpacity=".23"/>
    <path d="m3 17 3 3h12l3-3Z" fill="currentColor"/></>,
  forest: <><path d="m10 2-5 8h2l-5 8h16l-5-8h2Z" fill="currentColor" fillOpacity=".18"/>
    <path d="M10 18v4m7-16 4 6h-2l3 6h-2"/></>,
  warm: <><circle cx="12" cy="12" r="5.2" fill="currentColor" fillOpacity=".37"/>
    <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/></>,
};
export function NatureIcon({palette}:{palette:NaturePalette}) {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{motifs[palette]}</svg>;
}
