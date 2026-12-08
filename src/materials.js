import * as THREE from 'three';

// Metre-scaled surface detail does not displace geometry or soften voxel edges.
export const SURFACE_PROFILES = Object.freeze({
  asphalt:    { roughness: .94, metalness: 0,   scale: 1.6,  variation: .38, bump: .012, roughnessVariation: .10 },
  concrete:   { roughness: .86, metalness: 0,   scale: .65,  variation: .26, bump: .007, roughnessVariation: .12 },
  plaster:    { roughness: .88, metalness: 0,   scale: 1.1,  variation: .19, bump: .004, roughnessVariation: .09 },
  terracotta: { roughness: .79, metalness: 0,   scale: 1.25, variation: .32, bump: .007, roughnessVariation: .16 },
  wood:       { roughness: .81, metalness: 0,   scale: 1.0,  variation: .32, bump: .006, roughnessVariation: .13 },
  foliage:    { roughness: .86, metalness: 0,   scale: .85,  variation: .21, bump: .005, roughnessVariation: .08 },
  metal:      { roughness: .27, metalness: .9,  scale: 1.8,  variation: .07, bump: .001, roughnessVariation: .10 },
  glass:      { roughness: .095,metalness: .08, scale: .5,   variation: .025,bump: .0003,roughnessVariation: .025 },
  rubber:     { roughness: .91, metalness: 0,   scale: 2.5,  variation: .15, bump: .004, roughnessVariation: .07 },
  fabric:     { roughness: .96, metalness: 0,   scale: 2.0,  variation: .12, bump: .003, roughnessVariation: .05 },
  skin:       { roughness: .75, metalness: 0,   scale: 2.5,  variation: .04, bump: .0007,roughnessVariation: .04 },
  paint:      { roughness: .30, metalness: .12, scale: 1.5,  variation: .055,bump: .0008,roughnessVariation: .06 },
  water:      { roughness: .13, metalness: 0,   scale: .25,  variation: .12, bump: .003, roughnessVariation: .05 },
  ground:     { roughness: .98, metalness: 0,   scale: .7,   variation: .38, bump: .012, roughnessVariation: .06 },
  grass:      { roughness: .97, metalness: 0,   scale: 1.2,  variation: .43, bump: .014, roughnessVariation: .08 },
  lamp:       { roughness: .24, metalness: 0,   scale: 1,    variation: .025,bump: .0002,roughnessVariation: .02 },
  window:     { roughness: .095,metalness: .08, scale: .5,   variation: .025,bump: .0003,roughnessVariation: .025 },
});
Object.values(SURFACE_PROFILES).forEach(Object.freeze);
export const SURFACE_TYPES = Object.freeze(Object.fromEntries(Object.keys(SURFACE_PROFILES).map((kind, id) => [kind, id])));
function surfaceValues(kind, options = {}) {
  const profile = SURFACE_PROFILES[kind];
  if (!profile) throw new RangeError(`Unknown surface: ${kind}`);
  const roughness = options.roughness ?? profile.roughness;
  const metalness = options.metalness ?? profile.metalness;
  const detailStrength = options.detailStrength ?? 1;
  if (![roughness, metalness, detailStrength].every(Number.isFinite) || roughness < 0 || roughness > 1 || metalness < 0 || metalness > 1 || detailStrength < 0) throw new RangeError('Surface response must contain finite, physically valid values');
  return [SURFACE_TYPES[kind], roughness, metalness, detailStrength];
}
export function applySurfaceAttributes(geometry, kind, options = {}) {
  const values = surfaceValues(kind, options), count = geometry.getAttribute('position').count;
  const surfaces = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) surfaces.set(values, i * 4);
  geometry.setAttribute('surface', new THREE.BufferAttribute(surfaces, 4));
  return geometry;
}

