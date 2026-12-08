import {
  CITY_BLOCK_LENGTH, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT, SERVICE_LANE_SURFACE_HEIGHT,
} from './geometry.js';

// A second, independent scenery layer. It never consumes the architecture,
// traffic or landscape RNG and uses the existing two Batch meshes.
// Coordinates are block-local and heights relative to the shared road grade.
const L = CITY_BLOCK_LENGTH;
const PALETTES = [
  {name:'SUN', accent:'#b47760', pale:'#e2c4a2', foliage:'#6f936b', bloom:'#e5a4a3'}, // terracotta
  {name:'BAY', accent:'#6d948c', pale:'#c6d4b9', foliage:'#719578', bloom:'#eed08b'}, // marina
  {name:'MKT', accent:'#b29764', pale:'#e4d3a6', foliage:'#819b64', bloom:'#e8c5d6'}, // market
  {name:'ART', accent:'#8393aa', pale:'#c8cfd1', foliage:'#628c71', bloom:'#e9a78b'}, // arts
  {name:'GROVE', accent:'#a17e93', pale:'#dfc9c7', foliage:'#749761', bloom:'#efd6a0'}, // garden
  {name:'HILL', accent:'#7c9271', pale:'#d0d5b2', foliage:'#64936e', bloom:'#e6b6c8'}, // park
];
const stone='#d0c6ad', dark='#53696b', cream='#eee0c5', soil='#82775b';
const mod=(n,m)=>((n%m)+m)%m;

