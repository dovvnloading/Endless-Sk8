import * as THREE from 'three';

// One direction drives sunlight, sky reflections and the stable shadow rig.
export const SUN_DIRECTION = new THREE.Vector3(-0.57, 0.7, 0.43).normalize();

export const QUALITY_PRESETS = Object.freeze({
  high: Object.freeze({ pixelRatio: 1.75, maxPixels: 8294400, samples: 4, shadows: 4096, shadowBias: -.000035, normalBias: .035, aoScale: 1, bloom: true }),
  balanced: Object.freeze({ pixelRatio: 1.3, maxPixels: 4147200, samples: 2, shadows: 2048, shadowBias: -.00007, normalBias: .065, aoScale: .5, bloom: true }),
  performance: Object.freeze({ pixelRatio: 1, maxPixels: 2073600, samples: 0, shadows: 1024, shadowBias: -.00014, normalBias: .12, aoScale: 0, bloom: false }),
});

export function qualityPreset(quality) {
  return Object.hasOwn(QUALITY_PRESETS, quality) ? QUALITY_PRESETS[quality] : QUALITY_PRESETS.balanced;
}

/** Select two cached skies with a continuous handoff at the sunset boundary. */
export function skyBlendForEnvironment(environment, result = {}) {
  const height = Number.isFinite(environment.sunHeight) ? environment.sunHeight
    : Math.sin(((environment.hour ?? 15.5) - 6) / 24 * Math.PI * 2);
  if (height >= .12) {
    result.from = 'day'; result.to = 'sunset';
    result.blend = 1 - THREE.MathUtils.smoothstep(height, .12, .45);
  } else {
    result.from = 'sunset'; result.to = 'night';
    result.blend = THREE.MathUtils.clamp(environment.night ?? (1 - THREE.MathUtils.smoothstep(height, -.18, .12)), 0, 1);
  }
  // At the endpoints use one sample. The next interval begins at the exact
  // same texture, so changing the primary sampler does not change radiance.
  if (result.blend === 0) result.to = result.from;
  if (result.blend === 1) { result.from = result.to; result.blend = 0; }
  return result;
}

/** Match the cached HDR disc to the actual sun/moon using r180's PMREM convention. */
export function orientSkyToLight(rotation, lightDirection, quaternion = new THREE.Quaternion()) {
  // The shader transforms a world lookup direction into texture space, so
  // its rotation maps the live light direction back onto the stored HDR disc.
  quaternion.setFromUnitVectors(lightDirection, SUN_DIRECTION);
  rotation.setFromQuaternion(quaternion, 'XYZ');
  // WebGLMaterials negates every Euler component for render-target PMREMs.
  // Negate here so its actual shader matrix is the sampling rotation above.
  rotation.set(-rotation.x, -rotation.y, -rotation.z, 'XYZ');
  return rotation;
}

/** An asset-free coastal HDR sky, prefiltered once for roughness-aware IBL. */
export function createSkyTexture(width = 512, height = 256, phase = 'day') {
  const data = new Float32Array(width * height * 4);
  const zenith = new THREE.Color('#819fb9').multiplyScalar(1.35);
  const horizon = new THREE.Color('#e8e4db').multiplyScalar(1.3);
  const ground = new THREE.Color('#777368').multiplyScalar(.34);
  const cloudLight = new THREE.Color('#fff7e9').multiplyScalar(1.85);
  const distantLand = new THREE.Color('#647468').multiplyScalar(.58);
  const sunlight = new THREE.Color('#fff0d4');
  const nightColor = new THREE.Color('#415579'), sunsetTint = new THREE.Color('#ffc39b');
  const direction = new THREE.Vector3(), color = new THREE.Color();
  for (let y = 0; y < height; y++) {
    const latitude = ((y + .5) / height - .5) * Math.PI;
    const up = Math.sin(latitude), radius = Math.cos(latitude);
    for (let x = 0; x < width; x++) {
      const longitude = ((x + .5) / width - .5) * Math.PI * 2;
      direction.set(radius * Math.cos(longitude), up, radius * Math.sin(longitude));
      if (up >= 0) {
        color.copy(horizon).lerp(zenith, Math.pow(up, .55));
        // Seamless directional cloud banks give glazing and polished metal
        // structured reflections instead of a uniform blue studio backdrop.
        const field = Math.sin(direction.x * 7.2 + direction.z * 4.1 + 1.2) * .46
          + Math.sin(direction.x * 13.1 - direction.z * 8.7 + up * 4.0) * .28
          + Math.sin(direction.x * 25.4 + direction.z * 17.6 - up * 9.0) * .13;
        const cloud = THREE.MathUtils.smoothstep(field, .12, .64)
          * THREE.MathUtils.smoothstep(up, .035, .22) * .8;
        color.lerp(cloudLight, cloud);
        const ridge = .035 + Math.sin(longitude * 7.0) * .018 + Math.sin(longitude * 19.0) * .008;
        const land = (1 - THREE.MathUtils.smoothstep(up, ridge, ridge + .025))
          * (1 - THREE.MathUtils.smoothstep(direction.x, -.2, .35));
        color.lerp(distantLand, land * .8);
      } else {
        color.copy(horizon).multiplyScalar(.4).lerp(ground, Math.min(1, -up * 5));
      }
      const sunDot = Math.max(0, direction.dot(SUN_DIRECTION));
      // Broad aerosol glow and a small HDR disc make glass and metal glint.
      const glow = Math.pow(sunDot, 64) * .5 + Math.pow(sunDot, 4096) * 18;
      color.r += sunlight.r * glow;
      color.g += sunlight.g * glow;
      color.b += sunlight.b * glow;
      if (phase === 'night') {
        color.copy(nightColor).multiplyScalar(.25 + Math.max(up, 0) * .18);
        const moon = Math.pow(Math.max(0, direction.dot(SUN_DIRECTION)), 1800) * 2.5;
        color.r += moon * .65; color.g += moon * .78; color.b += moon;
      } else if (phase === 'sunset') {
        color.multiply(sunsetTint);
        color.r += Math.pow(1 - Math.abs(up), 4) * .12;
        color.multiplyScalar(.7);
      }
      const i = (y * width + x) * 4;
      data[i] = color.r; data[i + 1] = color.g; data[i + 2] = color.b; data[i + 3] = 1;
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.name = `Coastal ${phase} HDR`;
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createDaylightEnvironment(renderer, phase = 'day') {
  const source = createSkyTexture(512, 256, phase);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromEquirectangular(source);
  source.dispose();
  pmrem.dispose();
  return environment;
}

/** Soft wheel contact, independent of the sun shadow map's resolution. */
export function createContactTexture(size = 64) {
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (x + .5) / size * 2 - 1, dy = (y + .5) / size * 2 - 1;
    const radius = dx * dx + dy * dy;
    const alpha = Math.exp(-radius * 5) * (1 - THREE.MathUtils.smoothstep(radius, .65, 1));
    const i = (y * size + x) * 4;
    data[i] = data[i + 1] = data[i + 2] = 255;
    data[i + 3] = Math.round(alpha * 255);
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.name = 'Soft wheel contact';
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
