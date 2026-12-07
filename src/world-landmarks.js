import { districtStyle } from './world-details.js';

// Static, bank-specific landmarks in reserved scenery strips, baked into
// the same two meshes as the rest of each city block.
const stone='#cec3aa', cream='#f1e2c7', dark='#536a70', wood='#b18f68';
const sea=-.605;
const mod=(n,m)=>((n%m)+m)%m;

function level(b,x,z,fn) {
  const old=b.levelZ;
  b.levelZ=z;
  try {
    const put=(u,y,v,w,h,d,tone,surface='concrete')=>
      b.box(x+u,y,z+v,w,h,d,tone,{surface});
    const slab=(u,v,w,d,top,thick,tone,surface='concrete')=>
      put(u,top-thick/2,v,w,thick,d,tone,surface);
    fn(put,slab);
  } finally { b.levelZ=old; }
}

export function buildInlandLandmark(b,z,variant,style) {
  const {accent,pale,foliage,bloom}=style;
  level(b,-56.35,z,(put,slab)=>{
    // Level terrace extends beneath the sloped ground at the uphill edge.
    const f=.32, y=f+.045;
    slab(0,0,2.18,3.28,f,.42,stone);
    slab(0,0,1.99,3.06,y,.055,pale);
    for(const v of [-1.36,1.36])slab(0,v,1.83,.11,y+.018,.04,accent,'paint');
    function pot(u,v){
      put(u,y+.17,v,.49,.36,.49,accent,'terracotta');
      put(u,y+.37,v,.43,.08,.43,'#82775b','ground');
      put(u,y+.51,v,.40,.25,.39,foliage,'foliage');
      put(u,y+.67,v,.18,.12,.18,bloom,'foliage');
    }
    switch(variant){
      case 0: // Sundial, with eight hour markers and stepped metal gnomon.
        slab(0,0,1.25,1.25,y+.17,.17,cream);
        put(0,y+.37,0,.55,.43,.55,stone);
        slab(0,0,1.48,1.48,y+.67,.14,cream);
        for(let i=0;i<8;i++){
          const a=i*Math.PI/4;
          slab(Math.cos(a)*.56,Math.sin(a)*.56,.11,.11,y+.70,.045,dark,'metal');
        }
        for(let i=0;i<5;i++){
          const h=.13+i*.10;
          put(0,y+.66+h/2,(i-2)*.12,.16,h,.13,accent,'metal');
        }
        pot(0,-1.08);pot(0,1.08);break;
      case 1: // Sail memorial on a stone pedestal.
        slab(0,0,1.37,1.70,y+.23,.23,cream);
        put(0,y+.67,0,.23,.88,.23,dark,'metal');
        put(0,y+1.22,0,.14,1.95,.14,dark,'metal');
        for(let i=0;i<7;i++){
          const span=1.12-i*.14;
          put(0,y+.52+i*.245,-span/2,.16,.26,span+.04,i%3===0?pale:accent,'paint');
        }
        for(let i=0;i<5;i++){
          const span=.73-i*.13;
          put(.02,y+.52+i*.245,span/2,.16,.26,span+.04,cream,'paint');
        }
        break;
      case 2: // Book exchange: two rows of books under a tiled canopy.
        for(const v of [-.68,.68])put(0,y+.81,v,.18,1.63,.14,wood,'wood');
        put(-.17,y+.94,0,.40,1.36,1.46,wood,'wood');
        for(const h of [.39,.88,1.37])slab(.13,0,.59,1.48,y+h,.10,cream,'wood');
        for(let row=0;row<2;row++)for(let i=0;i<7;i++){
          const h=.20+(i%3)*.045;
          put(.17,y+.38+row*.49+h/2,(i-3)*.18,.24,h,.15,
            [accent,'#d8b273','#7e9f98','#b999ac',cream][(i+row)%5],'paint');
        }
        for(let i=0;i<4;i++)slab(0,0,1.03-i*.19,1.75,y+1.66+i*.12,.14,i%2?pale:accent,'terracotta');
        pot(0,-1.14);pot(0,1.14);break;
      case 3: // Outdoor gallery: three interleaved rectangular frames.
        slab(0,0,1.43,1.75,y+.22,.22,cream);
        for(const [u,v,w,h,c] of [[-.30,-.48,.86,1.14,accent],[.03,0,1.20,1.65,'#e0b76e'],[.31,.48,.83,1.29,'#759b98']]){
          const t=.15, top=y+.22+h;
          for(const dz of [-1,1])put(u,y+.22+h/2,v+dz*(w/2-t/2),.18,h,t,c,'paint');
          for(const h2 of [y+.22+t/2,top-t/2])put(u,h2,v,.18,t,w-2*t+.01,c,'paint');
        }
        break;
      case 4: // Pollinator arbor with planters and alternating blossoms.
        for(const v of [-1.07,1.07]){
          for(const u of [-.72,.72])put(u,y+.96,v,.14,1.94,.14,wood,'wood');
          put(0,y+1.91,v,1.64,.15,.16,wood,'wood');
        }
        for(const u of [-.72,.72])put(u,y+1.92,0,.16,.17,2.30,wood,'wood');
        for(let i=0;i<6;i++)put(0,y+2.02,(i-2.5)*.40,1.65,.14,.13,cream,'wood');
        for(const u of [-.72,.72]){
          slab(u,0,.49,2.4,y+.27,.27,stone);
          slab(u,0,.41,2.31,y+.31,.07,'#82775b','ground');
          for(let i=0;i<5;i++){
            const v=(i-2)*.43;
            put(u,y+.47,v,.36,.32,.39,foliage,'foliage');
            put(u,y+.68,v,.19,.14,.19,i%2?bloom:'#e8c87e','foliage');
          }
        }
        break;
      default: // Birdbath with layered basin and two little perches.
        slab(0,0,1.28,1.28,y+.18,.18,cream);
        put(0,y+.53,0,.48,.74,.48,stone);
        slab(0,0,1.25,1.25,y+.94,.17,cream);
        slab(0,0,1.05,1.05,y+.965,.06,'#79a8a7','water');
        for(const s of [-1,1]){
          put(s*.57,y+.98,0,.12,.14,1.25,stone);
          put(0,y+.98,s*.57,1.02,.14,.12,stone);
        }
        put(0,y+1.05,0,.20,.19,.20,stone);
        for(const v of [-1.12,1.12]){
          put(0,y+.18,v,.27,.37,.27,dark,'metal');
          slab(0,v,.62,.62,y+.46,.12,wood,'wood');
        }
        break;
    }
  });
}

