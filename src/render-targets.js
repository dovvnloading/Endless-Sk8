// Cap the physical drawing buffer, not the CSS viewport. A 4K or high-DPI
// monitor should not silently multiply the post-processing memory budget.
export function renderPixelRatio(width, height, deviceRatio, preset, maxDimension) {
  const dpr = Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1;
  return Math.min(dpr, preset.pixelRatio, Math.sqrt(preset.maxPixels / (width * height)),
    maxDimension / width, maxDimension / height);
}

// MAX_SAMPLES is not format-specific: RGBA16F can support fewer samples than
// RGBA8. Only select counts actually advertised by the HDR renderbuffer.
export function chooseRenderSamples(requested, supported) {
  let samples = 0;
  for (const count of supported) {
    if (Number.isInteger(count) && count > samples && count <= requested) samples = count;
  }
  return samples;
}
