import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAR_WHEEL_BOTTOM, carStyleIndex, RAMP, ROAD_GRADE, SKATER_DECK_PIVOT, SKATER_SHOE_DATUM } from './geometry.js';
import { applySurfaceAttributes, createSurfaceMaterial } from './materials.js';

// Each primitive carries its surface response through merging. Glass, rubber,
// paint and metal can share one draw call without sharing the same roughness.
const actorMaterial = createSurfaceMaterial('mixed', { vertexColors: true });
actorMaterial.name = 'Voxel actor surfaces';

// Rotate the interior alloy detail, not the tire silhouette or collider.
// The car's actual world travel drives the shared shader, so stopped cars
// and paused traffic stop rolling, without extra meshes or per-car uniforms.
export const CAR_WHEEL_RADIUS = .31;
const roadDistanceScale = Math.sqrt(1 + ROAD_GRADE ** 2);
const carMotion = { value: 1 };
const carLightLevel = { value: 0 };
export function setCarVisuals(motion, environment = {}) {
  carMotion.value = motion ? 1 : 0;
  carLightLevel.value = THREE.MathUtils.clamp(Math.max(environment.night || 0,
    (environment.fog || 0) * .45, (environment.rain || 0) * .3,
    (environment.snowfall || 0) * .22), 0, 1);
}
function carSurface(active) {
  const material = createSurfaceMaterial('mixed', {
    vertexColors: true,
    onBeforeCompile(shader) {
      shader.uniforms.carMotion = carMotion;
      shader.uniforms.carLightLevel = carLightLevel;
      shader.uniforms.carActive = { value: active ? 1 : 0 };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec3 carWheelPivot;\nuniform float carMotion;')
        .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
          mat2 wheelRotation = mat2(1.0);
          if (carWheelPivot.z > .5 && carMotion > .5) {
            float direction = modelMatrix[2].z < 0.0 ? -1.0 : 1.0;
            float travel = mod(modelMatrix[3].z, ${(2 * Math.PI * .31 / roadDistanceScale).toFixed(10)});
            float angle = direction * travel * ${(roadDistanceScale / .31).toFixed(10)};
            float c = cos(angle), s = sin(angle);
            wheelRotation = mat2(c, s, -s, c);
            objectNormal.yz = wheelRotation * objectNormal.yz;
          }
        `)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          if (carWheelPivot.z > .5 && carMotion > .5) {
            transformed.yz = carWheelPivot.xy + wheelRotation * (transformed.yz - carWheelPivot.xy);
          }
        `);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform float carLightLevel;\nuniform float carActive;')
        .replace('totalEmissiveRadiance += vec3(1.0, .65, .28) * surfaceWeather.z * 2.8;',
          'totalEmissiveRadiance += diffuseColor.rgb * carLightLevel * carActive * 3.1;');
    },
  });
  material.name = active ? 'Traffic paint and rolling hubs' : 'Parked vehicle surfaces';
  material.customProgramCacheKey = () => 'voxel-vehicle-v1';
  return material;
}
const movingCarMaterial = carSurface(true);
const parkedCarMaterial = carSurface(false);
const riderMaterial = createSurfaceMaterial('mixed', { vertexColors: true, nightFill: .18 });
riderMaterial.name = 'Readable rider surfaces';
const gold = createSurfaceMaterial('mixed', { vertexColors: true, emissive: '#d58b28', emissiveIntensity: 0.045, emissionDetail: 1 });
const goldDayEmission = new THREE.Color('#d58b28');
const goldNightEmission = new THREE.Color('#ffd582');
gold.name = 'Brushed gold tokens';
export function setCoinLighting(night = 0) {
  const darkness = Number.isFinite(night) ? THREE.MathUtils.clamp(night, 0, 1) : 0;
  gold.emissive.copy(goldDayEmission).lerp(goldNightEmission, darkness);
  gold.emissiveIntensity = .045 + darkness * .9;
}
const unitBox = new THREE.BoxGeometry(1, 1, 1);
const tempColor = new THREE.Color();
const tempMatrix = new THREE.Matrix4();
const tempQuaternion = new THREE.Quaternion();
const tempEuler = new THREE.Euler();
const tempPosition = new THREE.Vector3();
const tempScale = new THREE.Vector3();