// One tileable linear-data texture, generated without DOM, files or downloads.
// Mipmaps remove subpixel grain rather than producing crawling screen noise.
let detailTexture;
function hash(x, y, seed) {
  let value = Math.imul(x ^ seed, 374761393) ^ Math.imul(y + seed, 668265263);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967295;
}
function tileNoise(x, y, period, seed) {
  const px = x * period, py = y * period, ix = Math.floor(px), iy = Math.floor(py);
  let fx = px - ix, fy = py - iy;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash(ix % period, iy % period, seed), b = hash((ix + 1) % period, iy % period, seed);
  const c = hash(ix % period, (iy + 1) % period, seed), d = hash((ix + 1) % period, (iy + 1) % period, seed);
  return (a + (b - a) * fx) * (1 - fy) + (c + (d - c) * fx) * fy;
}
function getDetailTexture() {
  if (detailTexture) return detailTexture;
  const size = 256, data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = (y * size + x) * 4;
    data[i] = Math.round(255 * (.48 * tileNoise(u, v, 32, 31) + .32 * tileNoise(u, v, 128, 79) + .2 * hash(x, y, 217)));
    data[i + 1] = Math.round(255 * (.65 * tileNoise(u, v, 8, 137) + .35 * tileNoise(u, v, 32, 211)));
    data[i + 2] = Math.round(255 * (.72 * tileNoise(u, v, 2, 337) + .28 * tileNoise(u, v, 8, 439)));
    data[i + 3] = Math.round(255 * hash(x, y, 503));
  }
  detailTexture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  detailTexture.name = 'Seeded surface grain';
  detailTexture.colorSpace = THREE.NoColorSpace;
  detailTexture.wrapS = detailTexture.wrapT = THREE.RepeatWrapping;
  detailTexture.magFilter = THREE.LinearFilter;
  detailTexture.minFilter = THREE.LinearMipmapLinearFilter;
  detailTexture.generateMipmaps = true;
  detailTexture.anisotropy = 4;
  detailTexture.needsUpdate = true;
  return detailTexture;
}
const surfaceTime = { value: 0 };
export function setSurfaceTime(time) { surfaceTime.value = Number.isFinite(time) ? time : 0; }
// Every batched material shares these small uniforms. Weather and seasons can
// change continuously without rebuilding the city or allocating more meshes.
const surfaceWeather = { value: new THREE.Vector3(0, 0, 0) };
const surfaceSeasons = { value: new THREE.Vector4(0, 1, 0, 0) };
const surfaceSkySecondary = { value: null };
const surfaceSkyBlend = { value: 0 };
export const SURFACE_SEASONS = Object.freeze(['spring', 'summer', 'autumn', 'winter']);
const finiteUnit = value => Number.isFinite(value) ? THREE.MathUtils.clamp(value, 0, 1) : 0;
export function setSurfaceEnvironment({ wetness = 0, snow = 0, night = 0, season = 'summer', seasonWeights } = {}) {
  surfaceWeather.value.set(finiteUnit(wetness), finiteUnit(snow), finiteUnit(night));
  const weights = Array.isArray(seasonWeights) && seasonWeights.length === 4
    ? seasonWeights.map(finiteUnit) : SURFACE_SEASONS.map(name => Number(name === season));
  const sum = weights.reduce((total, value) => total + value, 0);
  surfaceSeasons.value.fromArray(sum > 0 ? weights.map(value => value / sum) : [0, 1, 0, 0]);
}
// Both PMREMs share the same atlas dimensions and sampling rotation. Blend the
// filtered HDR radiance, before BRDF evaluation and the single tone-map pass.
export function setSurfaceSky(texture, blend = 0) {
  surfaceSkySecondary.value = texture?.isTexture ? texture : null;
  surfaceSkyBlend.value = surfaceSkySecondary.value ? finiteUnit(blend) : 0;
}
// Final renderer teardown only. Retain the CPU object shared by cached actor
// materials so a later renderer can upload the same deterministic data again.
export function disposeSurfaceResources() { detailTexture?.dispose(); }

