import React from 'react';
import { Pet } from './pet-art.tsx';

function Sprig({x,y,scale=1}:{x:number;y:number;scale?:number}){
  return <g transform={`translate(${x} ${y}) scale(${scale})`} stroke="#75a48b" strokeWidth="2.5">
    <path fill="#a2d5ab" d="M1 0Q-14-41-31-36Q-34-17 1 0M1 0Q14-35 25-29Q25-12 1 0M1 0Q-19-61 1-63Q15-61 1 0"/>
    <path fill="#fffbda" stroke="#edba79" d="M-20-38a7 7 0 1 1-12-4 7 7 0 1 1 4-12 7 7 0 1 1 12 3 7 7 0 1 1-4 13"/>
    <circle cx="-23" cy="-46" r="5" fill="#ffc963" stroke="none"/>
  </g>;
}

function Paws({x,y}:{x:number;y:number}){
  return <g fill="#fffaeb" stroke="#8b5640" strokeWidth="2.7" transform={`translate(${x} ${y})`}>
    {[-19,19].map(dx=><g key={dx} transform={`translate(${dx} 0)`}>
      <path d="M-11 0Q-11-9 0-9Q11-9 11 0C11 12-11 12-11 0Z"/>
      <path d="M-4 7V4M3 7V4" strokeWidth="1.8"/>
    </g>)}
  </g>;
}

// Keep the middle free for values. Each corner scales independently of the
// plot's pan and zoom, with no additional layout row or event targets.
export function PetRoom(){
  return <div className="pet-room" aria-hidden="true">
    <svg viewBox="0 0 228 166" className="pet-basket" strokeLinejoin="round" strokeLinecap="round">
      <ellipse cx="91" cy="154" rx="119" ry="10" fill="#e0ad86" opacity=".38"/>
      <Sprig x={25} y={128} scale={1.5}/><Sprig x={146} y={144} scale={.8}/>
      <g stroke="#a46747" strokeWidth="3">
        <path d="M24 106Q34 75 83 76T154 104L141 145Q84 161 36 146Z" fill="#ffca82"/>
        <path fill="none" stroke="#db9060" d="M38 129Q85 140 144 128M42 139Q86 151 140 138M55 124 59 147M78 129 79 150M105 129 104 150M128 123 124 147"/>
        <path d="M32 111C7 94 1 62 18 60Q31 59 29 75Q26 83 42 92" fill="#ffb453"/>
        <path d="M16 86 27 81M20 94 32 88" stroke="#d67a45" strokeWidth="5"/>
        <path fill="#fff4dd" d="M29 108Q38 75 88 78Q137 75 144 105"/>
        <Pet x={84} y={70} size={94} index={0}/>
        <path fill="#f8aaaf" d="M20 104Q25 96 41 99Q87 111 137 99Q160 95 157 111Q155 123 138 122Q73 136 23 119Q17 114 20 104Z"/>
        <path stroke="#fff2dd" strokeDasharray="4 6" fill="none" d="M25 111Q89 128 151 110"/>
        <Paws x={84} y={106}/>
        <path fill="#ffd173" d="M84 120Q75 109 68 115Q64 122 70 130L84 126L98 130Q105 124 100 114Q95 109 84 120Z"/>
        <circle cx="84" cy="122" r="6" fill="#ff9973"/>
        <circle cx="166" cy="137" r="18" fill="#8dd4bf"/>
        <path fill="none" stroke="#4f9c94" strokeWidth="2" d="M153 126Q174 130 173 152M159 121Q180 126 179 147M158 152Q158 141 168 138M148 137Q153 131 159 131M161 146Q178 160 190 149T216 149"/>
      </g>
      <path fill="#f68894" d="M145 43c-25-11-8-29 0-16 8-15 23 0 0 16Z"/>
      <path fill="#eeb44c" d="M36 28l4 11 10 4-10 4-4 11-4-11-10-4 10-4Z"/>
    </svg>
    <svg className="pet-house" viewBox="0 0 228 166" strokeLinecap="round" strokeLinejoin="round">
      <ellipse cx="126" cy="155" rx="115" ry="9" fill="#e0ad86" opacity=".38"/>
      <Sprig x={206} y={145} scale={1.32}/><Sprig x={55} y={149} scale={.87}/>
      <g stroke="#975e48" strokeWidth="3">
        <path d="M70 70L135 21 200 70V150H70Z" fill="#ffe3aa"/>
        <path d="M76 99H194M76 123H194M84 70V145M187 70V145" stroke="#f4bd82"/>
        <path fill="#ed9081" d="M59 66 129 13Q135 8 141 13L211 66Q217 74 207 81L135 29 63 81Q53 74 59 66Z"/>
        <path stroke="#ffcfaf" strokeDasharray="5 6" d="M64 71 135 18 206 71" fill="none"/>
        <path fill="#ca9165" d="M93 149V105A42 42 0 0 1 177 105V149Z"/>
        <path fill="#fff7de" d="M124 45c-11-9-15 6-9 7-4 8 6 11 10 5h19c7 8 14 1 10-5 6-4 0-15-9-7Z"/>
        <Pet x={135} y={107} size={88} index={1}/>
        <rect x="63" y="137" width="144" height="16" rx="7" fill="#a1dace"/>
        <Paws x={135} y={139}/>
        <path fill="#ffbb76" d="M35 137h39l6 14q0 4-4 4H34q-6 0-5-5Z"/>
        <path fill="#945a41" d="M36 137q0-8 8-6 6-12 13-2 9-6 11 2 6-1 6 6Z"/>
        <path fill="#fff3ce" stroke="none" d="M55 151q-13-9-5-10l5 3q5-6 7-1 0 4-7 8"/>
      </g>
      <path fill="#efaf4a" d="M44 56l4 10 10 4-10 4-4 10-4-10-10-4 10-4Z"/>
      <path fill="#f68894" d="M73 36c-25-11-8-29 0-16 8-15 23 0 0 16Z"/>
    </svg>
  </div>;
}
