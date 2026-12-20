import React from 'react';
import cat from './pet-cat.svg';
import dog from './pet-dog.svg';
import tabby from './pet-tabby.svg';
import puppy from './pet-puppy.svg';

type Portrait = { index:number; size:number };
const portraits=[cat,dog,tabby,puppy];
function portrait(index:number) {
  const i=Math.abs(index)%portraits.length;
  return {src:portraits[i],species:i%2?'dog':'cat'};
}

// Reuse the same embedded artwork in SVG plots and HTML cards. The image
// never takes focus or becomes a target during drags and box selections.
export function Pet({x,y,size,index}:Portrait & {x:number; y:number}) {
  if(size<=0)return null;
  const {src,species}=portrait(index);
  return <image x={x-size/2} y={y-size/2} width={size} height={size}
    href={src} data-pet={species} aria-hidden="true" pointerEvents="none"/>;
}

export function PetBadge({index,size}:Portrait) {
  const {src,species}=portrait(index);
  return <img className="pet-badge" src={src} width={size} height={size} alt=""
    data-pet={species} draggable={false} aria-hidden="true" style={{pointerEvents:'none'}}/>;
}