function colourGeometry(geometry, colour) {
  const count = geometry.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  tempColor.set(colour);
  for (let i = 0; i < count; i++) tempColor.toArray(colours, i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return geometry;
}

function builder(defaultSurface = 'fabric', defaultOptions = {}, vehicle = false) {
  const pieces = [];
  let surface = defaultSurface;
  let surfaceOptions = defaultOptions;
  let wheelCenter = null;
  function add(geometry, colour) {
    if (vehicle) {
      const count = geometry.attributes.position.count;
      const pivots = new Float32Array(count * 3);
      if (wheelCenter) {
        for (let i = 0; i < count; i++) {
          pivots[i * 3] = wheelCenter[0];
          pivots[i * 3 + 1] = wheelCenter[1];
          pivots[i * 3 + 2] = 1;
        }
      }
      geometry.setAttribute('carWheelPivot', new THREE.BufferAttribute(pivots, 3));
    }
    pieces.push(applySurfaceAttributes(colourGeometry(geometry, colour), surface, surfaceOptions));
  }
  return {
    wheel(center = null) { wheelCenter = center; return this; },
    surface(kind, options = {}) {
      surface = kind;
      surfaceOptions = options;
      return this;
    },
    box(x, y, z, w, h, d, colour, rx = 0, ry = 0, rz = 0) {
      const geometry = unitBox.clone();
      tempQuaternion.setFromEuler(tempEuler.set(rx, ry, rz));
      tempMatrix.compose(tempPosition.set(x, y, z), tempQuaternion, tempScale.set(w, h, d));
      geometry.applyMatrix4(tempMatrix);
      add(geometry, colour);
      return this;
    },
    geometry(geometry, colour) {
      add(geometry, colour);
      return this;
    },
    finish(material = actorMaterial) {
      const geometry = mergeGeometries(pieces, false);
      pieces.forEach((piece) => piece.dispose());
      geometry.computeBoundingSphere();
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    },
  };
}

/** Forward is +Z; board and body have independent, useful lean pivots. */
export function createSkater(colour = '#e98066') {
  const root = new THREE.Group();
  root.name = 'Sunny the skater';
  const board = new THREE.Group();
  board.name = 'Skateboard';
  const deck = builder('wood', { roughness: 0.7 });
  deck.box(0, 0.22, 0, 0.52, 0.09, 1.47, '#f2cd75');
  deck.surface('rubber', { roughness: 0.98 }).box(0, 0.27, 0, 0.48, 0.055, 1.24, '#263b43');
  deck.surface('wood', { roughness: 0.68 }).box(0, 0.245, 0.74, 0.46, 0.075, 0.24, '#ee9d74', -0.2);
  deck.box(0, 0.245, -0.74, 0.46, 0.075, 0.24, '#ee9d74', 0.2);
  deck.surface('paint', { roughness: 0.58, metalness: 0 }).box(0, 0.305, 0.47, 0.47, 0.022, 0.12, '#f7dd83');
  deck.box(0, 0.305, -0.45, 0.47, 0.022, 0.1, '#72bbac');
  for (const z of [-0.5, 0.5]) {
    deck.surface('metal', { roughness: 0.34 }).box(0, 0.16, z, 0.65, 0.09, 0.1, '#b8c1bc');
    deck.box(0, 0.19, z, 0.17, 0.11, 0.19, '#667c7d');
    for (const x of [-0.29, 0.29]) {
      deck.surface('rubber', { roughness: 0.71 }).box(x, 0.12, z, 0.14, 0.22, 0.22, '#faf4d9');
      deck.surface('metal', { roughness: 0.28 }).box(x < 0 ? -0.367 : 0.367, 0.12, z, 0.018, 0.09, 0.09, '#d9926c');
    }
    for (const x of [-0.13, 0.13]) deck.surface('metal', { roughness: 0.25 }).box(x, 0.307, z, 0.025, 0.012, 0.025, '#c9d5cf');
  }
  const boardMesh = deck.finish(riderMaterial);
  boardMesh.geometry.translate(0, -SKATER_DECK_PIVOT, 0);
  board.position.y = SKATER_DECK_PIVOT;
  board.add(boardMesh);
  root.add(board);

  const body = new THREE.Group();
  body.name = 'Skater body';
  body.position.y = SKATER_SHOE_DATUM;
  const feet = new THREE.Group();
  feet.name = 'Skater shoes';
  feet.position.y = SKATER_SHOE_DATUM;
  const shoes = builder();
  const b = builder();
  // A sideways stance, sock stripes, white toe caps and bright little laces.
  for (const [x, z] of [[-0.08, -0.34], [0.07, 0.34]]) {
    shoes.surface('fabric').box(x + 0.055, 0.095, z, 0.4, 0.17, 0.24, '#f8f3e5', 0, 0.13);
    shoes.surface('rubber', { roughness: 0.88 }).box(x + 0.055, 0.025, z, 0.42, 0.045, 0.26, '#e0d4bd', 0, 0.13);
    b.surface('fabric').box(x + 0.05, 0.185, z, 0.15, 0.15, 0.17, '#fff8df');
    b.box(x + 0.05, 0.23, z, 0.157, 0.035, 0.177, '#e47760');
    b.surface('skin').box(x + 0.04, 0.335, z, 0.18, 0.16, 0.19, '#dca777');
    b.surface('fabric').box(x + 0.04, 0.46, z, 0.24, 0.22, 0.29, '#2e797e');
    shoes.surface('fabric').box(x - 0.01, 0.187, z - 0.045, 0.14, 0.018, 0.025, '#a7b5af');
    shoes.box(x - 0.01, 0.187, z + 0.025, 0.14, 0.018, 0.025, '#a7b5af');
  }
  b.box(0.01, 0.55, 0, 0.44, 0.27, 0.66, '#378e8c');
  b.box(0, 0.79, 0, 0.62, 0.4, 0.55, colour);
  b.box(0, 0.595, 0, 0.63, 0.075, 0.56, '#cd695c');
  b.box(0, 1.005, 0, 0.3, 0.07, 0.29, '#f4a587');
  // Tiny sun patch and the raised hoodie hood on the uphill side.
  b.box(0.05, 0.84, 0.286, 0.19, 0.15, 0.02, '#fff0be');
  b.box(0.05, 0.84, 0.299, 0.08, 0.08, 0.014, '#e7ae54');
  b.box(0, 0.98, -0.255, 0.38, 0.15, 0.18, '#f19d80');
  b.surface('skin').box(0, 1.095, 0.02, 0.24, 0.16, 0.26, '#e5b487');
  body.add(b.finish(riderMaterial));

  const head = new THREE.Group();
  head.name = 'Helmet and face';
  head.position.set(0, 1.22, 0.04);
  const h = builder('skin');
  h.box(0, 0.015, 0, 0.48, 0.44, 0.46, '#f1c496');
  h.box(-0.255, -0.005, 0, 0.07, 0.14, 0.12, '#eab68c');
  h.box(0.255, -0.005, 0, 0.07, 0.14, 0.12, '#eab68c');
  h.surface('paint', { roughness: 0.3, metalness: 0 }).box(0, 0.2, -0.04, 0.57, 0.26, 0.59, '#f6ce66');
  h.box(0, 0.355, -0.04, 0.43, 0.08, 0.45, '#ffe395');
  h.box(0, 0.085, 0.26, 0.55, 0.08, 0.13, '#dfaf4f');
  h.box(0, 0.405, -0.04, 0.07, 0.025, 0.34, '#ffe9ad');
  for (const x of [-0.155, 0.155]) {
    h.surface('rubber').box(x, 0.37, -0.13, 0.045, 0.025, 0.15, '#dbaa46');
    h.surface('glass').box(x, 0.01, 0.237, 0.085, 0.095, 0.026, '#343d40');
    h.box(x - 0.012, 0.035, 0.254, 0.025, 0.028, 0.012, '#fff7d7');
    h.surface('skin').box(x * 1.14, -0.085, 0.239, 0.08, 0.04, 0.018, '#e79b82');
  }
  h.box(0, -0.115, 0.246, 0.07, 0.024, 0.02, '#9d6455');
  h.surface('fabric').box(-0.238, -0.075, -0.03, 0.025, 0.24, 0.04, '#557577');
  h.box(0.238, -0.075, -0.03, 0.025, 0.24, 0.04, '#557577');
  head.add(h.finish(riderMaterial));
  body.add(head);

  const arms = [];
  for (const side of [-1, 1]) {
    const arm = new THREE.Group();
    arm.position.set(side * 0.28, 0.9, 0);
    arm.rotation.z = side * 0.33;
    arm.rotation.x = side * 0.13;
    const a = builder();
    a.box(side * 0.16, -0.08, 0, 0.28, 0.24, 0.26, colour, 0, 0, side * 0.28);
    a.surface('skin').box(side * 0.31, -0.15, 0.04, 0.2, 0.22, 0.23, '#efb58d');
    a.box(side * 0.4, -0.15, 0.04, 0.11, 0.2, 0.25, '#f4c396');
    arm.add(a.finish(riderMaterial));
    body.add(arm);
    arms.push(arm);
  }
  feet.add(shoes.finish(riderMaterial));
  root.add(feet, body);
  root.userData = { board, body, feet, head, leftArm: arms[0], rightArm: arms[1], arms };
  return root;
}

/** Keep the shoes planted when crouching and rotate flips around the deck. */
export function poseSkater(root, { pitch = 0, lean = 0, tuck = false, brake = false,
    landing = 0, flipProgress = 0 } = {}) {
  const {board, body, feet} = root.userData;
  root.rotation.set(pitch, lean * 0.36, -lean * 0.13);
  const progress = THREE.MathUtils.clamp(flipProgress, 0, 1);
  const angle = progress * Math.PI * 2;
  // The deck and wheels sweep up toward the feet during a flip. Lift the
  // shoes and rider over that envelope instead of rotating through them.
  const lift = 0.36 * Math.abs(Math.sin(angle)) + 0.17 * Math.sin(Math.PI * progress);
  board.rotation.z = angle;
  feet.position.y = SKATER_SHOE_DATUM + lift;
  body.position.y = SKATER_SHOE_DATUM + lift;
  body.scale.y = Math.max(0.76, 1 - (tuck ? 0.16 : 0) - (brake ? 0.10 : 0) - landing * 0.12);
}

// Cross sections are [z, halfWidth, bottom, top, corner bevel]. Each
// facet owns its vertices/normals, preserving the game's miniature aesthetic.
function carLoft(sections) {
  const rings = sections.map(([z,w,lo,hi,b]) => [
    [-w+b,lo,z],[w-b,lo,z],[w,lo+b,z],[w,hi-b,z],
    [w-b,hi,z],[-w+b,hi,z],[-w,hi-b,z],[-w,lo+b,z],
  ]);
  const positions=[],uvs=[],indices=[];
  const triangle=(a,b,c)=>{
    const offset=positions.length/3;
    positions.push(...a,...b,...c);
    uvs.push(0,0,1,0,1,1);
    indices.push(offset,offset+1,offset+2);
  };
  for(let j=0;j<rings.length-1;j++)for(let i=0;i<8;i++){
    const next=(i+1)%8,a=rings[j][i],b=rings[j][next];
    const c=rings[j+1][next],d=rings[j+1][i];
    triangle(a,b,c);triangle(a,c,d);
  }
  for(let i=1;i<7;i++){
    const rear=rings[0],front=rings[rings.length-1];
    triangle(rear[0],rear[i+1],rear[i]);
    triangle(front[0],front[i],front[i+1]);
  }
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  g.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

// A tapered cabin gives the windshield real rake, rather than attaching
// angled glass to the outside of a rectangular passenger compartment.
function carCabin(bottom,top) {
  const g=new THREE.BoxGeometry(1,1,1),p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const [y,w,rear,front]=p.getY(i)>0?top:bottom;
    p.setXYZ(i,p.getX(i)*2*w,y,THREE.MathUtils.lerp(rear,front,p.getZ(i)+.5));
  }
  p.needsUpdate=true;g.computeVertexNormals();
  return g;
}

function carPillar(b,from,to,width,depth,colour) {
  const a=new THREE.Vector3(...from),c=new THREE.Vector3(...to),d=c.clone().sub(a);
  const geometry=new THREE.BoxGeometry(width,d.length(),depth);
  geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize()));
  geometry.translate(...a.add(c).multiplyScalar(.5).toArray());
  b.geometry(geometry,colour);
}