const vertexDeclarations = /* glsl */`
  varying vec3 vSurfacePosition;
  varying vec3 vSurfaceNormal;
  varying vec4 vSurface;
  varying float vSurfaceElevation;
  uniform vec4 surfaceResponse;
  uniform float surfaceWorldSpace;
  #ifdef USE_SURFACE_ATTRIBUTE
    attribute vec4 surface;
  #endif
`;
const fragmentDeclarations = /* glsl */`
  varying vec3 vSurfacePosition;
  varying vec3 vSurfaceNormal;
  varying vec4 vSurface;
  varying float vSurfaceElevation;
  uniform sampler2D surfaceNoise;
  uniform vec4 surfaceProfiles[${Object.keys(SURFACE_PROFILES).length}];
  uniform float surfaceTime;
  uniform float surfaceWorldSpace;
  uniform vec3 surfaceWeather;
  uniform float surfaceNightFill;
  uniform float surfaceEmissionDetail;
  #ifdef USE_VEHICLE_LAMP
    uniform float carLightLevel;
    uniform float carActive;
  #endif
  uniform vec4 surfaceSeasons;
  uniform sampler2D surfaceSkySecondary;
  uniform float surfaceSkyBlend;
  vec4 sampleSurface(vec3 p, vec3 weights) {
    return texture2D(surfaceNoise, p.yz) * weights.x
         + texture2D(surfaceNoise, p.xz) * weights.y
         + texture2D(surfaceNoise, p.xy) * weights.z;
  }
  // Both the position derivatives and normal are in view space. No tangents
  // or extra samples are needed to perturb lighting on rotated voxel faces.
  vec3 surfaceBump(vec3 viewNormal, float height) {
    vec3 dx = dFdx(-vViewPosition), dy = dFdy(-vViewPosition);
    vec3 rx = cross(dy, viewNormal), ry = cross(viewNormal, dx);
    float determinant = dot(dx, rx);
    vec3 gradient = sign(determinant) * (dFdx(height) * rx + dFdy(height) * ry);
    return normalize(max(abs(determinant), 1e-8) * viewNormal - gradient);
  }
  // Physical-sized threads and scratches fade when a pixel covers the whole
  // feature. This keeps fine detail from shimmering in the overhead view.
  float surfaceStripe(float phase, float halfWidth) {
    float footprint = max(fwidth(phase), .0001);
    float distanceToLine = abs(fract(phase) - .5);
    return (1.0 - smoothstep(halfWidth - footprint, halfWidth + footprint, distanceToLine))
      * (1.0 - smoothstep(.2, .5, footprint));
  }
`;
const surfaceSkySampling = /* glsl */`
  #if defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
    vec4 sampleSurfaceSky(const in vec3 direction, const in float roughness) {
      vec4 primarySky = textureCubeUV(envMap, direction, roughness);
      if (surfaceSkyBlend <= 0.0) return primarySky;
      return mix(primarySky, textureCubeUV(surfaceSkySecondary, direction, roughness), surfaceSkyBlend);
    }
  #endif
` + THREE.ShaderChunk.envmap_physical_pars_fragment.replaceAll('textureCubeUV( envMap,', 'sampleSurfaceSky(');
const surfaceColour = /* glsl */`
  int surfaceId = int(clamp(floor(vSurface.x + .5), 0.0, ${Object.keys(SURFACE_PROFILES).length - 1}.0));
  vec4 profile = surfaceProfiles[surfaceId];
  vec3 surfaceNormal = normalize(vSurfaceNormal);
  vec3 blendWeights = pow(abs(surfaceNormal), vec3(8.0));
  blendWeights /= max(dot(blendWeights, vec3(1.0)), .0001);
  vec3 detailPosition = vSurfacePosition;
  if (surfaceId == 4) detailPosition *= vec3(2.8, .22, .34);
  vec4 grain = sampleSurface(detailPosition * profile.x, blendWeights);
  vec3 weatherPosition = vSurfacePosition * .0625;
  // Rain stains stretch vertically on masonry. Frequencies remain compatible
  // with the 400m wrapping period, with the same six texture samples.
  bool masonryWall = (surfaceId == 1 || surfaceId == 2) && abs(surfaceNormal.y) < .5;
  if (masonryWall) weatherPosition = vSurfacePosition * vec3(.25, .05, .25);
  vec4 weather = sampleSurface(weatherPosition + vec3(.37, .19, .61), blendWeights);
  float detail = vSurface.w;
  float relief = (grain.r - .5) * .72 + (grain.g - .5) * .28;
  // Metre-scale wear carries the material at the wide camera; quiet grain
  // stays in close-ups and is correctly filtered at gameplay distance.
  float variation = (relief * .2 + (grain.g - .5) * .45 + (weather.b - .5) * 1.6) * profile.y * detail;
  diffuseColor.rgb *= 1.0 + variation;
  float surfaceHeight = relief * profile.z * detail;
  float surfaceRoughnessShift = 0.0;
  float surfacePuddle = 0.0;
  float surfaceSnow = 0.0;
  float surfaceDamp = 0.0;
  if (surfaceId == 0) {
    float aggregate = smoothstep(.58, .77, grain.r);
    diffuseColor.rgb *= .91 + aggregate * .23 + weather.g * .10;
    surfaceHeight += aggregate * .004 * detail;
    // Mica in individual aggregate stones catches light as the camera moves.
    // The mipmapped alpha channel averages away before a grain is subpixel.
    float mica = smoothstep(.63, .85, grain.a) * aggregate * detail;
    surfaceRoughnessShift -= mica * .11;
    // Fine tar-filled fissures sit among the stones instead of displacing
    // the road. The same filtered texture fixes them to the asphalt.
    float hairline = (1.0 - smoothstep(.012, .028, abs(grain.g - .48)))
      * smoothstep(.48, .67, weather.g);
    diffuseColor.rgb *= 1.0 - hairline * .12 * detail;
    surfaceHeight -= hairline * .002 * detail;
    if (surfaceWorldSpace > .5) {
      float acrossStreet = abs(vSurfacePosition.x);
      float mainRoad = 1.0 - smoothstep(6.25, 6.65, acrossStreet);
      float laneOffset = (acrossStreet - 3.15) * .85;
      float trafficWear = exp(-laneOffset * laneOffset) * mainRoad;
      float gutterDirt = smoothstep(5.2, 6.45, acrossStreet) * mainRoad;
      // Paired tyre paths, broad uneven oxidation and silt along the curb.
      // Reuse the filtered grain/weather samples: no extra texture reads.
      float wheelA = (acrossStreet - 2.36) * 3.25;
      float wheelB = (acrossStreet - 3.91) * 3.25;
      float wheelPolish = (exp(-wheelA * wheelA) + exp(-wheelB * wheelB)) * mainRoad;
      wheelPolish *= .35 + .65 * weather.g;
      float oxidation = (weather.b - .5) * .27 + (grain.g - .5) * .10;
      float oilWear = smoothstep(.56, .77, weather.g) * smoothstep(.47, .73, weather.b);
      diffuseColor.rgb *= 1.0 + (oxidation * mainRoad + trafficWear * .035
        - wheelPolish * .12 - gutterDirt * (.11 + weather.g * .10)
        - oilWear * mainRoad * .10) * detail;
      surfaceRoughnessShift -= (trafficWear * .045 + wheelPolish * .07) * detail;
    }
  }
  if (surfaceId == 1) {
    diffuseColor.rgb *= mix(vec3(.94, .96, .98), vec3(1.05, 1.04, 1.02), weather.g);
    float pores = 1.0 - smoothstep(.14, .32, grain.r);
    diffuseColor.rgb *= 1.0 - pores * .13 * detail;
    surfaceHeight -= pores * .004 * detail;
    surfaceRoughnessShift += (pores - .12) * .055 * detail;
    if (surfaceWorldSpace > .5 && surfaceNormal.y > .8) {
      float across = abs(vSurfacePosition.x);
      float walkway = smoothstep(6.45, 6.72, across) * (1.0 - smoothstep(9.0, 9.3, across));
      walkway *= 1.0 - smoothstep(.035, .10, abs(vSurfaceElevation - .275));
      float dirt = smoothstep(.48, .74, weather.g);
      float outerEdge = smoothstep(8.0, 9.15, across);
      diffuseColor.rgb *= 1.0 - walkway * (.10 * dirt + .10 * outerEdge * weather.b) * detail;
      surfaceRoughnessShift += walkway * dirt * .045 * detail;
    }
  }
  if (surfaceId == ${SURFACE_TYPES.paint} && surfaceWorldSpace > .5 && surfaceNormal.y > .8) {
    // Weathered road paint only, not vehicle paint or building trim.
    float roadPaint = (1.0 - smoothstep(6.1, 6.5, abs(vSurfacePosition.x)))
      * (1.0 - smoothstep(.025, .07, abs(vSurfaceElevation - .07)));
    float scuffs = smoothstep(.52, .73, grain.g + (weather.b - .5) * .32);
    // Blend locally towards the existing road's linear asphalt colour.
    // Irregular worn-through paint follows the material instead of laying
    // mismatched strips over the road; no extra textures or draw calls.
    float paintLoss = clamp(roadPaint * scuffs * .78 * detail, 0.0, .88);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.119, .136, .144), paintLoss);
    surfaceRoughnessShift += paintLoss * .18;
  }
  if (masonryWall) {
    float rainStains = smoothstep(.46, .75, weather.g) * .075;
    diffuseColor.rgb *= 1.0 - rainStains;
  }
  if (surfaceId == 2 && surfaceWorldSpace > .5) {
    float footWeathering = 1.0 - smoothstep(.2, 1.25, vSurfaceElevation);
    diffuseColor.rgb *= 1.0 - footWeathering * (.045 + weather.g * .065);
    float limeSpeckle = smoothstep(.61, .79, grain.r) * detail;
    diffuseColor.rgb *= 1.0 + limeSpeckle * .045;
    surfaceHeight += limeSpeckle * .0018;
  }
  if (surfaceId == 3) {
    float firing = clamp(grain.g + (weather.b - .5) * .35, 0.0, 1.0);
    diffuseColor.rgb *= mix(vec3(.88, .94, 1.0), vec3(1.10, 1.025, .90), firing);
    surfaceRoughnessShift += (firing - .5) * .13;
  }
  if (surfaceId == 4) {
    float growth = (grain.g - .5) * .55 + (grain.r - .5) * .12;
    float fibre = surfaceStripe((vSurfacePosition.x + vSurfacePosition.z) * 24.0 + grain.g * 2.0, .12);
    diffuseColor.rgb *= 1.0 + growth * detail;
    diffuseColor.rgb *= 1.0 - fibre * .065 * detail;
    surfaceHeight += (growth * .009 - fibre * .0015) * detail;
  }
  if (surfaceId == 6) {
    float brushed = surfaceStripe((vSurfacePosition.x + vSurfacePosition.y) * 65.0 + grain.b, .08);
    surfaceRoughnessShift += brushed * .045 * detail;
    surfaceHeight += brushed * .0003 * detail;
    surfaceRoughnessShift += (weather.g - .5) * .045 * detail;
  }
  if (surfaceId == 8) {
    float rubberGrain = 1.0 - smoothstep(.2, .44, grain.r);
    diffuseColor.rgb *= 1.0 - rubberGrain * .09 * detail;
    surfaceHeight -= rubberGrain * .002 * detail;
  }
  if (surfaceId == 9) {
    float warp = surfaceStripe((vSurfacePosition.x + vSurfacePosition.z) * 70.0, .18);
    float weft = surfaceStripe(vSurfacePosition.y * 70.0, .18);
    float weave = warp * .55 + weft * .45;
    diffuseColor.rgb *= 1.0 - weave * .07 * detail;
    surfaceHeight += weave * .0007 * detail;
  }
  // Opaque architectural glazing preserves sorting and shadow behavior; its
  // smooth dielectric response reflects the scene's sky environment.
  if (surfaceId == 7 || surfaceId == 16) {
    diffuseColor.rgb *= .88 + weather.b * .08;
    // Broad polishing variation keeps glazing clear while breaking up a
    // perfectly uniform reflection; it never adds a fake emissive glint.
    surfaceRoughnessShift += (weather.g - .5) * .035;
    surfaceHeight *= .45;
  }
  if (surfaceId == 11) {
    float paintFlake = smoothstep(.62, .84, grain.a) * detail;
    surfaceRoughnessShift -= paintFlake * .045;
    diffuseColor.rgb *= 1.0 + paintFlake * .018;
  }
  if (surfaceId == 12) {
    vec2 sea = vSurfacePosition.xz;
    float ripple = sin((sea.x * 108.0 + sea.y * 37.0) * .0157079633 + surfaceTime * .75) * .032
                 + sin((sea.x * 47.0 - sea.y * 86.0) * .0157079633 + surfaceTime * .48) * .016
                 + sin((sea.x * 31.0 - sea.y * 164.0) * .0157079633 - surfaceTime * .61) * .008;
    surfaceHeight += ripple;
    diffuseColor.rgb *= .87 + weather.g * .18;
    surfaceRoughnessShift += (weather.g - .5) * .10;
  }
  if (surfaceId == 14) {
    float dryGrass = smoothstep(.42, .72, weather.g) * .65;
    diffuseColor.rgb *= mix(vec3(.90, 1.025, .86), vec3(1.09, 1.025, .79), dryGrass);
    if(surfaceWorldSpace > .5 && surfaceNormal.y > .8){
      float across=abs(vSurfacePosition.x);
      float residential= smoothstep(9.35,9.65,across)*(1.0-smoothstep(31.5,32.0,across));
      residential *= 1.0-smoothstep(.035,.10,abs(vSurfaceElevation-.07));
      float dryPatches=smoothstep(.48,.75,weather.g);
      float mowing=(grain.g-.5)*.055;
      diffuseColor.rgb *= mix(vec3(1.0),vec3(1.08,.98,.86),residential*dryPatches*.75*detail);
      diffuseColor.rgb *= 1.0+residential*mowing*detail;
    }
    diffuseColor.rgb *= 1.0 + (grain.g - .5) * .16;
    surfaceHeight += (grain.r - .5) * .012 * detail;
  }
  if (surfaceId == 5) {
    float luminance = max(dot(diffuseColor.rgb, vec3(.2126, .7152, .0722)), .012);
    // Existing pink crowns blossom in spring, then become green foliage.
    float blossom = smoothstep(1.08, 1.45, diffuseColor.r / max(diffuseColor.g, .01));
    vec3 summerLeaves = mix(diffuseColor.rgb, luminance * vec3(.64, 1.18, .54), blossom);
    vec3 springLeaves = mix(summerLeaves * vec3(.94, 1.09, .87), diffuseColor.rgb, blossom);
    vec3 autumnLeaves = luminance * mix(vec3(1.78, .60, .12), vec3(1.77, 1.12, .28), weather.b);
    vec3 winterLeaves = mix(summerLeaves, luminance * vec3(.83, .96, .89), .67);
    diffuseColor.rgb = springLeaves * surfaceSeasons.x + summerLeaves * surfaceSeasons.y
      + autumnLeaves * surfaceSeasons.z + winterLeaves * surfaceSeasons.w;
  }
  if (surfaceId == 14) {
    diffuseColor.rgb *= vec3(.94, 1.10, .83) * surfaceSeasons.x + vec3(1.0) * surfaceSeasons.y
      + vec3(1.27, 1.03, .69) * surfaceSeasons.z + vec3(.91, .99, 1.01) * surfaceSeasons.w;
  }
  float upward = smoothstep(.45, .92, surfaceNormal.y);
  // Wetness affects porous outdoor surfaces and painted vehicles. Skin,
  // clothing, coins and opaque glass keep their own material response.
  if (surfaceId == 0 || surfaceId == 1 || surfaceId == 2 || surfaceId == 3 ||
      surfaceId == 4 || surfaceId == 11 || surfaceId == 13 || surfaceId == 14) {
    surfaceDamp = surfaceWeather.x * (.26 + upward * .74);
    if (surfaceWorldSpace < .5 && surfaceId != 4 && surfaceId != 11) surfaceDamp = 0.0;
    diffuseColor.rgb *= 1.0 - surfaceDamp * (surfaceId == 0 ? .31 : .16);
    surfaceRoughnessShift -= surfaceDamp * .22;
  }
  if (surfaceId == 0 && surfaceWorldSpace > .5) {
    float roadside = smoothstep(3.8, 6.15, abs(vSurfacePosition.x));
    float basin = weather.g + grain.b * .18 + roadside * .10;
    surfacePuddle = smoothstep(.54, .73, basin) * surfaceWeather.x * upward;
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * .73, surfacePuddle);
    surfaceHeight *= 1.0 - surfacePuddle * .92;
    // Tiny rings only perturb the reflective finish; geometry stays solid.
    float rainPhase = grain.b * 55.0 - surfaceTime * 7.0;
    float resolvedRipple = 1.0 - smoothstep(1.5, 4.0, fwidth(rainPhase));
    surfaceHeight += sin(rainPhase) * .0011 * surfacePuddle * resolvedRipple;
  }
  if (surfaceWorldSpace > .5 && surfaceId != 7 && surfaceId != 12 && surfaceId != 15 && surfaceId != 16) {
    float shelter = smoothstep(.22, .58, weather.b + surfaceWeather.y * .48);
    surfaceSnow = surfaceWeather.y * upward * shelter;
    // Leave tracks through the road visible. Snow gathers at the curb and
    // on roofs and tree crowns rather than obscuring the entire racing line.
    if (abs(vSurfacePosition.x) < 6.5 && vSurfaceElevation < .18) {
      float trackOffset = (abs(vSurfacePosition.x) - 3.2) * 1.5;
      float wheelTrack = exp(-trackOffset * trackOffset);
      surfaceSnow *= .54 - wheelTrack * .32;
    }
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.83, .89, .95) * (.94 + grain.g * .10), surfaceSnow);
    surfaceHeight = mix(surfaceHeight, (grain.r - .5) * .008, surfaceSnow);
  }
`;

