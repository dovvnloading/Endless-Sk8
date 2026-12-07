import * as THREE from 'three';
import { SKATER_SCALE, SKATER_DECK_PIVOT, SKATER_SHOE_DATUM, SKATER_WHEEL_RADIUS, SKATER_WHEEL_HALF_WIDTH, SKATER_WHEEL_BOTTOM } from './geometry.js';

// A sculpted, faceted miniature rather than a block humanoid. All dimensions
// are in model metres. The simulation retains its conservative collision hull.
const TAU=Math.PI*2;
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const unit=v=>clamp(Number.isFinite(+v)?+v:0,0,1);
const smooth=v=>{v=unit(v);return v*v*(3-2*v);};
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const skin='#dfad85',skinLight='#e9ba94',skinShadow='#c38c6d';
const pants='#315c64',pantsLight='#416e73',pantsDark='#294c55';
const cream='#e9e1cf',rubber='#303b40',steel='#a5b4b5',darkMetal='#536970';
export const SKATER_BONES=Object.freeze({thigh:.43,shin:.43,upperArm:.285,forearm:.265});
export const SKATER_STANCE=Object.freeze([
  Object.freeze({x:-.014,z:.245,yaw:.92,side:-1}),
  Object.freeze({x:.006,z:-.235,yaw:1.31,side:1}),
]);

function geometry(positions,uvs,indices){
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(indices);g.computeVertexNormals();return g;
}
// Contoured elliptical / softly squared cross sections with small planar
// facets. Shared rings give continuous shading across joints and cloth.
function sculpt(rings,sides=12,power=.86){
  const pos=[],uv=[],idx=[];
  const point=(r,i)=>{
    const [y,rx,rz,cx=0,cz=0]=r,a=TAU*i/sides;
    const c=Math.cos(a),s=Math.sin(a);
    return [cx+Math.sign(c)*Math.abs(c)**power*rx,y,cz+Math.sign(s)*Math.abs(s)**power*rz];
  };
  for(let j=0;j<rings.length;j++)for(let i=0;i<sides;i++){
    pos.push(...point(rings[j],i));uv.push(i/sides,j/(rings.length-1));
  }
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<sides;i++){
    const a=j*sides+i,b=j*sides+(i+1)%sides,c=a+sides,d=b+sides;
    idx.push(a,c,b,b,c,d);
  }
  for(const end of [0,rings.length-1]){
    const [y,rx,rz,cx=0,cz=0]=rings[end],center=pos.length/3;
    pos.push(cx,y,cz);uv.push(.5,.5);
    const start=pos.length/3;
    for(let i=0;i<sides;i++){pos.push(...point(rings[end],i));uv.push(.5+.5*Math.cos(TAU*i/sides),.5+.5*Math.sin(TAU*i/sides));}
    for(let i=0;i<sides;i++){
      const a=start+i,b=start+(i+1)%sides;
      if(end===0)idx.push(center,a,b);else idx.push(center,b,a);
    }
  }
  return geometry(pos,uv,idx);
}
function shape(b,kind,tone,rings,sides=12,power=.86){
  b.surface(kind).geometry(sculpt(rings,sides,power),tone);return b;
}
function cylinder(b,kind,tone,rt,rb,length,x,y,z,axis='y',sides=20){
  const g=new THREE.CylinderGeometry(rt,rb,length,sides,1,false);
  if(axis==='x')g.rotateZ(-Math.PI/2);
  if(axis==='z')g.rotateX(Math.PI/2);
  g.translate(x,y,z);b.surface(kind).geometry(g,tone);return b;
}
function part(parent,name,b){
  const g=new THREE.Group();g.name=name;g.add(b.finish());parent.add(g);return g;
}
function segment(parent,name,b){return part(parent,name,b);}
function tint(color,factor){return new THREE.Color(color).multiplyScalar(factor);}