function carWheel(b,side,z,style,rolling) {
  const tire='#263236',sidewall='#3b4546',chrome='#c9cec6';
  const disk=(radius,width,x,colour,kind,roughness)=>{
    const g=new THREE.CylinderGeometry(radius,radius,width,12);
    g.rotateZ(-Math.PI/2);g.translate(side*x,.37,z);
    b.surface(kind,{roughness}).geometry(g,colour);
  };
  // Twelve facets include the exact bottom support point at y=.06.
  disk(CAR_WHEEL_RADIUS,.25,.90,tire,'rubber',.92);
  disk(.273,.026,1.025,sidewall,'rubber',.88);
  disk(.207,.033,1.040,style===2?'#d9d8c8':chrome,'metal',.27);
  disk(.156,.018,1.061,'#495b60','metal',.48);
  // The narrow hub accents are the only rotating geometry. Their full
  // sweep remains inside the static wheel, including all collision bounds.
  if(rolling)b.wheel([.37-CAR_WHEEL_BOTTOM,z]);
  if(style===2){
    disk(.118,.019,1.076,'#dedbca','metal',.3);
    for(let i=0;i<4;i++){
      const a=i*Math.PI/2;
      b.surface('metal',{roughness:.5}).box(side*1.089,.37+Math.cos(a)*.083,z+Math.sin(a)*.083,.012,.037,.025,'#536568',a);
    }
  }else{
    const spokes=style===1?6:style===3?4:5;
    for(let i=0;i<spokes;i++){
      const a=i*Math.PI*2/spokes;
      b.surface('metal',{roughness:.25}).box(side*1.072,.37+Math.cos(a)*.106,z+Math.sin(a)*.106,.019,.135,style===3?.066:.039,style===3?'#829194':chrome,a);
    }
    disk(.062,.025,1.078,'#c6d0c8','metal',.23);
  }
  disk(.027,.016,1.094,'#617478','metal',.39);
  b.wheel();
}

// Four distinct body and bonnet profiles share only the physical wheelbase
// and lamp anchors. There is no common decorative belt-line or livery.
const CAR_BODY_PROFILES = [
  // Rounded compact hatchback.
  [[-1.72,.81,.66,.86,.055],[-1.38,.92,.66,.96,.065],
    [.76,.92,.66,.95,.065],[1.35,.88,.66,.91,.065],[1.72,.83,.66,.89,.05]],
  // Long, squared-off station wagon.
  [[-1.72,.86,.66,.94,.035],[-1.49,.945,.66,.97,.045],
    [.84,.945,.66,.97,.045],[1.42,.93,.66,.94,.04],[1.72,.83,.66,.89,.05]],
  // Upright delivery van with a short, rounded nose.
  [[-1.72,.85,.66,.91,.045],[-1.48,.945,.66,.99,.055],
    [.80,.945,.66,.99,.055],[1.27,.91,.66,.94,.055],[1.72,.83,.66,.89,.05]],
  // Utility pickup with squared fenders and a level bed platform.
  [[-1.72,.87,.66,.93,.035],[-1.48,.945,.66,.97,.04],
    [.90,.945,.66,.98,.04],[1.42,.93,.66,.96,.04],[1.72,.83,.66,.89,.05]],
];
const CAR_HOODS = [
  [[.77,.77,.91,.985,.035],[1.30,.74,.88,.955,.035],[1.69,.70,.865,.91,.025]],
  [[.77,.81,.93,.99,.02],[1.36,.79,.90,.975,.02],[1.69,.73,.865,.91,.019]],
  [[.90,.79,.92,.985,.04],[1.24,.77,.90,.96,.035],[1.69,.73,.865,.91,.019]],
  [[.83,.82,.94,1.045,.025],[1.31,.81,.92,1.025,.025],[1.69,.73,.865,.91,.019]],
];