function random(index, bank) {
  let n=(Math.imul(index+731, 0x9e3779b1)^Math.imul(bank+31, 0x85ebca6b))>>>0;
  return () => {
    n=(n+0x6d2b79f5)>>>0;
    let t=Math.imul(n^(n>>>15),1|n);
    t^=t+Math.imul(t^(t>>>7),61|t);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}

export function districtStyle(index,bank=0) {
  return PALETTES[mod(index+bank*3,PALETTES.length)];
}

export function addWorldDetails(b, index, bank=0) {
  const r=random(index,bank), palette=districtStyle(index,bank);
  const {accent,pale,foliage,bloom}=palette;
  const pick=tones=>tones[Math.floor(r()*tones.length)];
  const between=(a,c)=>a+(c-a)*r();
  const box=(x,y,z,w,h,d,tone,surface='concrete')=>
    b.box(x,y,z,w,h,d,tone,{surface,slope:true});
  const decal=(x,y,z,w,d,tone,surface='concrete')=>
    b.surface(x,y,z,w,d,tone,{surface,
      ...(surface==='paint'?{roughness:.79,metalness:0}:{})});
  function flowerBed(x,z,w,d,ground) {
    // A continuous stone rim and inset soil hide the roots. The little
    // flowers share the foliage profile, so winter and autumn still work.
    box(x,ground+.10,z,w,.22,d,stone);
    box(x,ground+.225,z,w-.10,.07,d-.10,soil,'ground');
    const count=Math.max(2,Math.ceil(d/.46));
    for(let i=0;i<count;i++){
      const zz=z+(i-(count-1)/2)*(d-.20)/count;
      const xx=x+(i%2?-.12:.12)*w;
      box(xx,ground+.34,zz,w*.56,.19,.31,foliage,'foliage');
      box(xx,ground+.46,zz,.16,.10,.18,i%3===0?cream:bloom,'foliage');
    }
  }

  // STREET: broad tar repairs and small utility cuts, edge reflectors and
  // district-colored curb stones. Everything touching the road or walking
  // corridor is a two-triangle decal; there are no new solid obstacles.
  for(const side of [-1,1]){
    for(let i=0;i<4;i++){
      const z=5.6+i*8.0+between(-.5,.5), x=side*between(4.0,4.6);
      const w=between(.65,1.05), d=between(1.1,2.2);
      // The macro street pass supplies the larger repairs now. Keep two
      // small shoulder cuts per side and consume the old random choices so
      // the rest of this district's garden/coast/park recipes stay identical.
      const tone=pick(['#596163','#62696a','#687171']);
      if(i%2===0){
        decal(x,ROAD_SURFACE_HEIGHT+.002,z,w,d,tone,'asphalt');
        decal(x-side*w*.48,ROAD_SURFACE_HEIGHT+.007,z,.045,d*.92,'#4d5658','asphalt');
        decal(x,ROAD_SURFACE_HEIGHT+.007,z+d*.46,w,.045,'#52595b','asphalt');
      }
    }
    for(let z=5;z<L-1;z+=6){
      decal(side*5.97,ROAD_SURFACE_HEIGHT+.016,z,.15,.38,'#e3d8b7','paint');
      decal(side*6.58,.409,z,.16,.92,accent,'paint');
      decal(side*6.58,.409,z+1.02,.16,.92,cream,'paint');
    }
    // Outer sidewalk mosaic bands stay flat and leave the entire dog and
    // pedestrian envelope unchanged. Broad enough to read overhead.
    const y=SIDEWALK_SURFACE_HEIGHT+.015;
    decal(side*8.19,y,18,.11,L,pale);
    for(let z=1.0;z<L-.7;z+=2.0){
      decal(side*8.19,y+.002,z,.34,.34,accent);
      decal(side*8.19,y+.004,z,.16,.16,cream);
    }
    for(let z=6;z<L;z+=12){
      // Utility access covers use an inset-looking frame and slots.
      decal(side*8.05,y+.006,z,.52,.76,dark,'metal');
      decal(side*8.05,y+.008,z,.40,.60,'#a0aaa0','metal');
      for(let k=0;k<3;k++)
        decal(side*8.05,y+.010,z+(k-1)*.16,.32,.045,dark,'metal');
    }

    // RESIDENTIAL ALLEYS: narrow paved passages through the actual spaces
    // between 11.7 m lots, connecting the gardens to the service lane.
    // The widest existing building pad leaves at least 1.6 m between lots.
    for(const z of [12.55,24.25]){
      decal(side*26.9,.076,z,8.9,.72,'#c4bba4');
      decal(side*26.9,.079,z-.32,8.9,.07,pale);
      decal(side*26.9,.079,z+.32,8.9,.07,pale);
      for(let x=22.8;x<31.3;x+=.70)
        decal(side*x,.080,z,.51,.49,pick(['#ded0b5','#d0c5ae','#b6b8a4',pale]));
      // Small raised herb beds only occupy the margins of the alley.
      flowerBed(side*23.25,z+.58,.96,.36,.07);
      flowerBed(side*29.6,z-.58,.96,.36,.07);
      // Service entrance apron stops short of the continuous curb.
      decal(side*31.25,.083,z,.34,.93,accent);
    }

    // SERVICE LANE: road-edge striping and paved verges. The cabinet and
    // bollards sit strictly beyond X=35.7 (parked-car corridor ends 34.87).
    const laneY=SERVICE_LANE_SURFACE_HEIGHT;
    decal(side*35.40,laneY+.012,18,.11,L,'#d9d5b9','paint');
    for(let z=3;z<L-1;z+=6){
      decal(side*35.15,laneY+.012,z,.25,.65,'#bcbeb0','paint');
    }
    // An unbroken low granite edging and alternating inlays make the
    // service routes look designed rather than like empty gray strips.
    box(side*36.07,.035,18,.57,.16,L,stone);
    for(let z=1.2;z<L-.6;z+=2.4)
      decal(side*36.07,.121,z,.38,.79,pick([pale,'#d7cbb2','#c0c4b3']));
    for(const z of [4.6,16.6,28.6]){
      box(side*36.07,.20,z,.30,.17,.36,dark,'metal');
      box(side*36.07,.47,z,.20,.44,.21,accent,'paint');
      box(side*36.07,.65,z,.22,.10,.23,cream,'paint');
      box(side*36.07,.73,z,.25,.08,.26,dark,'metal');
    }
    const z=10.7+(bank%2)*1.2;
    box(side*36.07,.18,z,.46,.14,1.15,dark);
    box(side*36.07,.60,z,.39,.72,1.02,pale,'paint');
    box(side*36.07,.99,z,.46,.12,1.12,dark,'metal');
    for(const dz of [-.26,.26]){
      box(side*35.865,.67,z+dz,.045,.38,.39,accent,'paint');
      box(side*35.84,.67,z+dz,.03,.06,.26,cream,'paint');
    }
  }

  // PROMENADE: colored tessellated border, seawall coping and sheltered
  // stretches of wet sand. Keep the central shoreline destination open.
  decal(36.74,.201,18,.25,L,accent);
  for(let z=.5;z<L-.4;z+=1.0){
    decal(36.74,.204,z,.17,.47,z%2<1?cream:pale);
  }
  for(const z of [4,8,28,32]){
    for(let i=0;i<3;i++){
      decal(41.02,.203,z+(i-1)*.38,.37,.35,i===1?accent:pale);
      decal(41.02,.207,z+(i-1)*.38,.13,.13,cream);
    }
  }
  for(const center of [4.5,31.5]){
    for(let i=0;i<6;i++){
      const z=center+(i-2.5)*1.05;
      decal(42.2,.126,z,1.27,.94,i%3===0?pale:'#d7c3a1');
      decal(42.64,.130,z,.18,.83,'#b8a58b');
      decal(43.92,-.169,z,1.10,.82,pick(['#cdb68e','#dcc39a','#d7c098']),'ground');
      for(let j=0;j<2;j++)
        decal(43.5+j*.44,-.165,z+between(-.30,.30),between(.13,.23),.12,'#b5a58b','concrete');
    }
  }
  // Two complementary beach vignettes: a striped shade umbrella and a
  // rack of colorful boards / rescue equipment. Both stand on the beach
  // slab, outside the piers and well landward of all moving boats.
  const beach=-.175, umbrellaZ=bank%2?30.3:5.7, rackZ=bank%2?5.7:30.3;
  box(43.65,beach+.065,umbrellaZ,.55,.15,.55,stone);
  box(43.65,beach+.75,umbrellaZ,.11,1.40,.11,dark,'metal');
  for(let i=0;i<5;i++)
    box(43.65,beach+1.43,umbrellaZ+(i-2)*.30,1.49,.14,.30,i%2?cream:accent,'fabric');
  box(43.65,beach+1.55,umbrellaZ,1.05,.14,1.07,pale,'fabric');
  box(43.65,beach+1.65,umbrellaZ,.55,.08,.56,accent,'fabric');
  for(const dz of [-.57,.57])
    box(43.45,beach+.32,rackZ+dz,.70,.66,.13,dark,'wood');
  box(43.45,beach+.60,rackZ,.76,.16,1.31,stone,'wood');
  for(let i=0;i<3;i++){
    const z=rackZ+(i-1)*.42, tone=[accent,'#d7b76e','#8aaea5'][i];
    box(43.52,beach+.86,z,.15,1.65,.29,tone,'paint');
    box(43.52,beach+1.71,z,.12,.14,.19,tone,'paint');
    box(43.43,beach+.99,z,.035,.20,.30,cream,'paint');
  }
  // Layered foam and tidal shallows, at distinct elevations from the
  // original water highlights. No geometry extends into the shipping lanes.
  for(const baseZ of [1.8,7.8,28.0,33.5]){
    for(let i=0;i<3;i++){
      const x=44.90+i*.57+between(-.08,.08), z=baseZ+between(-.45,.45);
      decal(x,-.581+i*.001,z,.13,between(1.3,2.4),
        ['#c4d7c6','#a8c9bb','#91bbb2'][i],'water');
    }
  }

  // INLAND PARK: a patterned greenway beside the service lane and a
  // continuous outer ridge trail, including entrances through the gaps
  // in the existing retaining wall. The park's major landmarks stay intact.
  const parkY=.11;
  for(let z=.65;z<L-.5;z+=1.3){
    decal(-39,.199,z,1.96,.045,'#b6b59b');
    decal(-38.15,.201,z,.20,.62,pale);
    decal(-39.85,.201,z,.20,.62,pale);
  }
  for(const z of [5.0,13.0,23.0,31.0])
    flowerBed(-37.1,z,.82,2.55,parkY);
  decal(-60.25,.116,18,1.62,L,'#c7bfa0','ground');
  for(const x of [-60.99,-59.51])
    decal(x,.120,18,.09,L,stone);
  for(let z=1.0;z<L-.5;z+=1.5)
    decal(-60.25,.123,z,1.13,.72,pick(['#d1c7a9','#bcbc9b',pale]));
  for(const z of [17,35]){
    decal(-58.0,.118,z,3.1,1.25,'#c7bfa0','ground');
    decal(-58.0,.122,z,2.95,.12,pale);
  }
  for(const z of [4.8,22.8]){
    // Little rest stops face the ridge path, not the retaining wall.
    const x=-61.45;
    for(const dz of [-.57,.57]){
      box(x,parkY+.21,z+dz,.42,.43,.15,dark,'metal');
      box(x-.22,parkY+.60,z+dz,.11,.80,.12,dark,'metal');
    }
    box(x,parkY+.49,z,.62,.14,1.55,'#bd9871','wood');
    box(x-.24,parkY+.85,z,.13,.26,1.55,'#bd9871','wood');
    box(x-.24,parkY+1.02,z,.14,.10,1.55,cream,'wood');
  }
  for(const z of [9.2,27.2])
    flowerBed(-61.60,z,.58,3.1,parkY);
}
