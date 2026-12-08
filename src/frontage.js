import { CITY_BLOCK_LENGTH, SIDEWALK_SURFACE_HEIGHT } from './geometry.js';

const GROUND=.07;
const EDGE=9.35; // Outside the existing sidewalk and its outer curb.
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));

function lotRandom(index,bank,side,lot){
  let seed=(Math.imul(index+8921,0x9e3779b1)^Math.imul(bank+71,0x85ebca6b)
    ^Math.imul(side*lot+101,0xc2b2ae35)^Math.imul(side,0x27d4eb2d))>>>0;
  return ()=>{
    seed=(seed+0x6d2b79f5)>>>0;
    let t=Math.imul(seed^(seed>>>15),1|seed);
    t^=t+Math.imul(t^(t>>>7),61|t);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}

// Frontage dimensions come from the actual architecture, not a second
// guess at its position. A clearance callback sees previously built props.
export function addLotFrontage(b,site,clear=()=>true){
  const {index,bank,side,lot,z,front,rear}=site;
  const r=lotRandom(index,bank,side,lot);
  const p=site.palette, choose=a=>a[Math.floor(r()*a.length)];
  const flat=(x,y,v,w,d,t,s='concrete',o={})=>b.surface(side*x,y,v,w,d,t,{surface:s,...o});
  const box=(x,y,v,w,h,d,t,s='concrete',o={})=>b.box(side*x,y,v,w,h,d,t,{surface:s,slope:true,...o});
  const scheme=(index+lot+bank*2+(side<0?2:0))%3;
  const paving=choose(['#c9c2b0','#c5c0b5','#b8bab0','#d1c3ab']);
  const stepStone='#c4bba7', soil=choose(['#827258','#95836a','#776a55']);
  const entries=front.entries;
  const walks=[],beds=[];
  const padEdge=front.padEdge;
  // Join the outer curb to the actual pad. A short height transition is
  // confined to the private side; no sidewalk, road or actor geometry moves.
  // The ramp is solid to the ground but belongs to the non-shadow batch.
  const run=padEdge-EDGE+.045;
  if(run>.045)for(const entry of entries){
    const v=z+entry.offset;
    const width=clamp(entry.width+.26,1.10,1.85);
    const topA=.29, topB=front.padHeight;
    const middle=(topA+topB)/2;
    walks.push({x:side*(EDGE+run/2),z:v,w:run,d:width,top:middle});
    box(EDGE+run/2,middle-.16,v,run,.32,width,paving,'concrete',
      {flat:true,crossfall:side*(topB-topA)/run});
    // Fine longitudinal score lines follow exactly the ramp's crossfall.
    for(const sign of [-1,1]){
      flat(EDGE+run/2,middle+.003,v+sign*(width/2-.065),run,.035,'#a7a598','concrete',
        {crossfall:side*(topB-topA)/run});
    }
    // Transverse paver joints follow the same grade and crossfall.
    for(const fraction of [.28,.70]){
      const x=EDGE+run*fraction;
      const top=topA+(topB-topA)*fraction;
      flat(x,top+.004,v,Math.min(.035,run*.12),width*.82,'#a7a598','concrete',
        {crossfall:side*(topB-topA)/run});
    }
    // Connect the new walk over the existing outer curb cap.
    flat(9.25,.293,v,.195,width,'#c6bead');
    if(!front.park){
      const inner=Math.min(front.faceEdge-.055,padEdge+.70);
      if(inner>padEdge+.10){
        const w=inner-padEdge;
        flat(padEdge+w/2,front.padHeight+.004,v,w,width,paving);
        flat(padEdge+w/2,front.padHeight+.007,v,w,.045,'#9fa398');
      }
    }
  }
  // The flower beds use a low stone border, dark mulch and broad layered
  // plants rather than unstructured floating flowers. Bases embed in soil.
  function bed(x,v,w,d,variant){
    if(w<.46||d<.70||!clear(side*x,v,w,d))return false;
    beds.push({x:side*x,z:v,w,d});
    flat(x,GROUND+.004,v,w,d,soil,'ground',{chamfer:.16});
    // Edge strips are narrow, flat stone inlays instead of expensive walls.
    for(const sign of [-1,1])
      flat(x+sign*(w/2-.045),GROUND+.008,v,.09,d*.86,stepStone);
    for(const sign of [-1,1])
      flat(x,GROUND+.008,v+sign*(d/2-.045),w*.78,.09,stepStone);
    const base=choose(['#64845a','#719263','#82996a',p.foliage]);
    const n=variant===1&&entries.length===1?3:2;
    for(let i=0;i<n;i++){
      const vv=v+(i-(n-1)/2)*(d-.25)/n;
      const h=variant===2?.27+r()*.10:.19+r()*.12;
      const pw=Math.min(w-.11,.46+r()*.15), pd=Math.min((d-.18)/n,.54);
      box(x,GROUND+h/2,vv,pw,h,pd,base,'foliage');
      box(x,GROUND+h+.055,vv,pw*.72,.12,pd*.70,
        variant===0?choose([p.bloom,'#e3cf9e','#dfb4b7']):choose(['#91a878','#78946b',p.foliage]),'foliage');
    }
    return true;
  }
  // Reserve the full entry width plus the side scores. The narrowest
  // setbacks retain open lawn/paths rather than squeezing in a prop.
  const fw=Math.min(1.24,padEdge-EDGE-.15);
  if(fw>=.46){
    for(const off of [-2.50,2.45,-3.65,3.55]){
      const d=1.25;
      if(entries.some(e=>Math.abs(e.offset-off)<(clamp(e.width+.26,1.10,1.85)+d)/2+.14))continue;
      if(bed(EDGE+.08+fw/2,z+off,fw,d,(scheme+3)%3))break;
    }
  }
  // Backyard garden area is the *actual* space between front and rear pads.
  // Check occupied low meshes so beds never sit on a porch, fence, tree,
  // cafe table or a neighboring property.
  const a=Math.max(19.65,front.padBack+.09), c=Math.min(22.48,rear.padEdge-.09);
  const rw=Math.min(1.28,c-a);
  if(rw>=.46){
    const x=(a+c)/2;
    for(const off of [2.4,-2.1,3.6,-3.6,0]){
      if(bed(x,z+off,rw,1.34,(scheme+4)%3))break;
    }
  }
  return {walks,beds};
}

// Tactile paving is flush, with broad rows that survive the overhead view.
// It does not claim to be an accessibility-standard ramp or alter the
// continuous pedestrian/dog support height.
export function addCrossingLanding(b,side,z=1.8){
  const y=SIDEWALK_SURFACE_HEIGHT;
  const surface=(x,h,v,w,d,t)=>b.surface(side*x,h,v,w,d,t,{surface:'concrete'});
  surface(7.03,y+.010,z,.88,2.12,'#c7a475');
  for(const dx of [-.28,0,.28])for(const dz of [-.75,-.45,-.15,.15,.45,.75])
    surface(7.03+dx,y+.013,z+dz,.095,.095,'#e2c08b');
}

// Exposed concrete slab faces, intermittent darker repair seams and
// restrained edge brick courses replace the old candy-colored mosaic.
export function addSidewalkEdge(b,index,bank,side){
  const r=lotRandom(index,bank,side,9);
  const y=SIDEWALK_SURFACE_HEIGHT;
  const put=(x,h,z,w,d,t,s='concrete')=>b.surface(side*x,h,z,w,d,t,{surface:s});
  const edge=chooseEdge(index,bank);
  put(8.20,y+.011,18,.21,CITY_BLOCK_LENGTH,edge[0]);
  for(let z=.65;z<CITY_BLOCK_LENGTH-.40;z+=1.3)
    put(8.20,y+.014,z,.19,.045,edge[1]);
  for(const base of [6,18,30]){
    const z=base+(r()-.5)*.65;
    // Cover is clear of the outer tree and pedestrian corridor; top is
    // still only millimetres above the concrete.
    put(8.15,y+.016,z,.45,.62,'#5b6666','metal');
    put(8.15,y+.019,z,.36,.51,'#969e96','metal');
    for(const dz of [-.15,0,.15])
      put(8.15,y+.022,z+dz,.27,.034,'#5b6666','metal');
  }
}
function chooseEdge(index,bank){
  return [['#aaa69a','#858b83'],['#bdad98','#96958a'],['#a8b0a8','#848f8a']]
    [((index+bank)%3+3)%3];
}
