// Traced from the MAD Arts satellite screenshot (2026-12-15, 696 × 680 px).
// Image coordinates: origin at the image's top-left corner, +u right, +v down, in pixels.
// World coordinates: metres = pixels × scale (metres per pixel), +X right, +Z down the image.
// Not a survey. The scale is an estimate from vehicles and a 20 ft container in the yard;
// calibrate it in the planner against a measured distance.
export const image = { url: './backyard-satellite.jpg', width: 696, height: 680 };
export const defaultScale = 0.125; // metres per pixel

// Backyard (dirt lot east of the building). Editable in the planner.
export const defaultBoundary = [[452, 80], [668, 74], [672, 560], [548, 566], [520, 478], [478, 430], [452, 392]];

// Existing structures, extruded from their roof outlines. Heights are estimates in metres.
// rect: [centre u, centre v, width px, depth px, rotation ° clockwise on the image]
export const context = [
  { name: 'MAD Arts · north hall', poly: [[18, 86], [436, 86], [436, 334], [18, 334]], height: 9 },
  { name: 'MAD Arts · south hall', poly: [[26, 334], [310, 334], [310, 582], [26, 582]], height: 7.5 },
  { name: 'Green-roof annexe', rect: [367, 376, 90, 24, 0], height: 3.5 },
  { name: 'Orange-roof annexe', rect: [364, 420, 84, 24, 0], height: 3.5 },
  { name: 'Dark shed', rect: [505, 180, 46, 34, 0], height: 2.6, yard: true },
  { name: 'Silver container', rect: [538, 229, 18, 52, 0], height: 2.6, yard: true },
  { name: 'White van', rect: [497, 283, 40, 22, 0], height: 2.2, yard: true },
  { name: 'North shelters', rect: [522, 103, 28, 36, 0], height: 2.5, yard: true },
  { name: 'Small white structure', rect: [548, 145, 18, 16, 0], height: 2.4, yard: true },
  { name: 'West-edge kiosks', rect: [460, 212, 10, 36, 0], height: 2.0, yard: true },
  { name: 'Red-roof building', rect: [575, 478, 72, 38, -22], height: 3.5, yard: true },
  { name: 'Red-roof annexe', rect: [606, 491, 14, 14, -22], height: 2.8, yard: true }
];
// Two open frame domes: centre u, v and radius px.
export const domes = [
  { name: 'Frame dome A', u: 531, v: 318, r: 23 },
  { name: 'Frame dome B', u: 585, v: 290, r: 21 }
];

// Canopy centres and radii in px; heights in metres. Estimated, editable.
export const defaultTrees = [
  [603, 128, 42], [652, 215, 38], [640, 325, 45], [628, 402, 48], [652, 500, 40],
  [488, 96, 18], [470, 470, 48], [395, 455, 55], [385, 525, 50], [455, 535, 40]
].map(([u, v, r], i) => ({ id: `tree-${i + 1}`, name: `Tree ${String(i + 1).padStart(2, '0')}`, u, v, r, height: 9 }));

export function polygonArea(points) {
  return Math.abs(points.reduce((a, p, i) => { const q = points[(i + 1) % points.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;
}
export function inside(x, z, poly) {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) hit = !hit;
  }
  return hit;
}
// Distance along a ray (origin o, unit direction d) to the first polygon edge, or Infinity.
export function rayToPolygon(o, d, poly) {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length], ex = b[0] - a[0], ez = b[1] - a[1];
    const den = d[0] * ez - d[1] * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((a[0] - o[0]) * ez - (a[1] - o[1]) * ex) / den, s = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
    if (t > 1e-6 && s >= 0 && s <= 1) best = Math.min(best, t);
  }
  return best;
}
