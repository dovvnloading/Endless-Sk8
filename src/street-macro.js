import { CITY_BLOCK_LENGTH, ROAD_SURFACE_HEIGHT, SIDEWALK_SURFACE_HEIGHT, SERVICE_LANE_SURFACE_HEIGHT, sidewalkJointPitch } from './geometry.js';

// Macro-scale wear replaces the former random road speckles. All geometry
// is decoration in the existing flat batch; nothing can collide with actors.
export function addStreetMacroDetails(b, index, bank = 0) {
  // Independent, block-local stream: architecture, vegetation and traffic
  // must not change when the number of surface details changes.
  let seed=(Math.imul(index+5031,0x9e3779b1)^Math.imul(bank+97,0x85ebca6b))>>>0;
  const r=()=>{
    seed=(seed+0x6d2b79f5)>>>0;
    let t=Math.imul(seed^(seed>>>15),1|seed);
    t^=t+Math.imul(t^(t>>>7),61|t);
    return ((t^(t>>>14))>>>0)/4294967296;
  };
  const between=(a,c)=>a+(c-a)*r();
  const pick=a=>a[Math.floor(r()*a.length)];
  const L=CITY_BLOCK_LENGTH, R=ROAD_SURFACE_HEIGHT, W=SIDEWALK_SURFACE_HEIGHT, S=SERVICE_LANE_SURFACE_HEIGHT;
  function detail(x,y,z,w,d,tone,surface='asphalt',rotation=0,segments,chamfer=0) {
    const options={surface,rotation};
    if(segments) options.segments=segments;
    if(chamfer) options.chamfer=chamfer;
    if(surface==='paint') Object.assign(options,{roughness:.82,metalness:0});
    if(surface==='metal') Object.assign(options,{roughness:.65,metalness:.45});
    b.surface(x,y,z,w,d,tone,options);
  }
  // A kinked, grade-following tar seam instead of stair-stepped squares.
  function seam(points,y,width,tone,surface='asphalt') {
    for(let i=1;i<points.length;i++){
      const [ax,az]=points[i-1], [bx,bz]=points[i];
      detail((ax+bx)/2,y+(i%2)*.0006,(az+bz)/2,width,
        Math.hypot(bx-ax,bz-az)+.014,tone,surface,Math.atan2(bx-ax,bz-az));
    }
  }

  for(const side of [-1,1]){
    // Wide, slightly crooked resurfacing and saw-cut repair islands. Their
    // several-metre silhouettes survive the distant isometric camera.
    const bandZ=between(13.2,16.6);
    detail(side*between(2.8,3.1),R+.0022,bandZ,between(2.2,3.15),between(4.5,6.1),
      pick(['#585f61','#697072','#686d6e']),'asphalt',side*between(-.10,.10));
    for(const base of [7.5,25.5]){
      const x=side*between(1.65,2.65), z=base+between(-1.25,1.25);
      const w=between(1.65,2.55), d=between(2.0,3.8), angle=between(-.24,.24);
      const chamfer=between(.12,.30);
      detail(x,R+.0042,z,w,d,'#50585a','asphalt',angle,undefined,chamfer);
      detail(x,R+.0054,z,w-.12,d-.15,
        pick(['#6b7273','#62696b','#737879','#565e60']),'asphalt',angle,undefined,chamfer);
      // Position the old cut in the same rotated local frame as its patch.
      const edge=d*.29;
      detail(x+edge*Math.sin(angle),R+.0064,z+edge*Math.cos(angle),
        w*.48,.075,'#848886','asphalt',angle);
    }

    // Paired tyre polish/scuff marks, broken into two lengths rather than
    // implausible continuous black lines. No obstacle or collision change.
    for(const wheel of [2.36,3.91]){
      for(const base of [9,28]){
        detail(side*(wheel+between(-.10,.10)),R+.0072,base+between(-1,1),
          between(.15,.26),between(3.2,5.9),pick(['#545b5d','#5a6062','#575e60']),
          'asphalt',side*between(-.045,.045));
      }
    }

    // Repaired transverse and branching stress cracks; the varying width
    // and direction read like actual sealing work, not road markings.
    for(const base of [11,30]){
      const z=base+between(-.75,.75);
      const points=[[side*.48,z+between(-.8,-.5)],[side*1.05,z+between(-.35,-.15)],
        [side*1.55,z+between(-.55,-.25)],[side*2.12,z+between(.05,.35)],
        [side*2.82,z+between(-.08,.24)],[side*3.36,z+between(.48,.88)]];
      seam(points,R+.0092,between(.048,.083),'#41494b');
      seam([points[2],[side*1.83,z-1.06],[side*2.18,z-1.33]],R+.0112,.040,'#4a5152');
    }

    // Old oil/standing-water stains are irregular darkened asphalt, not
    // glossy blue puddles; the existing weather shader handles actual rain.
    const oilZ=between(20.0,22.7), oilX=side*between(2.85,3.3);
    detail(oilX,R+.0067,oilZ,.68,1.30,'#51595a','asphalt',.23,6);
    detail(oilX+side*.08,R+.0081,oilZ+.09,.35,.67,'#474f50','asphalt',-.16,6);

    // A rectangular utility hatch near the edge: steel frame, cast lid,
    // raised-looking rib pattern, all represented by flat layered decals.
    const hatchZ=between(32.2,33.4), hatchX=side*5.05;
    detail(hatchX,R+.0121,hatchZ,.77,1.00,'#424b4d','metal');
    detail(hatchX,R+.0141,hatchZ,.64,.86,'#858c88','metal');
    for(let k=0;k<4;k++)
      detail(hatchX,R+.0161,hatchZ+(k-1.5)*.17,.49,.046,'#4b5555','metal');

    // Silt, leaf-like fragments and bleached paper collect at the gutter,
    // well away from the racing line. Existing drain grates remain exposed.
    for(const base of [7.5,14,23,L-1.1]){
      const z=base+between(-.30,.30);
      detail(side*6.20,R+.0101,z,between(.15,.28),between(.55,1.16),
        pick(['#77776a','#74766c','#696f67']),'asphalt',between(-.05,.05));
      detail(side*between(6.16,6.30),R+.0128,z+.17,between(.07,.12),between(.12,.22),
        pick(['#9b8562','#b39e77','#c4b89f','#9b956e']),'ground',between(-.75,.75));
    }
    // Paint wear is now evaluated on the paint itself in the material
    // shader: no mismatched asphalt overlays on the yellow/white lines.

    // Replace whole sidewalk slabs exactly between the original joints.
    // Existing inlays and joint lines remain visible on top.
    const pitch=sidewalkJointPitch(index,side);
    for(const base of [9.4,21.4,30.4]){
      const z=Math.round((base+between(-.45,.45))/pitch)*pitch;
      detail(side*7.90,W+.0031,z,2.38,pitch-.035,
        pick(['#aaa99f','#c9c3b5','#b2b7ae','#d0c9ba']),'concrete');
      seam([[side*6.87,z-.32],[side*7.22,z-.08],[side*7.67,z+.27]],
        W+.0121,.026,'#858980','concrete');
    }
    for(const base of [7,16,26,33])
      detail(side*6.58,.4071,base+between(-.35,.35),.115,between(.12,.34),
        pick(['#a9a99c','#b6af9d','#ede1c9']),'concrete');

    // Service road: additional wheel paths and two generations of paving
    // repairs, respecting its own grade and keeping the centre dashes.
    for(const wheel of [33.04,34.36])
      detail(side*wheel,S+.0035,between(15,21),.22,between(7.5,11.5),'#656d6e');
    for(const base of [7,28])
      detail(side*34.55,S+.0044,base+between(-.4,.4),.73,between(1.4,2.7),
        pick(['#636b6d','#858b8a']),'asphalt',between(-.08,.08));
  }

  // A proper circular cast-iron manhole and surrounding asphalt collar.
  // The low-poly discs are triangulated in the existing flat batch.
  const x=(r()<.5?-1:1)*4.9, z=between(17.6,19.4);
  detail(x,R+.0099,z,1.17,1.17,'#4a5354','asphalt',0,12);
  detail(x,R+.0125,z,.96,.96,'#4b5556','metal',0,12);
  detail(x,R+.0145,z,.80,.80,'#828780','metal',0,12);
  for(const offset of [-.23,-.08,.08,.23]){
    detail(x,R+.0165,z+offset,.55,.045,'#495251','metal',.08);
  }
  detail(x,R+.0174,z,.085,.43,'#555e5c','metal',0);
}