// Continuous seven-ply deck profile: rounded nose/tail outline, raised kicks
// and subtle transverse concave. No stacked block tips or squared wheels.
const STATIONS=[
  [-.665,.035,.103],[-.647,.076,.088],[-.615,.121,.064],
  [-.565,.157,.041],[-.49,.177,.016],[-.39,.185,0],
  [-.245,.185,0],[0,.184,0],[.245,.185,0],[.39,.185,0],
  [.49,.178,.020],[.565,.160,.048],[.615,.126,.078],
  [.652,.080,.105],[.675,.035,.118],
];
const ACROSS=[-1,-.60,0,.60,1];
function deckLayer(lo,hi,{top=false,bottom=false}={}){
  const p=[],uv=[],idx=[];
  const at=(i,j,y)=>{
    const [z,w,rise]=STATIONS[i],u=ACROSS[j];
    return [u*w,y+rise+.008*u*u-SKATER_DECK_PIVOT,z];
  };
  function quad(a,b,c,d){
    const n=p.length/3;p.push(...a,...b,...c,...d);uv.push(0,0,1,0,1,1,0,1);idx.push(n,n+1,n+2,n,n+2,n+3);
  }
  const N=STATIONS.length-1,M=ACROSS.length-1;
  for(let i=0;i<N;i++){
    for(let j=0;j<M;j++){
      if(top)quad(at(i,j,hi),at(i+1,j,hi),at(i+1,j+1,hi),at(i,j+1,hi));
      if(bottom)quad(at(i,j,lo),at(i,j+1,lo),at(i+1,j+1,lo),at(i+1,j,lo));
    }
    quad(at(i,0,lo),at(i+1,0,lo),at(i+1,0,hi),at(i,0,hi));
    quad(at(i,M,lo),at(i,M,hi),at(i+1,M,hi),at(i+1,M,lo));
  }
  for(let j=0;j<M;j++){
    quad(at(0,j,lo),at(0,j,hi),at(0,j+1,hi),at(0,j+1,lo));
    quad(at(N,j,lo),at(N,j+1,lo),at(N,j+1,hi),at(N,j,hi));
  }
  return geometry(p,uv,idx);
}
function makeBoard(root,color,make){
  const board=new THREE.Group();board.name='Complete skateboard assembly';board.position.y=SKATER_DECK_PIVOT;
  root.add(board);
  // The wheel chassis is the first child: it defines the exact road-contact
  // envelope, independently of the flexible deck and its carving pivot.
  const chassis=make('metal');
  const cy=SKATER_WHEEL_BOTTOM+SKATER_WHEEL_RADIUS,halfTread=.046;
  const wx=SKATER_WHEEL_HALF_WIDTH-halfTread,axles=[-.385,.385];
  for(const z of axles){
    chassis.surface('metal').box(0,.158,z,.155,.028,.137,steel);
    chassis.box(0,.122,z,.15,.060,.105,darkMetal, .15);
    cylinder(chassis,'metal',steel,.028,.032,.405,0,cy,z,'x',16);
    cylinder(chassis,'rubber','#c58d60',.029,.033,.034,0,.127,z,'y',14);
    cylinder(chassis,'metal','#657d83',.018,.018,.042,0,.132,z,'y',12);
    for(const side of [-1,1]){
      const x=side*wx;
      cylinder(chassis,'rubber','#ece0c8',SKATER_WHEEL_RADIUS,SKATER_WHEEL_RADIUS,2*halfTread,x,cy,z,'x',24);
      cylinder(chassis,'rubber','#d1c5ae',.065,.065,.012,x-side*.039,cy,z,'x',24);
    }
  }
  const chassisMesh=chassis.finish();
  chassisMesh.name='Precision trucks, axle and round urethane tires';
  chassisMesh.geometry.translate(0,-SKATER_DECK_PIVOT,0);
  board.add(chassisMesh);

  const db=make('wood');
  const plies=['#d59d68','#eac28d','#be865a','#e6b988','#c79062','#f1c891'];
  const lo=.168,ply=.009;
  for(let i=0;i<plies.length;i++)db.surface('wood').geometry(deckLayer(lo+i*ply,lo+(i+1)*ply,{bottom:i===0}),plies[i]);
  db.surface('rubber',{roughness:.98}).geometry(deckLayer(.222,.230,{top:true}),'#303b40');
  // The underside gets a painted inlay that reads during a kickflip.
  db.surface('paint').box(0,.165-SKATER_DECK_PIVOT,0,.236,.006,.64,color);
  db.box(0,.161-SKATER_DECK_PIVOT,0,.195,.004,.34,'#e8d8b6',0,.22);
  db.box(0,.158-SKATER_DECK_PIVOT,0,.085,.004,.23,'#567f7e',0,-.28);
  // Small direction mark and mounting hardware above the grip.
  db.surface('paint').box(0,.232-SKATER_DECK_PIVOT,.317,.105,.005,.024,'#d8a66c');
  for(const z of axles)for(const x of [-.058,.058])for(const dz of [-.036,.036])
    cylinder(db,'metal','#c3c7bc',.013,.013,.006,x,.235-SKATER_DECK_PIVOT,z+dz,'y',12);
  const deck=part(board,'Concave laminated deck and grip',db);
  const hubs=[];
  for(const z of axles)for(const side of [-1,1]){
    const b=make('metal');
    cylinder(b,'rubber','#b97556',.051,.051,.006,side*.047,0,0,'x',24);
    cylinder(b,'metal','#b4c3c1',.031,.031,.009,side*.052,0,0,'x',20);
    cylinder(b,'metal','#546b70',.015,.015,.012,side*.058,0,0,'x',12);
    for(let i=0;i<3;i++){
      const a=i*TAU/3;
      b.surface('paint').box(side*.052,.043*Math.cos(a),.043*Math.sin(a),.005,.012,.017,'#f3e6c9',a);
    }
    const hub=part(board,'Rotating wheel hub',b);
    hub.position.set(side*wx,cy-SKATER_DECK_PIVOT,z);
    hubs.push(hub);
  }
  return {board,deck,hubs};
}
function makeShoe(parent,make,i){
  const b=make('rubber');
  shape(b,'rubber','#d8cdb8',[[0,.065,.134,0,-.005],[.010,.077,.151,0,.004],[.030,.077,.153,0,.004],[.039,.069,.145,0,.004]],12,.55);
  shape(b,'fabric','#ddd9cb',[[.031,.068,.142,0,.006],[.053,.072,.145,0,.005],[.079,.065,.118,0,-.006],[.109,.051,.079,0,-.038],[.124,.044,.055,0,-.053]],12,.70);
  // Toe bumper, contrast heel, tongue and individual lace crossings.
  b.surface('rubber').box(0,.043,.126,.104,.025,.040,'#e8dfcc');
  b.surface('fabric').box(0,.083,-.125,.089,.057,.023,'#778d89');
  b.box(0,.111,-.025,.067,.027,.107,'#c5c7bb',.25);
  for(let k=0;k<4;k++)b.box(0,.108-k*.010,-.022+k*.027,.086,.009,.010,'#f4eee0',0,k%2?.13:-.13);
  for(const side of [-1,1])b.surface('paint').box(side*.069,.063,.016,.008,.017,.087,'#6e8d8d',0,0,side*.08);
  return part(parent,i?'Rear skate shoe':'Lead skate shoe',b);
}
function makeLeg(parent,make,i){
  const a=make('fabric'),b=make('fabric'),L=SKATER_BONES;
  shape(a,'fabric',pants,[[-L.thigh-.022,.066,.068],[-.37,.073,.073],[-.24,.091,.088],[-.10,.108,.096],[.028,.105,.095]],12,.78);
  // Subtle seams on denim/twill, not rectangular upper legs.
  a.surface('fabric').box(i?.075:-.075,-.17,-.02,.012,.25,.026,pantsLight,0,0,i?-.07:.07);
  shape(b,'fabric',pants,[[-L.shin+.065,.052,.054],[-.28,.059,.065],[-.15,.071,.079],[-.045,.074,.075],[.026,.068,.073]],12,.82);
  shape(b,'fabric',pantsDark,[[-.365,.052,.055],[-.345,.059,.062],[-.322,.058,.059]],12,.80);
  shape(b,'fabric','#e1daca',[[-L.shin-.015,.045,.047],[-.388,.050,.052],[-.35,.047,.049]],12);
  shape(b,'fabric','#b67e65',[[-.375,.051,.053],[-.365,.051,.053],[-.355,.051,.053]],12);
  return chain(segment(parent,i?'Rear thigh':'Lead thigh',a),segment(parent,i?'Rear shin':'Lead shin',b),L.thigh,L.shin);
}
function makeArm(parent,make,color,i){
  const a=make('fabric'),b=make('fabric'),hand=make('skin'),L=SKATER_BONES;
  const shade=tint(color,.80);
  shape(a,'fabric',color,[[-L.upperArm-.019,.052,.057],[-.23,.059,.064],[-.13,.072,.073],[-.033,.087,.080],[.035,.072,.065]],12,.88);
  shape(a,'fabric',shade,[[-.277,.054,.059],[-.25,.059,.062],[-.232,.059,.062]],12);
  shape(b,'fabric',color,[[-L.forearm+.037,.039,.044],[-.18,.048,.053],[-.06,.058,.062],[.022,.054,.057]],12);
  shape(b,'fabric',shade,[[-L.forearm+.012,.042,.046],[-.235,.047,.051],[-.214,.045,.049]],12);
  shape(hand,'skin',skin,[[-.107,.027,.033],[-.088,.040,.039],[-.032,.043,.043],[.012,.032,.035]],10,.83);
  shape(hand,'skin',skinLight,[[-.068,.018,.018,i?.035:-.035,.027],[-.028,.020,.022,i?.038:-.038,.018],[.003,.014,.015,i?.031:-.031,.01]],8);
  const data=chain(segment(parent,i?'Trailing upper arm':'Leading upper arm',a),segment(parent,i?'Trailing forearm':'Leading forearm',b),L.upperArm,L.forearm);
  data.hand=segment(parent,i?'Trailing hand':'Leading hand',hand);return data;
}
function chain(upper,lower,l1,l2){
  return {upper,lower,l1,l2,origin:V(),joint:V(),end:V(),target:V(),forward:V(),axis:V(),bend:V(),x:V(),y:V(),z:V(),matrix:new THREE.Matrix4()};
}
function solve(c,origin,target,forward){
  // Analytical two-bone IK. Project the requested bend direction onto the
  // plane perpendicular to the hip/ankle (or shoulder/wrist) line.
  c.origin.copy(origin);c.target.copy(target);c.axis.copy(target).sub(origin);
  if(c.axis.lengthSq()<1e-10)c.axis.set(0,-1,0);
  const d=clamp(c.axis.length(),Math.abs(c.l1-c.l2)+.001,c.l1+c.l2-.001);
  c.axis.normalize();c.end.copy(origin).addScaledVector(c.axis,d);
  const along=(c.l1*c.l1-c.l2*c.l2+d*d)/(2*d);
  const rise=Math.sqrt(Math.max(0,c.l1*c.l1-along*along));
  c.bend.copy(forward).addScaledVector(c.axis,-forward.dot(c.axis));
  if(c.bend.lengthSq()<1e-8)c.bend.set(1,0,0).addScaledVector(c.axis,-c.axis.x);
  c.bend.normalize();c.joint.copy(origin).addScaledVector(c.axis,along).addScaledVector(c.bend,rise);
  orient(c,c.upper,c.origin,c.joint,forward);
  orient(c,c.lower,c.joint,c.end,forward);
  if(c.hand){c.hand.position.copy(c.end);c.hand.quaternion.copy(c.lower.quaternion);}
}
function orient(c,object,a,b,forward){
  c.y.copy(a).sub(b).normalize();c.z.copy(forward).addScaledVector(c.y,-forward.dot(c.y));
  if(c.z.lengthSq()<1e-8){
    if(Math.abs(c.y.z)<.9)c.z.set(0,0,1).addScaledVector(c.y,-c.y.z);
    else c.z.set(1,0,0).addScaledVector(c.y,-c.y.x);
  }
  c.z.normalize();c.x.crossVectors(c.y,c.z).normalize();c.z.crossVectors(c.x,c.y);
  c.matrix.makeBasis(c.x,c.y,c.z);
  object.position.copy(a);object.quaternion.setFromRotationMatrix(c.matrix);
}