export function createCar(colour = '#ebbd65', variant = 0, { rolling = false } = {}) {
  const root = new THREE.Group();
  const style = carStyleIndex(variant);
  root.name = ['Little city hatchback', 'Weekend surf wagon', 'Flower delivery van', 'Utility pickup'][style];
  const b = builder('paint', {}, true);
  const paint = new THREE.Color(colour);
  const lighter = paint.clone().lerp(new THREE.Color('#fff4dc'),.23);
  const darker = paint.clone().multiplyScalar(.72);
  const trim='#d8dcd0',black='#35474a',glass='#294953',reflection='#83a8af';

  // Wheels sit in real gaps in the lower bodywork. The chassis joins the
  // four corners behind the wheels rather than drawing a solid side slab.
  b.surface('metal',{roughness:.68}).box(0,.41,0,1.47,.25,3.16,'#354347');
  b.surface('paint').geometry(carLoft(CAR_BODY_PROFILES[style]),paint);
  for(const [z,d] of [[-1.60,.22],[0,1.34],[1.60,.22]]){
    b.surface('paint',{roughness:.39}).box(0,.57,z,1.81,.27,d,style===3?darker:paint);
  }
  b.surface('paint').geometry(carLoft(CAR_HOODS[style]),paint);
  if(style===3){
    // Raised center hood stamping, not an applied stripe.
    b.surface('paint').geometry(carLoft([
      [.94,.38,1.015,1.09,.02],[1.23,.34,1.005,1.075,.02],[1.55,.21,.945,.99,.015],
    ]),paint);
  }
  for(const side of [-1,1]){
    for(const z of [-1.05,1.05])carWheel(b,side,z,style,rolling);
    // Wheel-opening trim is three pieces and follows the tire shoulder.
    for(const z of [-1.05,1.05]){
      const archX=style===0?.921:.946;
      const archColour=style===3?black:paint;
      b.surface(style===3?'rubber':'paint',{roughness:style===3?.78:.42}).box(side*archX,.707,z,.043,.071,.52,archColour);
      for(const sign of [-1,1]){
        b.surface(style===3?'rubber':'paint',{roughness:style===3?.78:.42}).box(side*(archX-.01),.648,z+sign*.31,.052,.14,.08,archColour,sign*-.52);
        b.surface('rubber').box(side*.81,.44,z+sign*.365,.20,.14,.045,black);
      }
    }
    // Each vehicle owns its door layout and decoration. Hatch, van and
    // pickup have uninterrupted solid-color flanks, not a shared stripe.
    if(style===0){
      b.surface('paint',{roughness:.5}).box(side*.922,.772,-.40,.022,.15,.018,darker);
      b.surface('paint',{roughness:.42}).box(side*.929,.845,-.25,.027,.035,.13,darker);
    }else if(style===1){
      // Broad cream door inserts, separated by the body-color door gap.
      for(const [z,length] of [[-.77,.65],[.02,.83]]){
        b.surface('paint',{roughness:.43,metalness:0}).box(side*.947,.79,z,.026,.19,length,'#e8d4aa');
        b.surface('metal',{roughness:.3}).box(side*.964,.895,z+.20,.039,.043,.15,trim);
      }
      b.surface('paint',{roughness:.5}).box(side*.953,.79,-.405,.021,.20,.025,darker);
    }else if(style===2){
      b.surface('paint',{roughness:.5}).box(side*.948,.77,.03,.019,.16,.022,darker);
      b.surface('metal',{roughness:.35}).box(side*.959,.895,.24,.032,.047,.14,trim);
    }else{
      b.surface('paint',{roughness:.5}).box(side*.948,.77,-.18,.019,.16,.022,darker);
      b.surface('rubber',{roughness:.82}).box(side*.956,.465,.29,.12,.085,.78,black);
      b.surface('metal',{roughness:.42}).box(side*.958,.895,.18,.028,.043,.13,trim);
    }
    // Mirrors have a short stalk and an inset reflective face.
    b.surface('rubber').box(side*.94,1.035,.53,.14,.07,.10,black);
    b.surface('paint').box(side*1.045,1.07,.53,.18,.115,.20,paint);
    b.surface('glass').box(side*1.045,1.07,.423,.145,.077,.025,reflection);
    b.surface('paint',{roughness:.42}).box(side*1.14,1.069,.53,.02,.07,.135,darker);
    b.surface('lamp',{roughness:.25}).box(side*.953,.873,1.25,.019,.065,.11,'#e8b255');
  }

  // Grille, corner lenses, bumper guards and recessed license plates.
  // Rear lens centers match NightLights' existing brake instance transform.
  for(const sign of [-1,1]){
    b.surface('rubber',{roughness:.84}).box(0,.575,sign*1.735,1.77,.145,.16,black);
    if(style===0){
      b.surface('paint').box(0,.65,sign*1.758,1.76,.105,.14,paint);
    }else if(style===1){
      b.surface('metal',{roughness:.3}).box(0,.647,sign*1.765,1.88,.075,.13,trim);
      for(const side of [-1,1])b.surface('rubber').box(side*.59,.645,sign*1.839,.13,.085,.034,black);
    }else if(style===2){
      b.surface('rubber',{roughness:.86}).box(0,.642,sign*1.758,1.82,.12,.14,black);
    }else{
      b.surface('rubber',{roughness:.86}).box(0,.63,sign*1.758,1.84,.15,.14,black);
      b.surface('metal',{roughness:.52}).box(0,.566,sign*1.82,.74,.08,.055,'#899598');
    }
    b.surface('paint',{roughness:.72,metalness:0}).box(0,.70,sign*1.84,.48,.13,.021,'#faf4d9');
    for(const x of [-.13,-.055,.035,.12]){
      b.surface('paint',{roughness:.76,metalness:0}).box(x,.70,sign*1.853,.032,.065,.007,'#647475');
    }
  }
  b.surface('metal',{roughness:.42}).box(0,.81,1.729,.79,.23,.045,'#536769');
  b.surface('rubber',{roughness:.85}).box(0,.812,1.758,.71,.17,.022,'#303f42');
  if(style===2){
    // A tall van grille uses vertical bars instead of the wagon's chrome.
    for(const x of [-.24,-.12,0,.12,.24]){
      b.surface('metal',{roughness:.32}).box(x,.814,1.773,.017,.145,.017,trim);
    }
  }else if(style===1){
    for(const y of [.765,.814,.862]){
      b.surface('metal',{roughness:.31}).box(0,y,1.773,.68,.014,.017,trim);
    }
  }else if(style===3){
    for(const x of [-.24,0,.24]){
      b.surface('metal',{roughness:.48}).box(x,.814,1.773,.15,.14,.019,'#829194');
      b.surface('rubber').box(x,.814,1.786,.085,.095,.012,black);
    }
  }else{
    b.surface('metal',{roughness:.38}).box(0,.814,1.773,.57,.032,.017,'#9caaa9');
    b.surface('metal',{roughness:.24}).box(0,.862,1.773,.14,.037,.017,trim);
  }
  b.surface('metal',{roughness:.23}).box(0,.934,1.684,.095,.022,.08,trim);
  for(const side of [-1,1]){
    if(style===1){
      // Round vintage lamps, with a real circular chrome bezel.
      for(const [radius,depth,z,kind,colour] of [
        [.15,.039,1.721,'metal',trim],[.122,.025,1.748,'lamp','#fff0c0'],
      ]){
        const lens=new THREE.CylinderGeometry(radius,radius,depth,12);
        lens.rotateX(Math.PI/2);lens.translate(side*.67,.84,z);
        b.surface(kind,{roughness:kind==='lamp'?.17:.32}).geometry(lens,colour);
      }
    }else{
      const lampWidth=style===0?.33:style===2?.23:.28;
      const lampHeight=style===0?.105:style===2?.22:.15;
      b.surface(style===3?'rubber':'metal',{roughness:style===3?.8:.32}).box(side*.67,.84,1.721,lampWidth+.04,lampHeight+.04,.035,style===3?black:trim);
      b.surface('lamp',{roughness:.17}).box(side*.67,.84,1.747,lampWidth,lampHeight,.025,'#fff0c0');
      if(style===3)b.surface('lamp',{roughness:.15}).box(side*.67,.937,1.76,.24,.035,.02,'#fff8df');
    }
    b.surface('glass',{roughness:.2}).box(side*.84,.79,1.748,.055,.065,.029,'#eab35c');
    b.surface('metal',{roughness:.4}).box(side*.67,.80,-1.718,.35,.23,.028,'#6e6061');
    b.surface('glass',{roughness:.16}).box(side*.67,.80,-1.738,.32,.18,.022,'#d76053');
    b.surface('glass',{roughness:.17}).box(side*.67,.727,-1.751,.25,.030,.008,'#f2c49c');
    // Distinct inner lens details without changing the common brake anchor.
    b.surface('glass',{roughness:.2}).box(side*.67,.855,-1.752,.20,.024,.008,style===2?'#dcad6b':'#ee8574');
  }
  b.surface('metal',{roughness:.55}).box(.61,.45,-1.729,.20,.09,.21,'#8a9692');
  b.surface('rubber').box(.61,.45,-1.843,.13,.052,.021,'#3d4c4b');

  if(style===2){
    // Rounded-shoulder delivery van: body-color roof and a florist panel.
    b.surface('paint').geometry(carLoft([
      [-1.49,.825,.91,1.66,.065],[-1.36,.875,.91,1.68,.075],
      [.63,.875,.91,1.68,.075],[.91,.79,.91,1.60,.06],
    ]),paint);
    b.surface('paint',{roughness:.38}).geometry(carLoft([
      [-1.50,.83,1.61,1.71,.025],[-1.36,.895,1.62,1.74,.025],
      [.62,.895,1.62,1.74,.025],[.88,.81,1.58,1.70,.025],
    ]),lighter);
    b.surface('metal',{roughness:.38}).box(0,1.32,.921,1.49,.50,.029,black);
    b.surface('glass').box(0,1.32,.942,1.39,.43,.019,glass);
    b.surface('paint').box(0,1.32,.956,.044,.44,.018,paint);
    b.surface('glass').box(-.39,1.49,.955,.48,.035,.012,reflection);
    for(const side of [-1,1]){
      b.surface('glass').box(side*.882,1.31,.34,.026,.43,.59,glass);
      b.surface('glass').box(side*.899,1.47,.34,.012,.035,.49,reflection);
      b.surface('paint',{roughness:.5}).box(side*.882,1.21,-.03,.021,.66,.022,darker);
      b.surface('paint',{roughness:.45}).box(side*.884,1.31,-.75,.025,.49,.93,'#f6ebd4');
      // Pixel-art flower and leaves, deliberately legible from overhead.
      b.box(side*.904,1.29,-.77,.017,.24,.046,'#6b9676');
      b.box(side*.905,1.23,-.68,.018,.073,.16,'#7da57e');
      b.box(side*.906,1.39,-.77,.017,.24,.10,'#e89873');
      b.box(side*.906,1.39,-.77,.017,.10,.25,'#e89873');
      b.box(side*.918,1.39,-.77,.015,.077,.077,'#edbe60');
      b.surface('metal',{roughness:.33}).box(side*.897,1.06,-.05,.029,.047,.16,trim);
    }
    for(const side of [-1,1]){
      b.surface('glass').box(side*.40,1.43,-1.51,.57,.29,.025,glass);
      b.surface('glass').box(side*.40,1.54,-1.527,.47,.030,.012,reflection);
      b.surface('metal',{roughness:.35}).box(side*.13,1.10,-1.52,.11,.049,.025,trim);
      for(const y of [1.13,1.53])b.surface('metal',{roughness:.41}).box(side*.76,y,-1.518,.09,.09,.027,trim);
    }
    b.surface('paint').box(0,1.27,-1.52,.035,.72,.022,darker);
    for(const z of [-1.12,-.56,.0,.56]){
      b.surface('paint',{roughness:.48}).box(0,1.725,z,1.26,.023,.035,lighter);
    }
  }else if(style===3){
    // Short, forward cab and a genuinely recessed cargo bed. The rails and
    // tailgate stand above a dark floor, with open air above the cargo area.
    b.surface('glass').geometry(carCabin([.97,.82,-.19,.92],[1.49,.70,-.12,.48]),glass);
    b.surface('paint').geometry(carCabin([1.46,.74,-.17,.53],[1.60,.69,-.12,.47]),paint);
    for(const side of [-1,1]){
      b.surface('paint',{roughness:.39});
      carPillar(b,[side*.83,.98,-.19],[side*.71,1.49,-.12],.067,.12,paint);
      carPillar(b,[side*.83,.98,.92],[side*.71,1.49,.48],.067,.12,paint);
      b.surface('paint').box(side*.88,1.065,-.86,.15,.24,1.39,paint);
      b.surface('rubber',{roughness:.88}).box(side*.88,1.193,-.86,.16,.025,1.39,black);
      b.surface('glass').box(side*.733,1.38,.20,.025,.032,.29,reflection,0,0,side*.22);
    }
    b.surface('paint').box(0,1.065,-1.56,1.79,.24,.17,paint);
    b.surface('rubber',{roughness:.88}).box(0,1.193,-1.56,1.79,.025,.17,black);
    b.surface('rubber',{roughness:.92}).box(0,.985,-.87,1.58,.065,1.30,'#354347');
    for(const x of [-.60,-.40,-.20,0,.20,.40,.60]){
      b.surface('rubber',{roughness:.88}).box(x,1.026,-.87,.042,.025,1.22,'#465659');
    }
    b.surface('paint',{roughness:.45}).box(0,1.095,-.21,1.63,.23,.10,paint);
    b.surface('glass').box(-.22,1.38,.584,.46,.035,.025,reflection,-.72);
    b.surface('metal',{roughness:.4}).box(0,1.104,-1.651,.23,.047,.022,trim);
  }else{
    // Distinct rake, rear profile and roof length for the hatch and wagon.
    const wagon=style===1;
    const low=[.94,.82,wagon?-1.43:-1.28,.90];
    const high=[1.39,.72,wagon?-1.27:-.96,.43];
    b.surface('glass').geometry(carCabin(low,high),glass);
    b.surface('paint').geometry(carCabin(
      [1.365,.75,high[2]-.045,high[3]+.045],
      [1.50,.69,high[2]+.035,high[3]-.02]
    ),wagon?'#e8dfcb':'#35474a');
    for(const side of [-1,1]){
      for(const z of [low[2],-.20,low[3]]){
        const t=(z-low[2])/(low[3]-low[2]);
        const topZ=THREE.MathUtils.lerp(high[2],high[3],t);
        b.surface('paint',{roughness:.38});
        carPillar(b,[side*.83,.96,z],[side*.728,1.39,topZ],.047,.105,paint);
      }
      const topReflectionX=side*.758;
      b.surface('glass').box(topReflectionX,1.29,wagon?-.65:.12,.019,.032,wagon?.54:.39,reflection,0,0,side*.22);
      if(wagon){
        b.surface('metal',{roughness:.4}).box(side*.59,1.535,-.40,.055,.075,1.48,black);
      }
    }
    // Reflections sit on the sloping windshield, not a vertical fake pane.
    b.surface('glass').box(-.24,1.30,.535,.68,.036,.026,reflection,-.80);
    b.surface('rubber',{roughness:.75}).box(0,1.002,.858,.98,.025,.035,black,-.80);
    b.surface('metal',{roughness:.5}).box(0,1.02,low[2]-.015,.40,.038,.027,black);
    if(wagon){
      for(const z of [-.85,.38]){
        b.surface('metal',{roughness:.42}).box(0,1.574,z,1.54,.065,.095,'#465c61');
      }
      // Broad color-blocked ends instead of longitudinal racing stripes.
      const tail=[-.91,.305,1.615,1.75,.025],nose=[.82,.28,1.615,1.75,.025];
      b.surface('paint',{roughness:.32,metalness:0}).geometry(carLoft([
        [-1.68,.15,1.615,1.723,.023],[-1.46,.29,1.615,1.75,.025],tail,
      ]),'#d87e65');
      b.geometry(carLoft([tail,[-.30,.32,1.615,1.75,.025],nose]),'#f3e7cb');
      b.geometry(carLoft([nose,[1.05,.27,1.615,1.75,.025],
        [1.42,.10,1.62,1.715,.025],[1.50,.045,1.64,1.695,.015],
      ]),'#7aa7a0');
      for(const z of [-.85,.38]){
        b.surface('fabric').box(0,1.75,z,.65,.025,.055,'#50686c');
      }
    }else{
      // A flush sunroof inset and bright sky highlight read from above.
      b.surface('metal',{roughness:.34}).box(0,1.513,-.23,1.20,.018,1.02,'#35474a');
      b.surface('glass').box(0,1.527,-.23,1.12,.015,.94,'#456f7a');
      b.surface('glass').box(-.29,1.538,-.47,.14,.01,.32,'#83a8af');
    }
  }
  const mesh=b.finish(rolling ? movingCarMaterial : parkedCarMaterial);
  mesh.geometry.translate(0,-CAR_WHEEL_BOTTOM,0);
  mesh.geometry.computeBoundingBox();
  mesh.geometry.computeBoundingSphere();
  const {min,max}=mesh.geometry.boundingBox;
  root.add(mesh);
  root.userData.halfWidth=Math.max(-min.x,max.x);
  root.userData.halfLength=Math.max(-min.z,max.z);
  return root;
}