export function buildCoastalLandmark(b,z,variant,style) {
  const {accent,pale,foliage}=style;
  level(b,49,z,(put,slab)=>{
    // Floats extend beneath the downhill water surface even at the outer
    // corners of each level scene. Hulls remain landward of X=53.
    function buoy(u,v,tone){
      put(u,sea+.025,v,.34,.43,.34,tone,'paint');
      put(u,sea+.275,v,.18,.12,.18,cream,'paint');
    }
    function float(u,v,w,d,top=sea+.24){
      slab(u,v,w,d,top,.48,dark,'rubber');
      slab(u,v,w-.14,d-.14,top+.09,.12,wood,'wood');
      for(let i=1;i<Math.ceil(d/.48);i++)
        slab(u,v-d/2+i*d/Math.ceil(d/.48),w-.17,.028,top+.105,.027,dark,'wood');
      return top+.09;
    }
    function skiff(u,v,tone){
      put(u,sea+.035,v,.86,.42,2.12,tone,'paint');
      slab(u,v-.94,.53,.36,sea+.27,.40,tone,'paint');
      slab(u,v+.94,.56,.35,sea+.25,.38,tone,'paint');
      slab(u,v,.66,1.59,sea+.23,.10,wood,'wood');
      for(const dx of [-.37,.37])put(u+dx,sea+.27,v,.10,.15,1.81,cream,'paint');
      for(const dz of [-.51,.51])slab(u,v+dz,.65,.24,sea+.39,.17,wood,'wood');
    }
    switch(variant){
      case 0: // Moored dinghy and striped sail.
        skiff(0,0,accent);
        put(0,sea+1.32,0,.10,2.18,.10,dark,'metal');
        for(let i=0;i<7;i++){
          const span=1.02-i*.13;
          put(.025,sea+.53+i*.25,span/2,.08,.26,span+.04,i%3===0?pale:cream,'fabric');
        }
        buoy(-1.05,-1.16,'#d3b369');buoy(1.14,1.22,accent);break;
      case 1: // Oyster-growing rafts with trays and floats.
        for(const u of [-.95,.95]){
          for(const dx of [-.59,.59])put(u+dx,sea+.02,0,.25,.30,2.65,dark,'rubber');
          slab(u,0,1.38,2.65,sea+.21,.13,wood,'wood');
          for(const dx of [-.43,.43])for(const v of [-.80,0,.80]){
            slab(u+dx,v,.62,.65,sea+.26,.08,'#526b62','rubber');
            for(let j=0;j<3;j++)slab(u+dx,v+(j-1)*.16,.55,.038,sea+.285,.036,'#a0a49a','metal');
          }
          for(const v of [-1.23,1.23])slab(u,v,1.43,.15,sea+.29,.12,cream,'wood');
        }
        buoy(1.83,-1.50,'#d9ba70');buoy(-1.83,1.50,accent);break;
      case 2: { // Swimming raft and rescue locker with ladder.
        const f=float(0,0,2.65,2.9);
        slab(-.73,-.76,.75,.82,f+.19,.19,accent,'paint');
        put(-.73,f+.38,-.76,.70,.39,.77,'#dc9276','paint');
        slab(-.73,-.76,.80,.88,f+.69,.15,cream,'paint');
        for(const v of [-.33,.33])put(1.30,f-.05,v,.09,.78,.10,dark,'metal');
        for(let i=0;i<4;i++)put(1.30,f-.33+i*.19,0,.11,.065,.72,cream,'metal');
        for(const v of [-1.33,1.33])for(const u of [-1.17,1.17])
          put(u,f+.14,v,.18,.29,.18,cream,'paint');
        for(const u of [-1.92,1.92])buoy(u,0,'#e5bf72');
        break;
      }
      case 3: // Stepped stone islet with coastal plants.
        slab(0,0,2.72,3.12,sea+.12,.61,'#a1a69a');
        for(const [u,v,w,h,d] of [[-.82,-.74,.90,.84,.86],[-.43,.56,1.18,1.14,1.15],[.68,-.53,1.08,.66,1.16],[.80,.82,.78,.56,.80]]){
          put(u,sea+.10+h*.44,v,w,h,d,'#b0b1a2');
          slab(u,v,w*.65,d*.64,sea+.10+h*.94+.22,.25,'#c0bba8');
        }
        put(-.43,sea+1.40,.56,.46,.22,.56,'#82775b','ground');
        for(const u of [-.56,-.32])put(u,sea+1.59,.56,.24,.22,.31,foliage,'foliage');
        for(const v of [-1.80,1.8])buoy(1.46,v,pale);
        break;
      case 4: // Wave-breaking stones and a navigation marker.
        for(let i=0;i<5;i++){
          const v=(i-2)*.71, u=i%2===0?.42:-.31;
          slab(u,v,1.9,.79,sea+.05,.55,'#a5aaa0');
          slab(u,v,1.42,.68,sea+.37,.35,i%2?'#b9b6a3':'#c5c0ac');
          slab(u,v,.87,.52,sea+.54,.20,'#d2c8ae');
        }
        put(.42,sea+1.04,0,.21,1.04,.21,dark,'metal');
        put(.42,sea+1.62,0,.52,.30,.49,'#e1c477','lamp');
        slab(.42,0,.62,.60,sea+1.88,.18,accent,'paint');
        buoy(1.8,-1.36,'#d5ae66');break;
      default: // Two fishing skiffs, each with cargo, net and oar.
        for(const [u,v,c] of [[-.70,-.76,accent],[.76,.76,'#84a69b']]){
          skiff(u,v,c);
          put(u,sea+.37,v-.25,.39,.31,.43,'#a38d69','wood');
          slab(u,v-.25,.45,.49,sea+.56,.09,cream,'wood');
          put(u+.11,sea+.36,v+.13,.26,.24,.30,'#5e796d','rubber');
          put(u-.27,sea+.45,v,.09,.075,1.52,wood,'wood');
          put(u-.27,sea+.45,v+.67,.19,.075,.34,cream,'wood');
        }
        buoy(1.73,-1.53,accent);buoy(-1.73,1.53,'#d2b570');
        break;
    }
  });
}

