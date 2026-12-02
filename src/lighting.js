import * as THREE from 'three';

// One direction drives sunlight, sky reflections and the stable shadow rig.
export const SUN_DIRECTION = new THREE.Vector3(-0.57, 0.7, 0.43).normalize();

export const QUALITY_PRESETS = Object.freeze({
  high: Object.freeze({ pixelRatio: 1.75, shadows: 4096, aoScale: 1, bloom: true }),
  balanced: Object.freeze({ pixelRatio: 1.3, shadows: 2048, aoScale: .5, bloom: true }),
  performance: Object.freeze({ pixelRatio: 1, shadows: 1024, aoScale: 0, bloom: false }),
});

export function qualityPreset(quality) {
  return QUALITY_PRESETS[quality] || QUALITY_PRESETS.balanced;
}

/** An asset-free coastal HDR sky, prefiltered once for roughness-aware IBL. */
export function createSkyTexture(width = 512, height = 256) {
  const data = new Float32Array(width * height * 4);
  const zenith = new THREE.Color('#729fca').multiplyScalar(1.35);
  const horizon = new THREE.Color('#e8e6db').multiplyScalar(1.3);
  const ground = new THREE.Color('#6d7461').multiplyScalar(.38);
  const sunlight = new THREE.Color('#fff0d4');
  const direction = new THREE.Vector3(), color = new THREE.Color();
  for (let y = 0; y < height; y++) {
    const latitude = ((y + .5) / height - .5) * Math.PI;
    const up = Math.sin(latitude), radius = Math.cos(latitude);
    for (let x = 0; x < width; x++) {
      const longitude = ((x + .5) / width - .5) * Math.PI * 2;
      direction.set(radius * Math.cos(longitude), up, radius * Math.sin(longitude));
      if (up >= 0) color.copy(horizon).lerp(zenith, Math.pow(up, .55));
      else color.copy(horizon).multiplyScalar(.45).lerp(ground, Math.min(1, -up * 5));
      const sunDot = Math.max(0, direction.dot(SUN_DIRECTION));
      // Broad aerosol glow and a small HDR disc make glass and metal glint.
      const glow = Math.pow(sunDot, 64) * .5 + Math.pow(sunDot, 4096) * 18;
      color.r += sunlight.r * glow;
      color.g += sunlight.g * glow;
      color.b += sunlight.b * glow;
      const i = (y * width + x) * 4;
      data[i] = color.r; data[i + 1] = color.g; data[i + 2] = color.b; data[i + 3] = 1;
    }
  }
  const texture = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
  texture.name = 'Coastal daylight HDR';
  texture.mapping = THREE.EquirectangularReflectionMapping;
  texture.colorSpace = THREE.LinearSRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}

export function createDaylightEnvironment(renderer) {
  const source = createSkyTexture();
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