const surfaceEmission = /* glsl */`
  // Tokens retain their amber rim, golden face and pale embossed sun when
  // self-lit. Only the material's base emission is tinted; architectural
  // lamps/windows and rider fill below keep their independent colors.
  float emissionShape = .68 + .32 * max(0., dot(surfaceNormal, normalize(vec3(-.35, .88, .32))));
  totalEmissiveRadiance *= mix(vec3(1.), diffuseColor.rgb * emissionShape,
    surfaceEmissionDetail * surfaceWeather.z);
  // A small, diffuse-colored moon fill is reserved for the playable rider.
  // Face-normal modulation preserves the voxel form and dark grip tape;
  // it adds neither a light nor an extra draw call, and vanishes in daylight.
  float nightFillShape = .42 + .58 * max(0., dot(surfaceNormal, normalize(vec3(-.35, .88, .32))));
  totalEmissiveRadiance += diffuseColor.rgb * vec3(.83, .9, 1.)
    * surfaceNightFill * surfaceWeather.z * nightFillShape;
  if (surfaceId == 15) {
    #ifdef USE_VEHICLE_LAMP
      totalEmissiveRadiance += diffuseColor.rgb * carLightLevel * carActive * 3.1;
    #else
      totalEmissiveRadiance += vec3(1.0, .65, .28) * surfaceWeather.z * 3.6;
    #endif
  }
  if (surfaceId == 16 && surfaceWorldSpace > .5 && vSurfaceElevation > .9) {
    // Irregular lit windows avoid a uniformly glowing building. The field
    // is world-fixed and has no per-frame random flicker.
    float occupiedWindow = smoothstep(.35, .54, weather.g);
    vec3 windowWarmth = mix(vec3(1.0, .49, .18), vec3(1.0, .70, .36), weather.b);
    totalEmissiveRadiance += windowWarmth * occupiedWindow * surfaceWeather.z * 1.05;
  }
`;