function wedgeGeometry(width, length, height, offsetX = 0) {
  const x0 = offsetX - width / 2;
  const x1 = offsetX + width / 2;
  const z0 = -length / 2;
  const z1 = length / 2;
  const positions = [
    x0,0,z0, x0,height,z1, x1,height,z1, x0,0,z0, x1,height,z1, x1,0,z0,
    x0,0,z0, x0,0,z1, x0,height,z1,
    x1,0,z0, x1,height,z1, x1,0,z1,
    x0,0,z1, x1,0,z1, x1,height,z1, x0,0,z1, x1,height,z1, x0,height,z1,
    x0,0,z0, x1,0,z0, x1,0,z1, x0,0,z0, x1,0,z1, x0,0,z1,
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(positions.length / 3 * 2), 2));
  geometry.computeVertexNormals();
  // All batch primitives must share indexed/non-indexed representation.
  const index = Array.from({ length: positions.length / 3 }, (_, i) => i);
  geometry.setIndex(index);
  return geometry;
}

/** The low end is -Z; the launch lip at +Z rises 1.08 world units. */
export function createRamp() {
  const root = new THREE.Group();
  root.name = 'Hand-built neighborhood kicker';
  const b = builder('wood');
  const length = RAMP.halfLength * 2;
  const angle = -Math.atan(RAMP.rise / length);
  b.geometry(wedgeGeometry(2.65, length, RAMP.rise), '#b27e4d');
  b.surface('paint', { roughness: 0.6, metalness: 0 }).geometry(wedgeGeometry(0.1, length, RAMP.rise + 0.03, -RAMP.halfWidth + 0.05), '#398d8a');
  b.geometry(wedgeGeometry(0.1, length, RAMP.rise + 0.03, RAMP.halfWidth - 0.05), '#398d8a');
  for (let i = 0; i < 16; i++) {
    const z = -1.88 + i * 0.25;
    const y = (z + 2) * 0.27 + 0.028;
    b.surface('wood').box(0, y, z, 2.61, 0.055, 0.24, i % 3 === 0 ? '#e7be80' : i % 3 === 1 ? '#dcae6f' : '#f0c88e', angle);
    for (const x of [-1.16, 1.16]) b.surface('metal', { roughness: 0.46 }).box(x, y + 0.039, z, 0.033, 0.012, 0.033, '#9d7955');
  }
  b.surface('metal', { roughness: 0.38 }).box(0, 1.093, 2, 2.8, 0.08, 0.11, '#f5e8bd');
  // Road-readable cream chevrons painted onto the inclined deck.
  for (const z of [-0.95, 0.05, 1.05]) {
    for (const side of [-1, 1]) {
      const cx = side * 0.26;
      const cy = (z + 2) * 0.27 + 0.081;
      b.surface('paint', { roughness: 0.83, metalness: 0 }).box(cx, cy, z, 0.16, 0.018, 0.68, '#fff2cb', angle, side * -0.76);
    }
  }
  // Side braces are low enough to never read as crash barriers.
  for (const side of [-1, 1]) {
    b.surface('paint', { roughness: 0.68, metalness: 0 }).box(side * 1.405, 0.36, 0.7, 0.025, 0.17, 1.36, '#64b7a6', -0.35);
    b.box(side * 1.405, 0.67, 1.36, 0.025, 0.18, 0.5, '#f1d487');
  }
  const mesh = b.finish();
  // Shear the ramp to the road grade instead of pitching it: pitching moves
  // the elevated lip forward, invalidating the simulation's horizontal Z.
  mesh.geometry.applyMatrix4(new THREE.Matrix4().set(
    1, 0, 0, 0,
    0, 1, -ROAD_GRADE, 0,
    0, 0, 1, 0,
    0, 0, 0, 1,
  ));
  root.add(mesh);
  root.userData = { halfWidth: RAMP.halfWidth, halfLength: RAMP.halfLength, launchHeight: RAMP.rise + RAMP.deckOffset };
  return root;
}

