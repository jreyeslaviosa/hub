import * as THREE from 'three';
// Installation catalogue. Every model is built in local metres: origin at the anchor on the
// ground, +Z local is the side the piece faces. `rect` is the planning footprint
// [minX, maxX, minZ, maxZ] used for warnings, clearances and measuring snaps.
// Length params are metres; `length: true` marks them for unit conversion in the inspector.

// PARALLELS panel sizes follow the rider used in the ASC planner (site-planning/artwork-data.js).
const parallels = {
  wide: { width: 10, height: 1.5, cols: 4, rows: 1, sectionWidth: 2.5, sectionHeight: 1.5 },
  tall: { width: 3, height: 5, cols: 2, rows: 2, sectionWidth: 1.5, sectionHeight: 2.5 }
};

export const types = {
  parallels: {
    label: 'PARALLELS', short: 'PARALLELS', group: 'Artwork', color: '#8662b0',
    note: 'Switch between the two rider versions with Version. 4 lasers either way. Envelope adds 0.6 m each side, 0.9 m behind, 0.8 m past the lasers.',
    params: {
      version: { label: 'Version', value: 'tall', options: { tall: 'Tall wall · 3 m wide × 5 m high', wide: 'Long wall · 10 m wide × 1.5 m high' } },
      throw: { label: 'Laser distance', value: 8.5, min: 2, max: 30, length: true },
      bottom: { label: 'Wall bottom height', value: 0.5, min: 0, max: 10, length: true },
      beams: { label: 'Show beams', value: true, bool: true }
    },
    build: (p, ctx) => buildParallels(parallels[p.version] || parallels.wide, p, ctx)
  },
  'cloud-memory': {
    label: 'Cloud Memory', short: 'Cloud Memory', group: 'Artwork', color: '#1f6fb2',
    note: 'YAM / Guillaume Marmin rider (Ignite 2027): ~8 m aluminium-fabric cloud on 4 anchor points, 4 truss totems on ballast bases, projection cabin (window ≤ 2.5 m, 15K laser projector), 2 × 16 A, max 1.2 kW.',
    params: {
      w: { label: 'Totem spacing east–west', value: 14, min: 8, max: 30, length: true },
      d: { label: 'Totem spacing north–south', value: 19.4, min: 8, max: 40, length: true },
      totem: { label: 'Totem height', value: 8.5, min: 5, max: 12, length: true },
      under: { label: 'Cloud underside height', value: 5, min: 3, max: 10, length: true },
      length: { label: 'Cloud length', value: 8, min: 3, max: 15, length: true },
      cabin: { label: 'Show projection cabin', value: true, bool: true }
    },
    build: buildCloudMemory
  },
  sculpture: {
    label: 'Fragmented-face sculpture', short: 'Sculpture', group: 'Artwork', color: '#c18b30',
    note: 'Planning proxy of the ASC sculpture, about 4.4 m / 14.4 ft tall. Width and depth scale with height.',
    params: { height: { label: 'Height', value: 4.4, min: 1, max: 12, length: true } },
    build: buildSculpture
  },
  tent: {
    label: 'Pop-up tent', short: 'Tent', group: 'Site', color: '#d3a052',
    note: '10 × 10 ft canopy by default.',
    params: { w: { label: 'Width', value: 3.048, min: 1, max: 20, length: true }, d: { label: 'Depth', value: 3.048, min: 1, max: 20, length: true }, h: { label: 'Eave height', value: 2.1, min: 1.5, max: 5, length: true } },
    build: buildTent
  },
  stage: {
    label: 'Stage platform', short: 'Stage', group: 'Site', color: '#5b6b78',
    note: 'Riser deck. Front edge faces the arrow.',
    params: { w: { label: 'Width', value: 7.32, min: 1, max: 30, length: true }, d: { label: 'Depth', value: 4.88, min: 1, max: 20, length: true }, h: { label: 'Deck height', value: 0.61, min: 0.1, max: 3, length: true } },
    build: buildStage
  },
  container: {
    label: '20 ft shipping container', short: 'Container', group: 'Site', color: '#a8573d',
    note: 'ISO 20 ft: 6.06 × 2.44 × 2.59 m. Doors face the arrow.',
    params: {},
    build: buildContainer
  },
  block: {
    label: 'Custom block', short: 'Block', group: 'Site', color: '#3f7f9a',
    note: 'Any rectangular volume: a booth, a screen, a truss cube, a keep-clear zone.',
    params: { w: { label: 'Width', value: 3, min: 0.1, max: 60, length: true }, d: { label: 'Depth', value: 3, min: 0.1, max: 60, length: true }, h: { label: 'Height', value: 2.5, min: 0.02, max: 20, length: true }, solid: { label: 'Solid (off = keep-clear zone)', value: true, bool: true } },
    build: buildBlock
  },
  person: {
    label: 'Person for scale', short: 'Person', group: 'Site', color: '#2f4d40',
    note: '1.75 m / 5′9″ figure.',
    params: {},
    build: buildPerson
  }
};