/** Mixed surfaces read the vertex attribute. Standalone kinds need no edit.
 * World coordinates keep adjacent recycled terrain continuous; object
 * coordinates keep textures attached to cars, riders and spinning boards. */
export function createSurfaceMaterial(kind, options = {}) {
  const { worldSpace = false, detailStrength = 1, nightFill = 0, emissionDetail = 0, onBeforeCompile: previousCompile, ...materialOptions } = options;
  const mixed = kind === 'mixed';
  const values = mixed ? [0, 1, 1, detailStrength] : surfaceValues(kind, { ...materialOptions, detailStrength });
  const material = new THREE.MeshStandardMaterial({ roughness: mixed ? 1 : values[1], metalness: mixed ? 1 : values[2], ...materialOptions });
  material.name = `Voxel ${kind}`;
  material.userData.surfaceKind = kind;
  material.userData.surfaceSpace = worldSpace ? 'world' : 'object';
  if (mixed) material.defines = { ...material.defines, USE_SURFACE_ATTRIBUTE: '' };
  const response = new THREE.Vector4(values[0], mixed ? values[1] : 1, mixed ? values[2] : 1, detailStrength);
  const profiles = Object.values(SURFACE_PROFILES).map(p => new THREE.Vector4(p.scale, p.variation, p.bump, p.roughnessVariation));
  const uniforms = {
    surfaceNoise: { value: getDetailTexture() }, surfaceProfiles: { value: profiles },
    surfaceResponse: { value: response }, surfaceWorldSpace: { value: worldSpace ? 1 : 0 }, surfaceTime,
    surfaceNightFill: { value: finiteUnit(nightFill) },
    surfaceEmissionDetail: { value: finiteUnit(emissionDetail) },
    surfaceWeather, surfaceSeasons, surfaceSkySecondary, surfaceSkyBlend,
  };
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\n' + vertexDeclarations)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vec3 surfaceWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
        // Every texture frequency, including wood anisotropy and macro wear,
        // repeats after 400m. Wrapping only the translation preserves local
        // detail at long-run distances and continuity between chunk edges.
        vec3 boundedSurfacePosition = mat3(modelMatrix) * position + mod(modelMatrix[3].xyz, vec3(400.0));
        vSurfacePosition = mix(position, boundedSurfacePosition, surfaceWorldSpace);
        vSurfaceElevation = surfaceWorldPosition.y + surfaceWorldPosition.z * .075;
        vSurfaceNormal = normalize(mix(normal, mat3(modelMatrix) * normal, surfaceWorldSpace));
        #ifdef USE_SURFACE_ATTRIBUTE
          vSurface = surface;
        #else
          vSurface = surfaceResponse;
        #endif
      `);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + fragmentDeclarations)
      .replace('#include <envmap_physical_pars_fragment>', surfaceSkySampling)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + surfaceColour)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor * vSurface.y + (grain.g - .5) * profile.w * detail + surfaceRoughnessShift, .045, 1.0);
        roughnessFactor = mix(roughnessFactor, .085 + grain.g * .035, surfacePuddle);
        roughnessFactor = mix(roughnessFactor, .91, surfaceSnow);
      `)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
        metalnessFactor = clamp(metalnessFactor * vSurface.z, 0.0, 1.0);
      `)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = surfaceBump(normal, surfaceHeight);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + surfaceEmission);
    previousCompile?.(shader);
  };
  material.customProgramCacheKey = () => `voxel-surface-v9-${mixed ? 'mixed' : 'single'}`;
  return material;
}