export function createCoin() {
  const root = new THREE.Group();
  root.name = 'Golden sun token';
  const b = builder('metal', { roughness: 0.23, metalness: 0.95 });
  const outer = new THREE.CylinderGeometry(0.37, 0.37, 0.14, 8);
  b.geometry(outer, '#e4a744');
  const inner = new THREE.CylinderGeometry(0.285, 0.285, 0.145, 8);
  inner.translate(0, 0.018, 0);
  b.geometry(inner, '#ffda68');
  b.box(0, 0.1, 0, 0.12, 0.02, 0.36, '#fff4b0', 0, -0.35);
  b.box(0, 0.102, 0, 0.32, 0.024, 0.11, '#fff4b0', 0, -0.35);
  root.add(b.finish(gold));
  root.rotation.x = 0.2;
  return root;
}

/** Little sidewalk neighbors. Their feet are at Y=0 and they face +Z. */
export const PEDESTRIAN_STYLES = 10;
export function createPedestrian(variant = 0) {
  const index = Math.abs(Math.trunc(variant)) % PEDESTRIAN_STYLES;
  const palettes = [
    { shirt: '#de7e67', trousers: '#466779', skin: '#edbc91', hair: '#60483d', accent: '#edc767' },
    { shirt: '#6ea9ba', trousers: '#526e65', skin: '#f1ceaa', hair: '#ad734e', accent: '#f6df9e' },
    { shirt: '#b397c6', trousers: '#437b80', skin: '#a97454', hair: '#3d3934', accent: '#e6c496' },
    { shirt: '#e6bd60', trousers: '#688b78', skin: '#dca47c', hair: '#ddd7c6', accent: '#c97e76' },
    { shirt: '#78988a', trousers: '#c6a67b', skin: '#bf885f', hair: '#453b37', accent: '#b7c4ca' },
    { shirt: '#d1aa70', trousers: '#586c86', skin: '#e9bc94', hair: '#885f46', accent: '#e6e0cb' },
    { shirt: '#d9d6c3', trousers: '#567785', skin: '#855a45', hair: '#3d3634', accent: '#b87865' },
    { shirt: '#85a4b2', trousers: '#646c65', skin: '#e1ae86', hair: '#79523e', accent: '#f1c879' },
    { shirt: '#a9b08a', trousers: '#7a6961', skin: '#c18b6a', hair: '#584339', accent: '#51636a' },
    { shirt: '#bd8994', trousers: '#627d77', skin: '#f1cfad', hair: '#a0785c', accent: '#e8cfa5' },
  ];
  const p = palettes[index];
  const root = new THREE.Group();
  root.name = [
    'Neighbor with a backpack','Sun-hat stroller','Neighbor bringing home groceries','Garden walker',
    'Commuter with a shoulder bag','Morning runner','Striped-shirt sailor','Hooded walker',
    'Neighborhood photographer','Neighbor in a knit cap'
  ][index];
  const b = builder();
  for (const side of [-1, 1]) {
    const z = side * 0.045;
    b.surface('fabric').box(side * 0.105, 0.055, z + 0.03, 0.15, 0.11, 0.24, '#f8efd9');
    b.surface('rubber').box(side * 0.105, 0.018, z + 0.03, 0.16, 0.035, 0.25, '#bcae94');
    b.surface('fabric').box(side * 0.105, 0.16, z, 0.11, 0.11, 0.13, '#f4e9cd');
    b.surface('fabric').box(side * 0.105, 0.325, z, 0.15, 0.29, 0.17, p.trousers);
  }
  b.surface('fabric').box(0, 0.485, 0, 0.36, 0.11, 0.24, p.trousers);
  b.surface('fabric').box(0, 0.67, 0, 0.39, 0.35, 0.27, p.shirt);
  b.box(0, 0.49, 0, 0.4, 0.045, 0.28, new THREE.Color(p.shirt).multiplyScalar(0.9));
  b.surface('skin').box(0, 0.868, 0, 0.15, 0.1, 0.15, p.skin);
  for (const side of [-1, 1]) {
    b.surface('fabric').box(side * 0.245, 0.702, side * -0.02, 0.13, 0.23, 0.19, p.shirt, side * 0.12, 0, side * 0.08);
    b.surface('skin').box(side * 0.255, 0.53, side * -0.04, 0.11, 0.17, 0.14, p.skin);
  }
  b.surface('skin').box(0, 1.055, 0.015, 0.35, 0.33, 0.32, p.skin);
  b.surface('fabric').box(0, 1.23, -0.015, 0.38, 0.11, 0.36, p.hair);
  b.surface('fabric').box(0, 1.125, -0.151, 0.37, 0.24, 0.065, p.hair);
  b.surface('fabric').box(-0.15, 1.17, 0.11, 0.07, 0.14, 0.13, p.hair);
  b.surface('glass').box(-0.075, 1.068, 0.18, 0.043, 0.051, 0.018, '#344344');
  b.box(0.075, 1.068, 0.18, 0.043, 0.051, 0.018, '#344344');
  b.surface('skin').box(0, 0.975, 0.182, 0.056, 0.018, 0.016, '#a36b58');
  b.surface('skin').box(0, 1.023, 0.184, 0.045, 0.04, 0.033, p.skin);
  if (index === 0) {
    b.surface('fabric').box(0, 0.68, -0.218, 0.28, 0.32, 0.16, p.accent);
    b.box(0, 0.605, -0.31, 0.21, 0.11, 0.035, '#d4a758');
    for (const side of [-1, 1]) b.box(side * 0.13, 0.68, 0.145, 0.045, 0.3, 0.018, '#e9c46a');
    b.surface('fabric').box(0, 1.301, -0.02, 0.25, 0.06, 0.27, p.hair);
  } else if (index === 1) {
    b.surface('fabric').box(0, 1.275, 0.015, 0.56, 0.055, 0.53, p.accent);
    b.box(0, 1.35, -0.01, 0.35, 0.12, 0.33, '#f0d795');
    b.box(0, 1.307, -0.01, 0.36, 0.036, 0.34, '#cf9a73');
    b.box(0.08, 0.71, 0.143, 0.1, 0.08, 0.018, '#f4e8ce');
  } else if (index === 2) {
    b.surface('fabric').box(-0.02, 1.31, -0.035, 0.3, 0.12, 0.28, p.hair);
    b.surface('fabric').box(0.12, 1.255, -0.13, 0.2, 0.16, 0.19, p.hair);
    b.surface('fabric').box(0.348, 0.338, -0.035, 0.21, 0.27, 0.22, p.accent);
    b.box(0.348, 0.48, -0.035, 0.16, 0.035, 0.17, '#cfa879');
    b.box(0.292, 0.502, -0.035, 0.025, 0.095, 0.11, '#bda180');
    b.box(0.398, 0.502, -0.035, 0.025, 0.095, 0.11, '#bda180');
    b.surface('foliage').box(0.36, 0.495, -0.07, 0.1, 0.06, 0.1, '#77a477');
    b.box(0.41, 0.488, 0.01, 0.06, 0.1, 0.06, '#d8896c');
  } else if (index === 3) {
    b.surface('fabric').box(0, 1.3, -0.04, 0.27, 0.09, 0.28, p.hair);
    b.surface('fabric').box(0, 0.83, 0.157, 0.3, 0.06, 0.025, p.accent);
    b.surface('fabric').box(0.11, 0.74, 0.166, 0.075, 0.17, 0.03, p.accent);
    for (const side of [-1, 1]) b.surface('glass', { roughness: 0.2 }).box(side * 0.075, 1.068, 0.192, 0.081, 0.074, 0.016, '#657c72');
    b.box(0, 1.075, 0.196, 0.07, 0.015, 0.013, '#657c72');
  } else if (index === 4) {
    // Structured cap, diagonal strap and compact messenger bag.
    b.surface('fabric').box(0,1.285,-.015,.38,.10,.35,p.accent);
    b.box(0,1.25,.192,.32,.045,.17,p.accent);
    b.box(.19,.62,-.10,.21,.25,.24,'#a68a68');
    b.box(.19,.73,.035,.22,.05,.045,'#d7bd8c');
    b.box(0,.69,.15,.045,.36,.024,'#8e755f',0,0,.60);
  } else if (index === 5) {
    // Runner's visor, sleeved top and small sports bottle.
    b.surface('fabric').box(0,1.25,0,.39,.065,.35,p.accent);
    b.box(0,1.24,.205,.31,.035,.14,p.accent);
    b.box(0,.76,.143,.30,.065,.025,'#ebd9b1');
    b.box(0,.57,.143,.27,.045,.025,'#b8845a');
    b.surface('paint').box(-.28,.48,-.01,.12,.22,.12,'#84a7ac');
    b.box(-.28,.60,-.01,.09,.04,.09,'#e8d9b7');
  } else if (index === 6) {
    // Breton-style striped jersey and small coastal cap.
    for(let i=0;i<4;i++)b.surface('fabric').box(0,.54+i*.08,.143,.38,.036,.022,'#71869a');
    b.box(0,1.28,-.025,.40,.08,.36,'#69808d');
    b.box(0,1.26,.19,.32,.035,.14,'#4e6875');
    b.box(.13,.81,.16,.11,.065,.023,p.accent);
  } else if (index === 7) {
    // Lightweight hood, contrasting zip and cuffs.
    b.surface('fabric').box(0,1.25,-.065,.41,.14,.29,p.shirt);
    for(const side of [-1,1])b.box(side*.18,1.13,-.04,.072,.25,.32,p.shirt);
    b.box(0,1.10,-.177,.40,.25,.08,p.shirt);
    b.box(0,.67,.151,.027,.34,.023,p.accent);
    for(const side of [-1,1])b.box(side*.25,.575,-.03,.12,.075,.16,p.accent);
  } else if (index === 8) {
    // Camera body, lens and two neck straps, all within the existing hull.
    for(const side of [-1,1])b.surface('fabric').box(side*.09,.75,.153,.028,.22,.025,p.accent,0,0,-side*.2);
    b.surface('paint').box(0,.62,.19,.23,.14,.11,p.accent);
    b.surface('glass').box(0,.62,.258,.11,.105,.05,'#374e56');
    b.surface('metal').box(-.075,.70,.19,.055,.035,.06,'#c7c5b6');
  } else {
    // Knit cap with pompom and contrasting patch pockets.
    b.surface('fabric').box(0,1.285,-.012,.39,.10,.36,p.accent);
    b.box(0,1.35,-.012,.30,.07,.28,p.accent);
    b.box(0,1.407,-.012,.12,.075,.12,'#f3e1c5');
    b.box(0,1.255,-.012,.40,.055,.37,'#b89e83');
    for(const side of [-1,1])b.box(side*.10,.58,.145,.115,.12,.025,'#e2b1a6');
  }
  root.add(b.finish());
  root.userData.variant = index;
  return root;
}