// Default wall bottom per version, applied when the version is switched.
export const parallelsBottom = { wide: 2.5, tall: 0.5 };
// Layouts saved before the merge stored the two versions as separate types.
export function migrateItem(it) {
  if (it && (it.type === 'parallels-wide' || it.type === 'parallels-tall')) { it.params = { ...it.params, version: it.type === 'parallels-tall' ? 'tall' : 'wide' }; it.type = 'parallels'; it.name = String(it.name || '').replace(/^PARALLELS (long|tall)/, 'PARALLELS'); }
  return it;
}

export function defaults(type) {
  return Object.fromEntries(Object.entries(types[type].params).map(([k, v]) => [k, v.value]));
}

function std(color, more = {}) { return new THREE.MeshStandardMaterial({ color, roughness: .7, ...more }); }
function box(g, w, h, d, x, y, z, material) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; g.add(m); return m;
}
function line(g, pts, color, opacity = 1) {
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(...p))), new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity }));
  g.add(l); return l;
}

function buildParallels(c, p, { selected }) {
  const g = new THREE.Group(), half = c.width / 2 + .6, front = p.throw + .8, top = p.bottom + c.height;
  const steel = std('#43434a'), frame = std('#3f4051');
  for (const x of [-c.width / 2 - .25, c.width / 2 + .25]) { box(g, .25, top + .5, .25, x, (top + .5) / 2, -.4, steel); box(g, .7, .08, .7, x, .04, -.4, steel); }
  box(g, c.width + .8, .25, .25, 0, top + .3, -.4, steel);
  box(g, c.width, c.height, .07, 0, p.bottom + c.height / 2, 0, frame);
  const cols = Math.round(c.width / .1), rows = Math.round(c.height / .1);
  const mirrors = new THREE.InstancedMesh(new THREE.BoxGeometry(.052, .052, .014), std('#c9d8e2', { metalness: .8, roughness: .22 }), cols * rows), dummy = new THREE.Object3D();
  let k = 0;
  for (let r = 0; r < rows; r++) for (let col = 0; col < cols; col++) {
    dummy.position.set(-c.width / 2 + (col + .5) * c.width / cols, p.bottom + (r + .5) * c.height / rows, .045);
    dummy.rotation.set(.08, ((col + r) % 3 - 1) * .08, 0); dummy.updateMatrix(); mirrors.setMatrixAt(k++, dummy.matrix);
  }
  g.add(mirrors);
  const laser = std('#524563'), mast = std('#77717d');
  for (let row = 0; row < c.rows; row++) for (let col = 0; col < c.cols; col++) {
    const cx = -c.width / 2 + (col + .5) * c.sectionWidth, cy = p.bottom + (row + .5) * c.sectionHeight;
    box(g, .38, .24, .48, cx, cy, p.throw, laser);
    if (row === 0) { const t = p.bottom + c.height - c.sectionHeight / 2; box(g, .16, t, .16, cx, t / 2, p.throw, mast); box(g, .65, .09, .65, cx, .045, p.throw, mast); }
    if (p.beams) {
      const l = cx - c.sectionWidth / 2, r = cx + c.sectionWidth / 2, lo = cy - c.sectionHeight / 2, hi = cy + c.sectionHeight / 2;
      for (const [x, y] of [[l, lo], [r, lo], [l, hi], [r, hi], [cx, cy]]) line(g, [[cx, cy, p.throw - .26], [x, y, .08]], '#a779df', .6);
    }
  }
  return { group: g, rect: [-half, half, -.9, front], height: top + .45, envelope: true };
}

