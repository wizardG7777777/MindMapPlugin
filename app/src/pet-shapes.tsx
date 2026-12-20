import React from 'react';

type Anchor={x:number;y:number;index:number};
type Face=Anchor & {size:number};
type Rim=Anchor & {width:number};
const species=(index:number)=>index%2?'dog':'cat';
const cocoa='#503032', cream='#fff6df';

// Render outside the scrolling fields so editing and measuring a card never
// depend on the natural width of an illustration.
export function PetFrame({index}:{index:number}){
  return <div className="pet-frame" data-fur={index%4} aria-hidden="true">
    <svg className="card-ears" viewBox="0 -20 100 40" preserveAspectRatio="none">
      <PetEars x={50} y={0} width={96} height={19} color="var(--fur)" index={index}/>
    </svg>
    <svg className="card-face" viewBox="-50 -22 100 44">
      <PetFeatures x={0} y={0} size={100} index={index}/>
    </svg>
    <svg className="card-feet" viewBox="-50 -11 100 22">
      <PetFeet x={0} y={0} width={98} index={index}/>
    </svg>
  </div>;
}

// No face outline here. The underlying mark supplies the animal's body.
export function PetFeatures({x,y,index,size}:Face) {
  if(!(size>0))return null;
  const dog=index%2!==0, smile=index%4===2, wink=index%4===3;
  const tiny=size<16;
  return <g transform={`translate(${x} ${y}) scale(${size/100})`} pointerEvents="none"
    aria-hidden="true" data-pet={species(index)} data-anatomy="face" stroke="none" fill={cocoa}>
    <ellipse cy={dog?8:9} rx={dog?23:19} ry={dog?14:11} fill={cream}/>
    {[-1,1].map(side=><g key={side} transform={'scale('+side+' 1)'}>
      {!tiny&&<ellipse cx="34" cy="7" rx="10" ry="5.5" fill="#ff9691" stroke="#ffe6cf" strokeWidth="1.5"/>}
      {smile||wink&&side===1?<path d="M17-6q7-13 15 0" fill="none" stroke={cocoa} strokeWidth="5" strokeLinecap="round"/>:<>
        <ellipse cx="24" cy="-7" rx={tiny?7:6} ry={tiny?9:8} stroke={cream} strokeWidth="2.2"/>
        {!tiny&&<ellipse cx="22.5" cy="-10" rx="2.2" ry="2" fill="white"/>}
      </>}
      {!dog&&!tiny&&<path d="M39 1l10-3m-9 10 9 2" stroke={cocoa} strokeWidth="2.6" strokeLinecap="round"/>}
    </g>)}
    {dog&&!tiny&&<path d="M-7 10Q-7 21 0 21T7 10" stroke={cocoa} strokeWidth="2.3" fill="#ff8998"/>}
    <path d="M-10 9Q-6 15 0 7Q6 15 10 9M0 7V4" fill="none" stroke={cocoa} strokeWidth={tiny?4:3.2} strokeLinecap="round"/>
    <path d={dog?'M-7 0C-7-5 7-5 7 0Q0 12-7 0':'M-5 1Q0-2 5 1L0 6Z'}/>
  </g>;
}

export function PetEars({x,y,index,width,height=width*.23,color}:Rim & {height?:number;color:string}) {
  if(!(width>0&&height>0))return null;
  const dog=index%2!==0;
  return <g aria-hidden="true" data-pet={species(index)} data-anatomy="ears" pointerEvents="none"
    transform={`translate(${x} ${y}) scale(${width/100} ${height/23})`} strokeLinejoin="round" strokeLinecap="round">
    {[-1,1].map(side=><g key={side} transform={'scale('+side+' 1)'}>
      {dog?<><path d="M16 0Q24-16 38-11C46-8 55 17 44 21Q32 26 28 8L25 1"
        fill={'color-mix(in srgb, '+color+' 54%, #763b2e)'} stroke="#704235" strokeWidth="2.7"/>
        <path d="M33-5q7 0 9 13" stroke="#fff4da" strokeOpacity=".62" strokeWidth="3" fill="none"/></>:
        <><path d="M13 2Q22-12 39-21Q45-24 46 3" fill={color} stroke="color-mix(in srgb, currentColor 75%, #512c22)"
          color={color} strokeWidth="2.6"/>
        <path d="M26-2Q32-10 40-13L41-1Z" fill="#ffb1a7" stroke={cream} strokeWidth="1.8"/></>}
    </g>)}
  </g>;
}

