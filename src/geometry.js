// Shared world-space geometry contract. Simulation Y is measured above the
// asphalt at the rider's current Z; Z increases downhill.
export const ROAD_GRADE = 0.075;
export const ROAD_ANGLE = Math.atan(ROAD_GRADE);
export const ROAD_SURFACE_HEIGHT = 0.07;
export const SIDEWALK_SURFACE_HEIGHT = 0.275;
export const SERVICE_LANE_SURFACE_HEIGHT = 0.095;
// Keep a continuous walking corridor between the curb and street furniture.
export const SIDEWALK_WALK_X = 7.4;
export const SIDEWALK_DOG_X = 6.98;
export const STREET_TREE_X = 8.9;
export const STREET_TREE_SCALE = 0.69;
export const STREET_FURNITURE_X = 8.6;
export const CITY_BLOCK_LENGTH = 36;
// Shared by the original scored pavement and the replacement slab decals.
export function sidewalkJointPitch(index,side){
  const phase=((index*5+(side<0?2:0)+3)%3+3)%3;
  return [1.2,.9,1.5][phase];
}
export const groundHeight = (z) => -z * ROAD_GRADE;

export const SKATER_SCALE = 1.1;
export const SKATER_WHEEL_BOTTOM = 0.01;
export const SKATER_WHEEL_HALF_WIDTH = 0.36;
export const SKATER_DECK_PIVOT = 0.22;
export const SKATER_SHOE_DATUM = 0.30;

// With Euler XYZ, the road pitch is applied after yaw and roll. The minimum
// signed height of the wheel contact corners gives the exact support offset.
export function skaterContactOffset(pitch, roll) {
  return -SKATER_SCALE * (SKATER_WHEEL_BOTTOM * Math.cos(roll) -
    SKATER_WHEEL_HALF_WIDTH * Math.abs(Math.sin(roll))) / Math.cos(pitch);
}
export const CAR_WHEEL_BOTTOM = 0.06;

// Ramp coordinates are horizontal world metres, not distances along a tilted
// object. The wooden slats sit about 0.055 m above the wedge.
export const RAMP = Object.freeze({
  halfWidth: 1.4,
  halfLength: 2,
  rise: 1.08,
  deckOffset: 0.055,
});
export const RAMP_SURFACE_ANGLE = Math.atan(ROAD_GRADE - RAMP.rise / (2 * RAMP.halfLength));
export function rampDeckHeight(localZ) {
  const fraction = Math.max(0, Math.min(1, (localZ + RAMP.halfLength) / (2 * RAMP.halfLength)));
  return fraction * RAMP.rise + RAMP.deckOffset;
}

// Collision heights conservatively include roof accessories relative to the
// sloped road plane. Horizontal mesh envelopes are shared in collision.js.
const CAR_CLEARANCE_HEIGHTS = [1.49, 1.71, 1.69, 1.55];
export const CAR_STYLE_COUNT = CAR_CLEARANCE_HEIGHTS.length;
export const carStyleIndex = (variant = 0) => Math.abs(Math.trunc(variant)) % CAR_STYLE_COUNT;
export const carClearanceHeight = (variant = 0) => CAR_CLEARANCE_HEIGHTS[carStyleIndex(variant)];
export const CONE_CLEARANCE_HEIGHT = 0.83;