function buildSculpture(p) {
  const g = new THREE.Group(), h = p.height, w = h * .42, d = h * .3;
  const wood = std('#e2c287', { roughness: .88 }), dark = std('#3e3530', { roughness: .95 });
  box(g, w * 1.05, .12, d * 1.1, 0, .06, 0, dark);
  // Stacked slats tracing a face profile: forehead, brow, nose, lips, chin.
  const n = 26;
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1), y = .2 + t * (h - .3);
    const width = w * Math.sqrt(Math.max(.08, 1 - ((t - .55) / .6) ** 2));
    const relief = d * (.55 + .35 * Math.exp(-(((t - .45) / .1) ** 2)) + .15 * Math.exp(-(((t - .28) / .05) ** 2)));
    const s = box(g, width, (h - .3) / n * .78, relief, ((i % 3) - 1) * .04, y, relief / 2 - d / 2, wood);
    s.rotation.y = ((i * 7) % 5 - 2) * .025;
  }
  for (const x of [-w * .22, w * .22]) box(g, .05, h - .2, .05, x, (h - .2) / 2 + .1, -d / 2 - .03, dark);
  return { group: g, rect: [-w / 2, w / 2, -d / 2, d / 2], height: h };
}

function buildTent(p) {
  const g = new THREE.Group(), leg = std('#8a8f93', { metalness: .4 }), canvas = std('#f2efe6', { roughness: .95, side: THREE.DoubleSide });
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(g, .05, p.h, .05, sx * (p.w / 2 - .03), p.h / 2, sz * (p.d / 2 - .03), leg);
  const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1, true), canvas);
  roof.rotation.y = Math.PI / 4; roof.scale.set(p.w, .8, p.d); roof.position.y = p.h + .4; roof.castShadow = true; g.add(roof);
  box(g, p.w, .2, .01, 0, p.h - .1, p.d / 2, canvas); box(g, p.w, .2, .01, 0, p.h - .1, -p.d / 2, canvas);
  box(g, .01, .2, p.d, p.w / 2, p.h - .1, 0, canvas); box(g, .01, .2, p.d, -p.w / 2, p.h - .1, 0, canvas);
  return { group: g, rect: [-p.w / 2, p.w / 2, -p.d / 2, p.d / 2], height: p.h + .8 };
}

function buildStage(p) {
  const g = new THREE.Group();
  box(g, p.w, .05, p.d, 0, p.h - .025, 0, std('#3c3a38'));
  box(g, p.w - .02, p.h - .05, p.d - .02, 0, (p.h - .05) / 2, 0, std('#1f2328', { roughness: .95 }));
  box(g, .4, p.h / 2, .6, 0, p.h / 4, p.d / 2 + .3, std('#3c3a38'));
  return { group: g, rect: [-p.w / 2, p.w / 2, -p.d / 2, p.d / 2 + .6], height: p.h };
}

function buildContainer() {
  const g = new THREE.Group(), w = 2.44, l = 6.06, h = 2.59, steel = std('#a8573d', { metalness: .3 });
  box(g, w, h, l, 0, h / 2, 0, steel);
  for (let z = -l / 2 + .15; z < l / 2; z += .3) { line(g, [[w / 2 + .005, .1, z], [w / 2 + .005, h - .1, z]], '#7a3c29'); line(g, [[-w / 2 - .005, .1, z], [-w / 2 - .005, h - .1, z]], '#7a3c29'); }
  line(g, [[0, .05, l / 2 + .005], [0, h - .05, l / 2 + .005]], '#5d2c1e');
  return { group: g, rect: [-w / 2, w / 2, -l / 2, l / 2], height: h };
}