export function createSkaterModel(color,make){
  const root=new THREE.Group();root.name='Sunny — articulated downhill skater';
  const {board,deck,hubs}=makeBoard(root,color,make);
  const feet=new THREE.Group();feet.name='Planted staggered stance';root.add(feet);
  const shoes=SKATER_STANCE.map((_,i)=>makeShoe(feet,make,i));
  const body=new THREE.Group();body.name='Pelvis and weight transfer';root.add(body);
  const hips=make('fabric');
  shape(hips,'fabric',pants,[[-.12,.141,.112],[-.065,.165,.121],[.02,.177,.125],[.087,.149,.113]],12,.69);
  shape(hips,'fabric',pantsDark,[[.056,.149,.114],[.083,.151,.115],[.104,.146,.112]],12,.70);
  hips.surface('metal').box(0,.079,.116,.047,.024,.012,'#bdad83');
  body.add(hips.finish());
  const torso=new THREE.Group();torso.name='Torso counter-rotation';torso.position.y=.075;body.add(torso);
  const jacket=make('fabric'),shade=tint(color,.82),light=tint(color,1.13);
  shape(jacket,'fabric',color,[[-.015,.144,.107],[.05,.164,.115],[.17,.156,.126],[.28,.180,.137],[.385,.203,.131],[.435,.183,.107],[.485,.094,.079]],14,.76);
  shape(jacket,'fabric',shade,[[-.018,.148,.109],[.004,.159,.112],[.027,.158,.114]],14,.74);
  // Seams, two pockets, zipper, collar, hood, and a small sun emblem.
  jacket.surface('fabric').box(0,.242,.132,.015,.396,.014,shade);
  jacket.box(0,.282,.143,.008,.304,.007,'#cbbca1');
  for(const side of [-1,1])jacket.box(side*.087,.105,.118,.094,.062,.021,shade,0,0,-side*.19);
  shape(jacket,'fabric',shade,[[.32,.108,.068,0,-.099],[.39,.133,.093,0,-.115],[.46,.122,.087,0,-.086],[.49,.094,.062,0,-.054]],12,.85);
  for(const side of [-1,1])jacket.box(side*.040,.381,.130,.014,.12,.012,light,0,0,side*.07);
  cylinder(jacket,'fabric','#eee0b7',.034,.034,.008,-.105,.323,.137,'z',14);
  cylinder(jacket,'paint','#d2a35b',.017,.017,.010,-.105,.323,.143,'z',12);
  shape(jacket,'skin',skin,[[.445,.060,.059],[.51,.058,.052],[.542,.065,.059]],12);
  torso.add(jacket.finish());

  const h=make('skin');
  // Normal human head proportions, jaw, cheeks, ears, nose, brow and chin.
  shape(h,'skin',skinLight,[[0,.044,.051,0,.009],[.028,.077,.079,0,.012],[.076,.098,.095,0,.011],[.145,.111,.102],[.211,.106,.093],[.250,.083,.075]],16,.86);
  for(const side of [-1,1]){
    shape(h,'skin',skin,[[.065,.019,.025,side*.102,.003],[.106,.024,.029,side*.109,.001],[.145,.018,.022,side*.102,0]],10);
    h.surface('skin').box(side*.046,.118,.103,.045,.020,.014,skinShadow);
    h.surface('glass').box(side*.046,.137,.105,.026,.016,.010,'#34484a');
    h.surface('fabric').box(side*.047,.159,.103,.046,.009,.008,'#755745',0,0,-side*.08);
  }
  shape(h,'skin',skin,[[.079,.024,.012,0,.100],[.106,.023,.023,0,.111],[.151,.012,.011,0,.100]],10,.92);
  h.surface('skin').box(0,.052,.089,.045,.010,.015,'#a76d5c');
  shape(h,'fabric','#785744',[[.148,.113,.105,0,-.013],[.216,.115,.103,0,-.011],[.250,.091,.080,0,-.01]],14);
  // Sculpted skate helmet: rounded shell, rubber rim, vents, rear adjuster.
  const helmet='#dba955',helmetLight='#e7c27b';
  shape(h,'rubber',rubber,[[.161,.116,.110,0,-.008],[.176,.129,.120,0,-.008],[.197,.131,.122,0,-.01]],16);
  shape(h,'paint',helmet,[[.180,.126,.120,0,-.011],[.212,.137,.126,0,-.012],[.255,.128,.118,0,-.016],[.298,.099,.091,0,-.016],[.325,.057,.060,0,-.017],[.336,.021,.027,0,-.017]],16,.92);
  shape(h,'paint',helmetLight,[[.296,.032,.074,0,-.015],[.325,.022,.057,0,-.015],[.337,.015,.026,0,-.015]],12);
  for(const side of [-1,1]){
    h.surface('rubber').box(side*.081,.300,-.024,.019,.014,.068,'#766a56',0,0,-side*.53);
    h.box(side*.119,.155,-.009,.012,.108,.020,rubber,0,0,-side*.18);
    h.box(side*.101,.080,.026,.016,.067,.018,rubber,.43,0,side*.38);
  }
  h.surface('rubber').box(0,.044,.078,.118,.014,.017,rubber);
  h.surface('metal').box(0,.043,.087,.025,.019,.010,steel);
  h.surface('rubber').box(0,.181,-.127,.081,.043,.022,rubber);
  const head=part(torso,'Downhill-facing helmet and sculpted face',h);head.position.y=.506;
  const limbs=new THREE.Group();limbs.name='Articulated limbs';root.add(limbs);
  const legs=[makeLeg(limbs,make,0),makeLeg(limbs,make,1)];
  const arms=[makeArm(limbs,make,color,0),makeArm(limbs,make,color,1)];
  root.userData={board,deck,hubs,feet,shoes,body,torso,head,legs,arms,
    leftArm:arms[0].upper,rightArm:arms[1].upper,
    scratch:{hip:V(),ankle:V(),shoulder:V(),wrist:V(),forward:V()},
  };
  poseSkater(root);return root;
}