export function PetFeet({x,y,index,width}:Rim) {
  if(!(width>0))return null;
  return <g aria-hidden="true" data-pet={species(index)} data-anatomy="paws" pointerEvents="none"
    transform={`translate(${x} ${y}) scale(${width/100})`} stroke="#794838" strokeWidth="2.4" strokeLinecap="round">
    {[-24,24].map(dx=><g key={dx} transform={'translate('+dx+' 0)'}>
      <path d="M-13 1Q-12-9 0-9Q12-9 13 1Q13 10 0 9Q-13 10-13 1Z" fill={cream}/>
      {width>=28&&<path d="M-4 8V4M4 8V4" fill="none"/>}
    </g>)}
  </g>;
}

// Areas of the two closed Bézier silhouettes in local units, before strokes.
// Map the nominal circle area to actual fur area, including the ears.
const heads=[
  {path:'M-44 -17 Q-46 -54 -37 -51 Q-20 -45 -12 -35 Q0 -38 12 -35 Q20 -45 37 -51 Q46 -54 44 -17 C62 17 45 48 0 48 C-45 48 -62 17 -44 -17 Z',area:8048.9},
  {path:'M-43 8 C-57 13 -59 1 -54 -16 Q-48 -43 -26 -40 Q0 -50 26 -40 Q48 -43 54 -16 C59 1 57 13 43 8 C48 36 28 48 0 48 C-28 48 -48 36 -43 8 Z',area:8183.4},
];
export function PetHead({x,y,size,index,color}:Face & {color:string}) {
  if(!(size>0))return null;
  const dog=index%2!==0, {area,path}=heads[dog?1:0];
  const scale=size*.5*Math.sqrt(Math.PI/area);
  const edge='color-mix(in srgb, '+color+' 48%, #61372c)';
  const dark='color-mix(in srgb, '+color+' 68%, #693836)';
  return <g aria-hidden="true" data-pet={species(index)} data-anatomy="head" pointerEvents="none"
    transform={`translate(${x} ${y}) scale(${scale})`} stroke="none" strokeLinecap="round" strokeLinejoin="round">
    <path className="pet-outline" d={path} fill={color} stroke={edge} strokeWidth={size<24?4.4:3}/>
    <path fill="#fff4dc" opacity=".5" d="M-42 21Q-32 8-19 12Q-9 15 0 2Q8 15 19 12Q32 8 42 21Q32 45 0 45Q-32 45-42 21"/>
    {dog?<g fill={dark} stroke={edge} strokeWidth="2.5">
      {[-1,1].map(s=><g transform={'scale('+s+' 1)'} key={s}>
        <path d="M26-40Q48-43 54-16C59 1 57 13 43 8Q37 6 37-7Q38-23 26-35"/>
        <path d="M40-30q7 6 8 17" fill="none" stroke={cream} strokeWidth="3" opacity=".66"/>
      </g>)}
    </g>:<>
      <path d="M-37-22-36-41-20-29ZM37-22 36-41 20-29Z" fill="#ffaea6" stroke={cream} strokeWidth="2"/>
      <path d="M-15-33Q-12-18-8-33M-5-34Q0-10 5-34M8-33Q12-18 15-33" fill={dark}/>
    </>}
    {size<16?<g fill={cocoa}>
      <ellipse cx="-20" cy="2" rx="7.5" ry="9"/>
      <ellipse cx="20" cy="2" rx="7.5" ry="9"/>
      <ellipse cx="0" cy="12" rx="6" ry="4"/>
    </g>:<PetFeatures x={0} y={7} index={index} size={86}/>}
  </g>;
}