function buildBlock(p, { color }) {
  const g = new THREE.Group();
  if (p.solid) box(g, p.w, p.h, p.d, 0, p.h / 2, 0, std(color));
  else {
    const m = new THREE.Mesh(new THREE.BoxGeometry(p.w, p.h, p.d), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .16, depthWrite: false }));
    m.position.y = p.h / 2; g.add(m);
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry), new THREE.LineBasicMaterial({ color }));
    e.position.y = p.h / 2; g.add(e);
  }
  return { group: g, rect: [-p.w / 2, p.w / 2, -p.d / 2, p.d / 2], height: p.h };
}

function buildPerson() {
  const g = new THREE.Group(), m = std('#2f4d40');
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(.19, .95, 4, 12), m); body.position.y = .19 + .95 / 2 + .05; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(.12, 16, 12), m); head.position.y = 1.63; head.castShadow = true; g.add(head);
  return { group: g, rect: [-.25, .25, -.18, .18], height: 1.75 };
}

function buildCloudMemory(p) {
  const g = new THREE.Group(), truss = std('#9aa3ab', { metalness: .6, roughness: .35 }), ballast = std('#4b4f54');
  const hw = p.w / 2, hd = p.d / 2, L = p.length, Wc = L * .42, Hc = L * .2, cy = p.under + Hc / 2;
  // Truss totems: 0.3 m square lattice suggested by four chords and rungs.
  for (const [x, z] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) {
    box(g, 1.5, .4, 1.5, x, .2, z, ballast);
    for (const [dx, dz] of [[-.13, -.13], [.13, -.13], [.13, .13], [-.13, .13]]) box(g, .04, p.totem, .04, x + dx, .4 + p.totem / 2, z + dz, truss);
    for (let y = .9; y < p.totem; y += .6) { box(g, .3, .025, .025, x, .4 + y, z - .13, truss); box(g, .3, .025, .025, x, .4 + y, z + .13, truss); }
    box(g, .4, .1, .4, x, .4 + p.totem, z, truss);
  }
  // Cloud: lumpy fabric volume.
  const geo = new THREE.IcosahedronGeometry(1, 4), pos = geo.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const n = 1 + .16 * Math.sin(v.x * 7 + v.y * 3) * Math.cos(v.z * 5) + .1 * Math.sin(v.y * 11 + v.z * 4);
    v.multiplyScalar(n); if (v.y < 0) v.y *= .55; pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  const cloud = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#f2f5f8', roughness: .55, metalness: .25, transparent: true, opacity: .93 }));
  cloud.scale.set(Wc / 2, Hc / 2, L / 2); cloud.position.y = cy; cloud.castShadow = true; g.add(cloud);
  // Suspension cables from each totem head to the cloud's quarter points.
  for (const [x, z] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) line(g, [[x, .45 + p.totem, z], [Math.sign(x) * Wc * .3, cy + Hc * .35, Math.sign(z) * L * .38]], '#5b6670', .9);
  let maxZ = hd + .75, minX = -hw - .75;
  const parts = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([x, z]) => [x - .75, x + .75, z - .75, z + .75]);
  if (p.cabin) {
    const cx = -4, cz = hd + 3;
    box(g, 2, 2.4, 2, cx, 1.2, cz, std('#1d2733'));
    box(g, .9, .5, .02, cx + .4, 2.0, cz - 1.01, std('#7fb3e0', { emissive: '#1f6fb2', emissiveIntensity: .4 }));
    maxZ = Math.max(maxZ, cz + 1); minX = Math.min(minX, cx - 1); parts.push([cx - 1, cx + 1, cz - 1, cz + 1]);
  }
  return { group: g, rect: [minX, hw + .75, -hd - .75, maxZ], parts, height: p.totem + .5 };
}