// 3x5 masonry lettering: horizontal runs rather than individual cubes.
// The text uses the same district palette as curb and pavement details.
const GLYPHS={
  A:['010','101','111','101','101'],B:['110','101','110','101','110'],
  E:['111','100','110','100','111'],G:['111','100','101','101','111'],
  H:['101','101','111','101','101'],I:['111','010','010','010','111'],
  K:['101','101','110','101','101'],L:['100','100','100','100','111'],
  M:['101','111','111','101','101'],N:['101','111','111','111','101'],
  O:['111','101','101','101','111'],R:['110','101','110','101','101'],
  S:['111','100','111','001','111'],T:['111','010','010','010','010'],
  U:['101','101','101','101','111'],V:['101','101','101','101','010'],
  Y:['101','101','010','010','010'],
};
export function buildDistrictPlaque(b,z,style) {
  const x=-56.35, {accent,pale,name}=style, top=.26, px=.15;
  b.box(x,.175,z,1.99,.17,3.38,stone,{surface:'concrete',slope:true});
  const tile=(u,v,w,d,tone,h=top+.008)=>
    b.surface(x+u,h,z+v,w,d,tone,{surface:'concrete'});
  tile(0,0,1.81,3.20,accent);
  tile(0,0,1.47,2.86,pale,top+.011);
  const cols=name.length*4-1;
  for(let j=0;j<name.length;j++)for(let row=0;row<5;row++){
    for(const run of GLYPHS[name[j]][row].matchAll(/1+/g)){
      const v=(j*4+run.index+(run[0].length-1)/2-(cols-1)/2)*px;
      tile((row-2)*px,v,px*.92,run[0].length*px-.012,dark,top+.015);
    }
  }
  for(const u of [-.59,.59])tile(u,0,.07,2.68,cream,top+.015);
}

export function addDistrictLandmarks(b,index,bank=0) {
  const style=districtStyle(index,bank);
  buildInlandLandmark(b,11.1,mod(index+bank*3,6),style);
  buildDistrictPlaque(b,23.7,style);
  buildCoastalLandmark(b,bank%2?30.1:5.9,mod(index*5+bank*2+1,6),style);
}