// Forward is +Z. Knees and elbows bend with constant-length bones. Nothing
// scales a torso or stretches a limb to manufacture crouch or airtime.
export function poseSkater(root,{pitch=0,lean=0,tuck=false,brake=false,landing=0,
  flipProgress=0,airborne=false,airTime=0,verticalSpeed=0,steer=0,wheelTravel=0,idle=0}={}){
  const {board,deck,hubs,feet,shoes,body,torso,head,legs,arms,scratch}=root.userData;
  lean=clamp(Number.isFinite(lean)?lean:0,-1,1);
  steer=clamp(Number.isFinite(steer)?steer:0,-1,1);
  const t=unit(tuck),b=unit(brake),land=unit(landing),p=unit(flipProgress);
  const air=airborne?1:0;
  const arc=air*smooth(Math.max(0,airTime)/.18);
  const descent=air*smooth(Math.max(0,-verticalSpeed)/7.5);
  const crouch=clamp(.04+t*.19+b*.13+land*.19+arc*.14-descent*.07,0,.32);
  const flick=Math.sin(Math.PI*p),spin=TAU*(p-.055*Math.sin(TAU*p));
  const pop=air*(-.26*Math.sin(Math.PI*unit(airTime/.37))+.075*descent);
  const bank=p>0&&p<1?0:-lean*.18;
  // Clear the rotating deck and wheels with the minimum useful lift. A
  // smooth nose allowance covers the kick at the middle of the flip, not
  // an exaggerated whole-body jump disconnected from the board.
  const guard=smooth(p/.10)*smooth((1-p)/.10);
  const c=Math.cos(spin),s=Math.abs(Math.sin(spin));
  const boardSweep=Math.max((c>=0?.068+.118*guard:.002)*Math.abs(c)+.185*s,
    (c>=0?-.01:.16)*Math.abs(c)+.24*s);
  const lift=p>0&&p<1?Math.max(0,boardSweep-(SKATER_SHOE_DATUM-SKATER_DECK_PIVOT))*guard+.038*flick:0;
  // A little chassis roll seats the lower tire; the larger, independent
  // deck bank expresses the flex of the trucks during a carve.
  root.rotation.set(pitch,lean*.26+steer*.035,-lean*.075);
  board.rotation.set(pop,0,spin);
  deck.rotation.z=bank;
  const roll=Number.isFinite(wheelTravel)?wheelTravel/(SKATER_SCALE*SKATER_WHEEL_RADIUS):0;
  for(const hub of hubs)hub.rotation.x=roll%TAU;
  feet.position.set(0,SKATER_DECK_PIVOT+lift,0);
  feet.rotation.set(pop,0,bank);
  feet.updateMatrix();
  const idleShift=Number.isFinite(idle)?Math.sin(idle*2.3)*.008:0;
  for(let i=0;i<shoes.length;i++){
    const shoe=shoes[i],s=SKATER_STANCE[i];
    const slide=i===0?Math.sin(Math.PI*unit(p/.68))*(p>0&&p<.68?1:0):0;
    shoe.position.set(s.x+(i===0?.095*slide:-.028*flick),SKATER_SHOE_DATUM-SKATER_DECK_PIVOT+(i===0?.035*slide:.024*flick),
      s.z+(i===0?.085*slide:-.020*flick));
    shoe.rotation.set(i===0?-.16*slide:0,s.yaw+(i===0?.24*slide:0),0);
    shoe.updateMatrix();
  }
  const yaw=1.12+lean*.13-b*.17;
  body.position.set(lean*.10+t*.015,SKATER_SHOE_DATUM+lift+Math.max(.48,.78-crouch-lift*.60)+idleShift,
    .015+t*.095-b*.105+land*.025);
  body.rotation.set(0,yaw,0);body.updateMatrix();
  const dx=lean*.17+.07+t*.10,dz=.10+t*.42-b*.31+arc*.08;
  const localX=Math.cos(yaw)*dx-Math.sin(yaw)*dz,localZ=Math.sin(yaw)*dx+Math.cos(yaw)*dz;
  torso.rotation.set(localZ,-lean*.18-b*.10,-localX,'YXZ');torso.updateMatrix();
  head.rotation.set(-localZ*.54,-yaw+lean*.12,-torso.rotation.z*.62,'YXZ');
  for(let i=0;i<2;i++){
    const s=SKATER_STANCE[i],leg=legs[i],shoe=shoes[i];
    scratch.hip.set(s.side*.112,-.026,0).applyMatrix4(body.matrix);
    scratch.ankle.set(0,.108,-.052).applyMatrix4(shoe.matrix).applyMatrix4(feet.matrix);
    scratch.forward.set(Math.sin(shoe.rotation.y),.025,Math.cos(shoe.rotation.y)+s.side*.10).normalize();
    solve(leg,scratch.hip,scratch.ankle,scratch.forward);
    const arm=arms[i],side=s.side;
    scratch.shoulder.set(side*.193,.388,0).applyMatrix4(torso.matrix).applyMatrix4(body.matrix);
    const reach=.245+.085*b+.065*air-.09*t;
    const forwardArm=i===0?1:-1;
    scratch.wrist.copy(scratch.shoulder);
    scratch.wrist.x+=.12+t*.12+lean*.065;
    scratch.wrist.y+=-.315+.11*air+.045*b+forwardArm*lean*.08+idleShift;
    scratch.wrist.z+=forwardArm*(reach+.04*lean)+t*.065;
    scratch.forward.set(.15+side*.28,-.72,-side*.63).normalize();
    solve(arm,scratch.shoulder,scratch.wrist,scratch.forward);
  }
}