export function createMarineCraft(variant=0){
  const index=((Math.trunc(variant)%5)+5)%5;
  const styles=[
    {name:'Sunfish sailing dinghy',color:'#e2b365',width:.72,length:1.82},
    {name:'Classic cabin cruiser',color:'#7ba9a5',width:.86,length:2.05},
    {name:'Coastal fishing boat',color:'#b87760',width:.90,length:2.12},
    {name:'Twin-hull sailing catamaran',color:'#c7b9d0',width:.64,length:1.84},
    {name:'Sea kayak',color:'#e3b569',width:.32,length:1.51},
  ];
  const s=styles[index],root=new THREE.Group(),b=builder('paint');
  const cream='#eee2cb',dark='#526b73',wood='#b69571',glass='#668f9c';
  root.name=s.name;root.userData.variant=index;
  function hull(x,w,l,colour,bottom=-.23,top=.35){
    const bevel=Math.min(w*.16,(top-bottom)*.18);
    const sections=[
      [-l,w*.70,bottom+.04,top-.035,bevel*.70],
      [-l*.73,w,bottom,top,bevel],
      [l*.39,w*.96,bottom,top,bevel],
      [l*.78,w*.56,bottom+.07,top+.015,bevel*.66],
      [l,w*.20,bottom+.15,top+.04,bevel*.24],
    ];
    b.surface('paint').geometry(carLoft(sections).translate(x,0,0),colour);
    b.surface('wood').box(x,top-.035,-l*.12,w*1.53,.11,l*1.37,wood);
    for(const dir of [-1,1])b.surface('paint').box(x+dir*w*.91,top-.035,-l*.14,.055,.095,l*1.25,cream);
  }
  function mast(x,z,height,base=.37){
    b.surface('metal').box(x,base+height/2,z,.075,height,.075,dark);
  }
  function sail(x,z,height,length,colour,dir=1){
    // Actual triangular, thickened sail rather than a flat rectangle. The
    // existing actor batch expects indexed geometry with positions, normals
    // and UVs; index the independently normaled extrusion vertices.
    const shape=new THREE.Shape();
    shape.moveTo(0,0);shape.lineTo(dir*length,0);shape.lineTo(0,height);shape.closePath();
    const geo=new THREE.ExtrudeGeometry(shape,{depth:.045,bevelEnabled:false,steps:1});
    if(!geo.index)geo.setIndex(Array.from({length:geo.attributes.position.count},(_,i)=>i));
    geo.rotateY(Math.PI/2);geo.translate(x-.0225,.48,z);
    b.surface('fabric').geometry(geo,colour);
    b.surface('metal').box(x,.46,z-dir*length/2,.065,.075,length+.06,dark);
  }
  if(index===3){
    for(const x of [-.60,.60])hull(x,.37,1.84,cream,-.18,.31);
    b.surface('fabric').box(0,.31,-.18,1.10,.075,1.83,'#9aa9a4');
    for(const z of [-.86,.72])b.surface('metal').box(0,.35,z,1.67,.11,.12,dark);
    mast(0,.25,2.95,.35);sail(0,.25,2.65,1.62,'#f1e1b8');
    sail(0,.42,1.70,1.06,s.color,-1);
    b.surface('paint').box(0,.43,-1.05,.66,.15,.48,s.color);
  }else if(index===4){
    hull(0,s.width,s.length,s.color,-.13,.23);
    b.surface('rubber').box(0,.25,-.16,.43,.09,.63,dark);
    b.surface('fabric').box(0,.48,-.17,.28,.40,.29,'#8ea9a0');
    b.surface('skin').box(0,.76,-.17,.23,.22,.23,'#d9b18b');
    b.surface('fabric').box(0,.89,-.17,.26,.07,.24,'#e4d4b4');
    b.surface('wood').box(0,.46,.03,1.52,.055,.06,wood,0,-.26,.10);
    for(const dir of [-1,1])b.surface('paint').box(dir*.72,.47+dir*.07,.03+dir*.19,.29,.08,.17,cream,0,-.26,.10);
  }else{
    hull(0,s.width,s.length,s.color);
    if(index===0){
      mast(0,.22,2.82);sail(0,.22,2.50,1.52,cream);sail(0,.35,1.62,.96,'#d29475',-1);
      b.surface('wood').box(0,.44,-.63,1.08,.12,.31,wood);
      b.surface('metal').box(0,.26,-1.83,.11,.48,.21,dark);
    }else if(index===1){
      b.surface('paint').box(0,.69,.26,1.23,.69,1.57,cream);
      for(const dir of [-1,1])b.surface('window').box(dir*.622,.78,.25,.05,.36,1.12,glass);
      b.surface('window').box(0,.81,1.05,1.10,.37,.075,glass);
      b.surface('paint').box(0,1.10,.26,1.42,.15,1.70,s.color);
      b.surface('wood').box(0,.46,-1.05,1.25,.16,.46,wood);
      for(const dir of [-1,1])b.surface('metal').box(dir*.64,.57,-1.05,.085,.37,.085,dark);
      b.surface('paint').box(0,.36,-1.96,.40,.46,.31,dark);
    }else{
      b.surface('paint').box(0,.76,.46,1.29,.81,1.36,cream);
      b.surface('window').box(0,.87,1.15,1.10,.35,.05,glass);
      for(const dir of [-1,1])b.surface('window').box(dir*.657,.87,.46,.06,.36,.92,glass);
      b.surface('paint').box(0,1.23,.46,1.48,.16,1.52,s.color);
      b.surface('metal').box(0,1.63,.46,.08,.78,.08,dark);
      b.surface('lamp').box(0,2.03,.46,.13,.12,.13,'#efdba7');
      for(const x of [-.43,.43]){
        b.surface('wood').box(x,.49,-.75,.53,.35,.70,wood);
        for(let i=0;i<3;i++)b.surface('paint').box(x,.69,-.98+i*.23,.46,.05,.15,'#a3b4a2');
      }
      b.surface('metal').box(0,.71,-1.43,.085,.70,.085,dark);
      b.surface('metal').box(0,1.06,-1.20,.08,.09,.59,dark);
    }
  }
  const craft=b.finish();root.add(craft);root.userData.craft=craft;
  // A compact V-shaped wake uses shallow water-colored strips. It stays
  // on the water plane while the craft alone rolls and bobs.
  const wake=builder('water',{roughness:.31});
  for(let i=0;i<4;i++)for(const dir of [-1,1]){
    const width=index===4?.06:.095,dx=s.width*.66+i*.105;
    wake.box(dir*dx,.016,-s.length-.38-i*.46,width,.014,.57,i%2?'#98c4bd':'#bdd6ca',0,-dir*.30);
  }
  const wakeMesh=wake.finish();wakeMesh.castShadow=false;wakeMesh.receiveShadow=false;
  root.add(wakeMesh);root.userData.wake=wakeMesh;
  return root;
}

