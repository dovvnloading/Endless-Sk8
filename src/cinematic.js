import * as THREE from 'three';

// Reuse the bloom pyramid instead of rendering the city again. Optical light
// transport happens in linear HDR, before the single OutputPass.
const fullscreenVertex = /* glsl */`
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const OPTICS_PRESETS = Object.freeze({
  high: Object.freeze({ glare: .2, ghosts: .065, halation: .07, grain: .0065, motes: 120 }),
  balanced: Object.freeze({ glare: .14, ghosts: .035, halation: .045, grain: .005, motes: 64 }),
  performance: Object.freeze({ glare: 0, ghosts: 0, halation: 0, grain: .0035, motes: 0 }),
});

export function opticsPreset(quality) {
  return Object.hasOwn(OPTICS_PRESETS, quality) ? OPTICS_PRESETS[quality] : OPTICS_PRESETS.balanced;
}

/** Source-driven glare: an occluded lamp cannot generate a screen-space flare. */
export function createOpticsShader(bloom) {
  return {
    name: 'Coastal lens optics',
    uniforms: {
      tDiffuse: { value: null },
      highlights: { value: bloom.renderTargetsVertical[0].texture },
      radiance: { value: bloom.renderTargetsVertical[2].texture },
      resolution: { value: new THREE.Vector2(1, 1) },
      glare: { value: .14 }, ghosts: { value: .035 }, halation: { value: .045 },
      warmth: { value: 0 },
    },
    vertexShader: fullscreenVertex,
    fragmentShader: /* glsl */`
      uniform sampler2D tDiffuse;
      uniform sampler2D highlights;
      uniform sampler2D radiance;
      uniform vec2 resolution;
      uniform float glare;
      uniform float ghosts;
      uniform float halation;
      uniform float warmth;
      varying vec2 vUv;

      vec3 highlight(vec2 uv) {
        // Black outside the image prevents stretched edge-pixel flares.
        vec2 inside = step(vec2(0.), uv) * step(uv, vec2(1.));
        vec2 border = smoothstep(vec2(0.), vec2(.025), uv)
          * (1. - smoothstep(vec2(.975), vec2(1.), uv));
        return min(texture2D(highlights, clamp(uv, 0., 1.)).rgb, vec3(6.))
          * inside.x * inside.y * border.x * border.y;
      }

      void main() {
        vec3 color = texture2D(tDiffuse, vUv).rgb;
        vec2 pixel = 1. / resolution;
        vec3 streak = vec3(0.);
        // Narrow anamorphic scatter and short diagonal aperture spikes.
        for (int i = 1; i <= 4; i++) {
          float stepSize = float(i * i) * 2.5;
          float weight = exp(-float(i) * .58);
          vec2 horizontal = pixel * vec2(stepSize, 0.);
          vec2 diagonal = pixel * vec2(stepSize * .36, stepSize * .36);
          streak += (highlight(vUv + horizontal) + highlight(vUv - horizontal)) * weight;
          streak += (highlight(vUv + diagonal) + highlight(vUv - diagonal)) * weight * .18;
        }

        // Dispersion affects only faint internal lens reflections, keeping
        // the actual scene, rider and UI free of chromatic blur.
        vec2 centerVector = .5 - vUv;
        vec3 reflections = vec3(0.);
        for (int i = 0; i < 3; i++) {
          float scale = .48 + float(i) * .39;
          vec2 uv = .5 + centerVector * scale;
          vec2 dispersion = centerVector * .007 * (1. + float(i));
          vec3 ghost = vec3(highlight(uv + dispersion).r,
            highlight(uv).g, highlight(uv - dispersion).b);
          float falloff = pow(max(0., 1. - length(uv - .5) * 1.4), 3.);
          reflections += ghost * falloff * (.6 - float(i) * .12);
        }

        vec3 glow = min(texture2D(radiance, vUv).rgb, vec3(4.));
        vec3 warmGlass = mix(vec3(1., .86, .7), vec3(1., .69, .43), warmth);
        color += streak * glare * .32;
        color += reflections * ghosts * vec3(.86, .94, 1.);
        color += glow * warmGlass * halation;
        gl_FragColor = vec4(color, 1.);
      }
    `,
  };
}

/** Fine, luminance-aware film finish after tone mapping and output conversion. */
export const filmShader = {
  name: 'Coastal film finish',
  uniforms: {
    tDiffuse: { value: null }, time: { value: 0 }, grain: { value: .005 },
    night: { value: 0 }, dusk: { value: 0 }, lens: { value: 1 },
    resolution: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: fullscreenVertex,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float grain;
    uniform float night;
    uniform float dusk;
    uniform float lens;
    uniform vec2 resolution;
    varying vec2 vUv;

    float noise(vec2 pixel, float seed) {
      vec3 p = fract(vec3(pixel.xyx) * .1031 + seed);
      p += dot(p, p.yzx + 33.33);
      return fract((p.x + p.y) * p.z);
    }

    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb;
      float luma = dot(color, vec3(.2126, .7152, .0722));
      float shadows = (1. - smoothstep(.08, .6, luma)) * .026;
      float lights = smoothstep(.38, .88, luma) * (.012 + dusk * .018);
      // Mineral-blue shadows and honey highlights preserve the pastels.
      color += vec3(-.34, .1, .52) * shadows * (1. - night * .45);
      color += vec3(.48, .15, -.25) * lights * (1. - night);
      color = mix(vec3(luma), color, 1.035 - night * .025);
      color = (color - .42) * 1.035 + .42;
      vec2 p = vUv - .5;
      float vignette = smoothstep(.16, .72, length(p * vec2(.82, 1.)));
      color *= 1. - vignette * .16 * lens;
      // Pixel-sized grain with two samples, quantized to 24 Hz. Motion-off
      // rendering supplies a stable seed instead of flickering noise.
      vec2 pixel = floor(vUv * resolution);
      float frame = floor(time * 24.) * .017;
      float n = (noise(pixel, frame) + noise(pixel + 19.37, frame + .41)) * .5 - .5;
      float grainResponse = .45 + .55 * (1. - smoothstep(.2, .95, luma));
      color += n * grain * grainResponse * lens;
      gl_FragColor = vec4(clamp(color, 0., 1.), 1.);
    }
  `,
};

export function updateCinematicUniforms(optics, film, settings, atmosphere, time) {
  const preset = opticsPreset(settings.quality);
  const lens = settings.lensEffects !== false;
  const night = THREE.MathUtils.clamp(atmosphere.night || 0, 0, 1);
  const dusk = THREE.MathUtils.clamp(atmosphere.dusk || 0, 0, 1);
  optics.enabled = lens && preset.glare > 0;
  optics.uniforms.glare.value = preset.glare * (1 + night * .35);
  optics.uniforms.ghosts.value = preset.ghosts;
  optics.uniforms.halation.value = preset.halation * (1 + dusk * .3);
  optics.uniforms.warmth.value = dusk;
  film.uniforms.time.value = settings.motion === false ? 0 : time;
  film.uniforms.grain.value = preset.grain;
  film.uniforms.night.value = night;
  film.uniforms.dusk.value = dusk;
  film.uniforms.lens.value = lens ? 1 : 0;
}