/** A low, long little dachshund with a bright collar and a raised tail. */
export function createDog() {
  const root = new THREE.Group();
  root.name = 'Biscuit the neighborhood dachshund';
  const b = builder('fabric', { roughness: 0.92 });
  const tan = '#c48b56';
  const cream = '#e6ba7d';
  for (const x of [-0.115, 0.115]) {
    for (const z of [-0.22, 0.24]) {
      b.box(x, 0.11, z, 0.11, 0.2, 0.12, tan);
      b.box(x, 0.035, z + 0.035, 0.13, 0.07, 0.18, cream);
    }
  }
  b.box(0, 0.255, 0, 0.32, 0.26, 0.73, tan);
  b.box(0, 0.31, -0.07, 0.28, 0.2, 0.57, '#b97c4d');
  b.box(0, 0.203, 0.235, 0.24, 0.15, 0.22, cream);
  b.box(0, 0.365, 0.325, 0.3, 0.3, 0.29, tan);
  b.box(0, 0.385, 0.495, 0.225, 0.165, 0.23, cream);
  b.surface('skin', { roughness: 0.38 }).box(0, 0.425, 0.618, 0.125, 0.09, 0.065, '#423c35');
  b.surface('fabric', { roughness: 0.92 }).box(-0.175, 0.345, 0.32, 0.085, 0.3, 0.19, '#966442', 0.08, 0, -0.07);
  b.box(0.175, 0.345, 0.32, 0.085, 0.3, 0.19, '#966442', -0.08, 0, 0.07);
  for (const x of [-0.09, 0.09]) {
    b.surface('glass').box(x, 0.449, 0.475, 0.055, 0.064, 0.02, '#313c39');
    b.box(x - 0.008, 0.466, 0.488, 0.018, 0.02, 0.01, '#f9e9c1');
  }
  b.surface('fabric').box(0, 0.285, 0.305, 0.32, 0.065, 0.32, '#6cad9f');
  b.surface('metal', { roughness: 0.28 }).box(0, 0.245, 0.476, 0.063, 0.079, 0.02, '#edc96e');
  b.surface('fabric', { roughness: 0.92 }).box(0, 0.395, -0.43, 0.08, 0.08, 0.3, tan, 0.76);
  b.box(0, 0.49, -0.537, 0.09, 0.085, 0.08, cream);
  const mesh = b.finish();
  mesh.geometry.scale(1, 1, 0.78);
  mesh.geometry.computeBoundingSphere();
  root.add(mesh);
  return root;
}

/** Allocation-free instance drawing; inactive particles are zero-scaled. */
export class ParticleSystem {
  constructor(scene, maxParticles = 350) {
    this.maxParticles = Math.max(1, Math.floor(maxParticles));
    this.cursor = 0;
    this.particles = Array.from({ length: this.maxParticles }, () => ({
      active: false, age: 0, life: 1, size: 0.1, gravity: 5,
      position: new THREE.Vector3(), velocity: new THREE.Vector3(),
      rotation: new THREE.Euler(), spin: new THREE.Vector3(), colour: new THREE.Color(),
    }));
    this.geometry = new THREE.BoxGeometry(1, 1, 1);
    this.material = new THREE.MeshStandardMaterial({ roughness: 0.8, metalness: 0, transparent: false });
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, this.maxParticles);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.name = 'Voxel dust, sparks and confetti';
    this.dummy = new THREE.Object3D();
    this.dummy.scale.setScalar(0);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.maxParticles; i++) {
      this.mesh.setMatrixAt(i, this.dummy.matrix);
      this.mesh.setColorAt(i, new THREE.Color('#fff2bc'));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
    scene.add(this.mesh);
  }

  emit(position, colour, velocity, life, size, gravity) {
    const i = this.cursor++ % this.maxParticles;
    const particle = this.particles[i];
    particle.active = true;
    particle.age = 0;
    particle.life = life;
    particle.size = size;
    particle.gravity = gravity;
    particle.position.copy(position);
    particle.velocity.copy(velocity);
    particle.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
    particle.spin.set(Math.random() * 6 - 3, Math.random() * 6 - 3, Math.random() * 6 - 3);
    particle.colour.set(colour);
    this.mesh.setColorAt(i, particle.colour);
    this.mesh.instanceColor.needsUpdate = true;
  }

  burst(position, colour = '#ffe7a3', count = 20, speed = 3) {
    const velocity = new THREE.Vector3();
    for (let i = 0; i < Math.min(count, this.maxParticles); i++) {
      const a = Math.random() * Math.PI * 2;
      const radius = (0.35 + Math.random() * 0.65) * speed;
      velocity.set(Math.cos(a) * radius, (0.5 + Math.random()) * speed, Math.sin(a) * radius);
      this.emit(position, colour, velocity, 0.55 + Math.random() * 0.7, 0.06 + Math.random() * 0.15, 5.8);
    }
  }

  trail(position, colour = '#f1d3a7', amount = 1) {
    const velocity = new THREE.Vector3();
    for (let i = 0; i < Math.min(amount, 12); i++) {
      velocity.set((Math.random() - 0.5) * 0.6, 0.2 + Math.random() * 0.5, -0.6 - Math.random() * 0.8);
      this.emit(position, colour, velocity, 0.3 + Math.random() * 0.4, 0.035 + Math.random() * 0.08, 0.7);
    }
  }

  update(dt) {
    dt = Math.min(Math.max(dt, 0), 0.1);
    let changed = false;
    for (let i = 0; i < this.maxParticles; i++) {
      const particle = this.particles[i];
      if (!particle.active) continue;
      changed = true;
      particle.age += dt;
      if (particle.age >= particle.life) {
        particle.active = false;
        this.dummy.scale.setScalar(0);
      } else {
        particle.velocity.y -= particle.gravity * dt;
        particle.position.addScaledVector(particle.velocity, dt);
        particle.rotation.x += particle.spin.x * dt;
        particle.rotation.y += particle.spin.y * dt;
        particle.rotation.z += particle.spin.z * dt;
        this.dummy.position.copy(particle.position);
        this.dummy.rotation.copy(particle.rotation);
        this.dummy.scale.setScalar(particle.size * Math.min(1, (1 - particle.age / particle.life) * 3));
      }
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(i, this.dummy.matrix);
    }
    if (changed) this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
