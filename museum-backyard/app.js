import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { image, defaultScale, defaultBoundary, context, domes, defaultTrees, polygonArea, inside, rayToPolygon } from './site-data.js';
import { types, defaults, migrateItem, parallelsBottom } from './installations.js';

const $ = s => document.querySelector(s);
const host = $('#viewport'), labelsEl = $('#labels');
const STORE = 'museum-backyard-v1';

// ---------- state ----------
// Positions are stored in image pixels so they stay on the same spot of the photo when the
// scale is recalibrated. Sizes and heights are stored in metres.
function freshState() {
  return {
    scale: defaultScale,
    boundary: structuredClone(defaultBoundary),
    trees: structuredClone(defaultTrees),
    scenarios: [{ name: 'Option A', items: [], measures: [] }],
    active: 0,
    southFacing: true,
    asc5x3: true,
    cloudMemory: true
  };
}
let state = freshState();
// Storage can be missing or throw (private modes, sandboxed frames): never let that stop the page.
const store = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { } } };
let units = store.get('site-display-units') || 'imperial';
let selectedId = null, selectedTree = null, measuring = false, editingBoundary = false, pending = null, view = 'perspective';

function validState(v) {
  const num = Number.isFinite;
  return v && num(v.scale) && v.scale > .01 && v.scale < 2 && Array.isArray(v.boundary) && v.boundary.length >= 3 && v.boundary.every(p => p.length === 2 && p.every(num))
    && Array.isArray(v.trees) && v.trees.every(t => typeof t.id === 'string' && [t.u, t.v, t.r, t.height].every(num))
    && Array.isArray(v.scenarios) && v.scenarios.length > 0 && v.scenarios.every(s => typeof s.name === 'string' && Array.isArray(s.items) && Array.isArray(s.measures)
      && s.items.every(i => typeof i.id === 'string' && Object.hasOwn(types, i.type) && [i.u, i.v, i.rot].every(num) && i.params && typeof i.params === 'object'))
    && Number.isInteger(v.active);
}
const migrate = v => { v?.scenarios?.forEach?.(sc => sc?.items?.forEach?.(migrateItem)); return v; };
try { const saved = migrate(JSON.parse(localStorage.getItem(STORE))); if (validState(saved)) state = saved; } catch { }
state.active = Math.min(Math.max(0, state.active), state.scenarios.length - 1);
// Dec 2026: PARALLELS now defaults to facing south. Turn pieces saved with the old north-facing default once.
if (!state.southFacing) { for (const sc of state.scenarios) for (const it of sc.items) if (it.type.startsWith('parallels') && it.rot === 180) it.rot = 0; state.southFacing = true; }
// Dec 2026: Jaime chose the 5 × 3 m (tall) version, turned 180°. Apply once to saved layouts.
if (!state.asc5x3) { for (const sc of state.scenarios) for (const it of sc.items) if (it.type === 'parallels') { it.params.version = 'tall'; it.params.bottom = parallelsBottom.tall; it.rot = (it.rot + 180) % 360; } state.asc5x3 = true; }
// Dec 2026: PARALLELS is not going in the backyard; Cloud Memory takes the north half. Apply once.
if (!state.cloudMemory) { for (const sc of state.scenarios) { sc.items = sc.items.filter(it => it.type !== 'parallels'); if (!sc.items.some(it => it.type === 'cloud-memory')) sc.items.push({ id: 'cloud-memory-1', type: 'cloud-memory', name: 'Cloud Memory', u: 521, v: 258, rot: 0, params: defaults('cloud-memory') }); } state.cloudMemory = true; }
const scenario = () => state.scenarios[state.active];
const items = () => scenario().items;
const save = () => { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { message('Browser storage unavailable. Export your layout to keep it.'); } };

// ---------- units ----------
const factor = () => units === 'imperial' ? 1 / .3048 : 1;
const unit = () => units === 'imperial' ? 'ft' : 'm';
function lengthText(m) {
  if (units === 'imperial') { const inches = Math.round(m / .0254); const ft = Math.floor(inches / 12), inch = inches % 12; return inch ? `${ft}′ ${inch}″` : `${ft}′`; }
  return `${m.toFixed(2)} m`;
}
const areaText = m2 => `${Math.round(m2 * factor() ** 2).toLocaleString()} ${units === 'imperial' ? 'ft²' : 'm²'}`;
const S = () => state.scale;
const px2m = ([u, v]) => [u * S(), v * S()];
const imgW = () => image.width * S(), imgH = () => image.height * S();
const boundaryM = () => state.boundary.map(px2m);

// ---------- renderer / scene ----------
const scene = new THREE.Scene(); scene.background = new THREE.Color('#e6eadf');
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
host.prepend(renderer.domElement);
const canvas = renderer.domElement; canvas.tabIndex = 0;
scene.add(new THREE.HemisphereLight(0xffffff, 0x7b8c69, 2.4));
const sun = new THREE.DirectionalLight(0xfff4da, 2.8); sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -.0004; scene.add(sun, sun.target);

const persp = new THREE.PerspectiveCamera(40, 1, .1, 2000);
const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, .1, 2000);
let camera = persp;

// Our pointer handler must be registered before OrbitControls so it can claim drags.
canvas.addEventListener('pointerdown', onPointerDown);
const perspControls = new OrbitControls(persp, canvas); perspControls.enableDamping = true; perspControls.maxPolarAngle = Math.PI / 2 - .02; perspControls.minDistance = 3; perspControls.maxDistance = 400;
const orthoControls = new OrbitControls(ortho, canvas); orthoControls.enableRotate = false; orthoControls.enableDamping = true; orthoControls.screenSpacePanning = true; orthoControls.minZoom = .3; orthoControls.maxZoom = 40; orthoControls.enabled = false;
let controls = perspControls;

const satTexture = new THREE.TextureLoader().load(image.url, () => renderOnce());
satTexture.colorSpace = THREE.SRGBColorSpace; satTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
const satMat = new THREE.MeshStandardMaterial({ map: satTexture, roughness: 1 });
const plainMat = new THREE.MeshStandardMaterial({ color: '#d9d6c8', roughness: 1 });
const roofMat = new THREE.MeshStandardMaterial({ map: satTexture, roughness: 1 });
const roofPlain = new THREE.MeshStandardMaterial({ color: '#e5e3da', roughness: 1 });
const wallMat = new THREE.MeshStandardMaterial({ color: '#e8e6de', roughness: .95 });

const groups = {};
for (const k of ['ground', 'context', 'trees', 'canopy', 'boundary', 'grid', 'items', 'measures', 'overlay', 'handles']) { groups[k] = new THREE.Group(); scene.add(groups[k]); }

function clear(g) {
  while (g.children.length) {
    const c = g.children[0]; g.remove(c);
    c.traverse(n => { n.geometry?.dispose(); const ms = Array.isArray(n.material) ? n.material : [n.material]; ms.forEach(m => { if (m && m.userData.temp) { m.dispose(); fatMaterials?.delete(m); } }); });
  }
}
const tmp = m => { m.userData.temp = true; return m; };
function line(points, color, parent, opacity = 1) {
  const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints(points.map(p => p.isVector3 ? p : new THREE.Vector3(...p))), tmp(new THREE.LineBasicMaterial({ color, transparent: opacity < 1, opacity })));
  parent.add(l); return l;
}

// ---------- labels (HTML, projected every frame) ----------
let labels = [];
function label(text, pos, cls, layer = 'dims') {
  const el = document.createElement('span'); el.className = 'dim ' + cls; el.textContent = text; labelsEl.append(el);
  const l = { el, p: new THREE.Vector3(...pos), layer }; labels.push(l); return l;
}
function dropLabels(layer) { labels = labels.filter(l => { if (l.layer !== layer) return true; l.el.remove(); return false; }); }

// ---------- static site: ground, context, trees, boundary, grid ----------
function worldUV(geo) {
  const pos = geo.attributes.position, uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) { uv[i * 2] = pos.getX(i) / imgW(); uv[i * 2 + 1] = 1 - pos.getZ(i) / imgH(); }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}
function rectPoly([cu, cv, w, d, rot]) {
  const a = rot * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([x, y]) => [cu + x * c - y * s, cv + x * s + y * c]);
}
function buildGround() {
  clear(groups.ground);
  const g = new THREE.Mesh(new THREE.PlaneGeometry(imgW(), imgH()), $('#layer-satellite').checked ? satMat : plainMat);
  g.rotation.x = -Math.PI / 2; g.position.set(imgW() / 2, 0, imgH() / 2); g.receiveShadow = true; g.userData.ground = true; groups.ground.add(g);
  const apron = new THREE.Mesh(new THREE.PlaneGeometry(imgW() * 4, imgH() * 4), tmp(new THREE.MeshBasicMaterial({ color: '#e1e5d9' })));
  apron.rotation.x = -Math.PI / 2; apron.position.set(imgW() / 2, -.03, imgH() / 2); apron.receiveShadow = true; groups.ground.add(apron);
  const c = [imgW() / 2, imgH() / 2];
  sun.position.set(c[0] - 40, 90, c[1] + 25); sun.target.position.set(c[0], 0, c[1]);
  Object.assign(sun.shadow.camera, { left: -imgW() * .7, right: imgW() * .7, top: imgH() * .7, bottom: -imgH() * .7, far: 300 }); sun.shadow.camera.updateProjectionMatrix();
}
function buildContext() {
  clear(groups.context); dropLabels('ctx');
  const sat = $('#layer-satellite').checked;
  for (const c of context) {
    const poly = (c.poly || rectPoly(c.rect)).map(px2m);
    const shape = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
    const geo = new THREE.ExtrudeGeometry(shape, { depth: c.height, bevelEnabled: false }); geo.rotateX(-Math.PI / 2); worldUV(geo);
    const m = new THREE.Mesh(geo, [sat ? roofMat : roofPlain, wallMat]); m.castShadow = true; m.receiveShadow = true; m.userData.context = c.name; groups.context.add(m);
    const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), tmp(new THREE.LineBasicMaterial({ color: '#9aa192', transparent: true, opacity: .6 }))); groups.context.add(edges);
    if (c.yard) { const [x, z] = poly.reduce((a, p) => [a[0] + p[0] / poly.length, a[1] + p[1] / poly.length], [0, 0]); label(`${c.name} · ${lengthText(c.height)} h`, [x, c.height + .4, z], 'ctx', 'ctx'); }
  }
  for (const d of domes) {
    const r = d.r * S(), geo = new THREE.SphereGeometry(r, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2);
    const frame = new THREE.LineSegments(new THREE.WireframeGeometry(geo), tmp(new THREE.LineBasicMaterial({ color: '#7d4b3a' })));
    frame.position.set(d.u * S(), 0, d.v * S()); frame.scale.y = .75; groups.context.add(frame);
    const shell = new THREE.Mesh(geo, tmp(new THREE.MeshBasicMaterial({ color: '#b57962', transparent: true, opacity: .12, depthWrite: false }))); shell.position.copy(frame.position); shell.scale.y = .75; groups.context.add(shell);
    label(`${d.name} · ${lengthText(r * 2)} ⌀`, [d.u * S(), r * .75 + .4, d.v * S()], 'ctx', 'ctx');
  }
}
const treeMats = [new THREE.MeshStandardMaterial({ color: '#5f7a4b', roughness: .95, transparent: true, opacity: .92 }), new THREE.MeshStandardMaterial({ color: '#728c5a', roughness: .95, transparent: true, opacity: .92 })];
const trunkMat = new THREE.MeshStandardMaterial({ color: '#74614a', roughness: .95 });
function buildTrees() {
  clear(groups.trees); clear(groups.canopy);
  state.trees.forEach((t, i) => {
    const x = t.u * S(), z = t.v * S(), r = t.r * S(), sel = selectedTree === t.id;
    const g = new THREE.Group(); g.position.set(x, 0, z); groups.trees.add(g);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(.16, .26, t.height * .55, 8), trunkMat); trunk.position.y = t.height * .275; trunk.castShadow = true; g.add(trunk);
    const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), treeMats[i % 2]); crown.scale.set(r, t.height * .3, r); crown.position.y = t.height * .66; crown.castShadow = true; g.add(crown);
    g.traverse(n => n.userData.tree = t.id);
    const disk = new THREE.Mesh(new THREE.CircleGeometry(r, 48), tmp(new THREE.MeshBasicMaterial({ color: sel ? '#f7da8c' : '#a9bc79', transparent: true, opacity: sel ? .45 : .28, depthWrite: false })));
    disk.rotation.x = -Math.PI / 2; disk.position.set(x, .05, z); groups.canopy.add(disk);
    line(Array.from({ length: 49 }, (_, j) => [x + Math.cos(j / 48 * Math.PI * 2) * r, .06, z + Math.sin(j / 48 * Math.PI * 2) * r]), sel ? '#c99b42' : '#5c7543', groups.canopy, .85);
  });
}
function buildBoundary() {
  clear(groups.boundary); dropLabels('boundary');
  const b = boundaryM();
  line([...b, b[0]].map(([x, z]) => [x, .07, z]), '#be775b', groups.boundary);
  line([...b, b[0]].map(([x, z]) => [x, .075, z]), '#f5ead8', groups.boundary, .7).position.y = .002;
  const shape = new THREE.Shape(b.map(([x, z]) => new THREE.Vector2(x, -z)));
  const fill = new THREE.Mesh(new THREE.ShapeGeometry(shape), tmp(new THREE.MeshBasicMaterial({ color: '#be775b', transparent: true, opacity: .08, depthWrite: false })));
  fill.rotation.x = -Math.PI / 2; fill.position.y = .04; groups.boundary.add(fill);
  for (let i = 0; i < b.length; i++) {
    const p = b[i], q = b[(i + 1) % b.length], len = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (len < 4) continue;
    label(lengthText(len), [(p[0] + q[0]) / 2, .2, (p[1] + q[1]) / 2], 'boundary-dim', 'boundary');
  }
  buildHandles(); buildGrid(); updateMetrics();
}
function buildGrid() {
  clear(groups.grid);
  const b = boundaryM(), step = units === 'imperial' ? .3048 : 1;
  const xs = b.map(p => p[0]), zs = b.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const cut = (value, vertical) => {
    const k = vertical ? 0 : 1, j = 1 - k, cuts = [];
    for (let i = 0; i < b.length; i++) { const p = b[i], q = b[(i + 1) % b.length]; if ((p[k] <= value && q[k] > value) || (q[k] <= value && p[k] > value)) cuts.push(p[j] + (value - p[k]) / (q[k] - p[k]) * (q[j] - p[j])); }
    return cuts.sort((a, c) => a - c);
  };
  // Grid is anchored at the boundary's first corner so whole numbers read from there.
  const ox = b[0][0], oz = b[0][1];
  for (let n = Math.ceil((x0 - ox) / step); ox + n * step <= x1; n++) { const v = ox + n * step, c = cut(v, true); for (let i = 0; i + 1 < c.length; i += 2) line([[v, .055, c[i]], [v, .055, c[i + 1]]], n % 5 === 0 ? '#f3e3c8' : '#e4c4a4', groups.grid, n % 5 === 0 ? .75 : .3); }
  for (let n = Math.ceil((z0 - oz) / step); oz + n * step <= z1; n++) { const v = oz + n * step, c = cut(v, false); for (let i = 0; i + 1 < c.length; i += 2) line([[c[i], .055, v], [c[i + 1], .055, v]], n % 5 === 0 ? '#f3e3c8' : '#e4c4a4', groups.grid, n % 5 === 0 ? .75 : .3); }
  $('#grid-description').textContent = units === 'imperial' ? '1 ft grid · 5 ft majors' : '1 m grid · 5 m majors';
}
function buildHandles() {
  clear(groups.handles); groups.handles.visible = editingBoundary;
  boundaryM().forEach(([x, z], i) => {
    const h = new THREE.Mesh(new THREE.SphereGeometry(.45, 16, 12), tmp(new THREE.MeshBasicMaterial({ color: '#be775b' }))); h.position.set(x, .3, z); h.userData.handle = i; groups.handles.add(h);
  });
}
function updateMetrics() {
  const b = boundaryM(), area = polygonArea(b), xs = b.map(p => p[0]), zs = b.map(p => p[1]);
  $('#yard-area').textContent = areaText(area);
  $('#yard-size').textContent = `${lengthText(Math.max(...xs) - Math.min(...xs))} × ${lengthText(Math.max(...zs) - Math.min(...zs))}`;
  // Open area: grid sample of the boundary minus canopies and yard structures.
  const obstacles = context.filter(c => c.yard).map(c => rectPoly(c.rect).map(px2m));
  const circles = [...state.trees.map(t => [t.u * S(), t.v * S(), t.r * S()]), ...domes.map(d => [d.u * S(), d.v * S(), d.r * S()])];
  let total = 0, open = 0; const step = .4;
  for (let x = Math.min(...xs); x < Math.max(...xs); x += step) for (let z = Math.min(...zs); z < Math.max(...zs); z += step) {
    if (!inside(x, z, b)) continue; total++;
    if (circles.some(([cx, cz, r]) => Math.hypot(x - cx, z - cz) < r) || obstacles.some(p => inside(x, z, p))) continue; open++;
  }
  $('#open-area').textContent = areaText(total ? area * open / total : 0);
  $('#scale-text').textContent = `Current scale: ${S().toFixed(4)} m per pixel, so the whole image spans ${lengthText(imgW())} × ${lengthText(imgH())}.`;
  $('#scale').value = S().toFixed(4);
}

// ---------- installations ----------
let itemObjects = new Map(); // id -> { root, rect, height }
function toWorld(it, lx, lz) {
  const a = -it.rot * Math.PI / 180, X = it.u * S(), Z = it.v * S();
  return [X + lx * Math.cos(a) + lz * Math.sin(a), Z - lx * Math.sin(a) + lz * Math.cos(a)];
}
function footprintOf(it) { const o = itemObjects.get(it.id); const [x0, x1, z0, z1] = o.rect; return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => toWorld(it, x, z)); }
function colorOf(it) { return it.color || types[it.type].color; }
function buildItems() {
  clear(groups.items); dropLabels('items'); itemObjects = new Map();
  for (const it of items()) {
    const T = types[it.type], sel = it.id === selectedId;
    const built = T.build(it.params, { selected: sel, color: colorOf(it) });
    const root = new THREE.Group(); root.add(built.group);
    root.position.set(it.u * S(), 0, it.v * S()); root.rotation.y = -it.rot * Math.PI / 180;
    const [x0, x1, z0, z1] = built.rect, w = x1 - x0, d = z1 - z0;
    // Planning footprint and a facing arrow.
    const env = new THREE.Mesh(new THREE.PlaneGeometry(w, d), tmp(new THREE.MeshBasicMaterial({ color: sel ? '#dca33a' : colorOf(it), transparent: true, opacity: sel ? .3 : .16, depthWrite: false, side: THREE.DoubleSide })));
    env.rotation.x = -Math.PI / 2; env.position.set((x0 + x1) / 2, .085, (z0 + z1) / 2); root.add(env);
    line([[x0, .1, z0], [x1, .1, z0], [x1, .1, z1], [x0, .1, z1], [x0, .1, z0]], sel ? '#b77613' : colorOf(it), root);
    const az = z1 + .15, aw = Math.min(.6, w / 4);
    line([[-aw, .1, az], [0, .1, az + aw], [aw, .1, az]], sel ? '#b77613' : colorOf(it), root);
    root.traverse(n => { n.userData.item = it.id; });
    groups.items.add(root);
    itemObjects.set(it.id, { root, rect: built.rect, parts: built.parts, height: built.height });
    const [lx, lz] = toWorld(it, (x0 + x1) / 2, (z0 + z1) / 2);
    const [dx, dz] = toWorld(it, (x0 + x1) / 2, z1 + 1.1);
    label(versionText(it) ? `${it.name} · ${versionText(it)}` : it.name, [lx, built.height + .6, lz], 'item-label' + (sel ? ' sel' : ''), 'items').owner = it.id;
    label(`${lengthText(w)} × ${lengthText(d)}`, [dx, .2, dz], 'item-label' + (sel ? ' sel' : ''), 'items').owner = it.id;
  }
  buildClearances(); updatePlaced(); inspect(); updateScenarios(); syncVersionMenu();
}
function warnings(it) {
  const out = [], fp = footprintOf(it), b = boundaryM();
  let outside = false;
  for (let i = 0; i < 4 && !outside; i++) for (let j = 0; j <= 40; j++) { const p = fp[i], q = fp[(i + 1) % 4]; if (!inside(p[0] + (q[0] - p[0]) * j / 40, p[1] + (q[1] - p[1]) * j / 40, b)) { outside = true; break; } }
  if (outside) out.push('Footprint extends outside the marked backyard.');
  // Ground parts (e.g. Cloud Memory's totem bases and cabin) decide ground clashes; the whole
  // footprint, which includes anything overhead, decides tree-canopy clashes.
  const o = itemObjects.get(it.id), parts = o.parts || [o.rect];
  const rectHits = (r4, [cx, cz, r]) => { const a = it.rot * Math.PI / 180, dx = cx - it.u * S(), dz = cz - it.v * S(); const lx = dx * Math.cos(a) - dz * Math.sin(a), lz = dx * Math.sin(a) + dz * Math.cos(a); const [x0, x1, z0, z1] = r4; return Math.hypot(Math.max(x0 - lx, 0, lx - x1), Math.max(z0 - lz, 0, lz - z1)) < r; };
  const hitsCircle = c => rectHits(o.rect, c), partsHitCircle = c => parts.some(r4 => rectHits(r4, c));
  const partPolys = parts.map(([x0, x1, z0, z1]) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]].map(([x, z]) => toWorld(it, x, z)));
  const partsOverlap = poly => partPolys.some(pp => polysOverlap(pp, poly));
  const trees = state.trees.filter(t => hitsCircle([t.u * S(), t.v * S(), t.r * S()]));
  if (trees.length) out.push(`Overlaps canopy of ${trees.map(t => t.name).join(', ')}.`);
  const struct = [...context.filter(c => c.yard && partsOverlap(rectPoly(c.rect).map(px2m))).map(c => c.name), ...domes.filter(d => partsHitCircle([d.u * S(), d.v * S(), d.r * S()])).map(d => d.name)];
  if (struct.length) out.push(`Overlaps existing ${struct.join(', ')}.`);
  const others = items().filter(x => x.id !== it.id && itemObjects.has(x.id) && partsOverlap(footprintOf(x)));
  if (others.length) out.push(`Overlaps ${others.map(o => o.name).join(', ')}.`);
  return out;
}
function polysOverlap(a, b) { // separating axis test for convex polygons
  for (const poly of [a, b]) for (let i = 0; i < poly.length; i++) {
    const p = poly[i], q = poly[(i + 1) % poly.length], n = [q[1] - p[1], p[0] - q[0]];
    const proj = s => s.map(v => v[0] * n[0] + v[1] * n[1]), A = proj(a), B = proj(b);
    if (Math.max(...A) < Math.min(...B) || Math.max(...B) < Math.min(...A)) return false;
  }
  return true;
}
// Distances from each side of the selection to the boundary, along the piece's own axes.
function buildClearances() {
  clear(groups.overlay); dropLabels('clear');
  const it = items().find(i => i.id === selectedId); if (!it || !itemObjects.has(it.id) || !$('#layer-clearance').checked) return;
  const [x0, x1, z0, z1] = itemObjects.get(it.id).rect, b = boundaryM(), a = -it.rot * Math.PI / 180;
  const axes = { right: [Math.cos(a), -Math.sin(a)], front: [Math.sin(a), Math.cos(a)] };
  for (const [lx, lz, dir, name] of [[x1, (z0 + z1) / 2, axes.right, 1], [x0, (z0 + z1) / 2, axes.right.map(v => -v), 1], [(x0 + x1) / 2, z1, axes.front, 0], [(x0 + x1) / 2, z0, axes.front.map(v => -v), 0]]) {
    const o = toWorld(it, lx, lz);
    if (!inside(o[0], o[1], b)) continue;
    const t = rayToPolygon(o, dir, b); if (!isFinite(t)) continue;
    const e = [o[0] + dir[0] * t, o[1] + dir[1] * t];
    line([[o[0], .14, o[1]], [e[0], .14, e[1]]], '#5f8a45', groups.overlay, .9);
    const n = [-dir[1] * .3, dir[0] * .3]; line([[e[0] - n[0], .14, e[1] - n[1]], [e[0] + n[0], .14, e[1] + n[1]]], '#5f8a45', groups.overlay);
    label(`↔ ${lengthText(t)}`, [(o[0] + e[0]) / 2, .25, (o[1] + e[1]) / 2], 'clear', 'clear');
  }
}
function addItem(type) {
  const T = types[type], b = state.boundary;
  // Drop new pieces at the centre of the current view if it is inside the yard, else the yard centre.
  let [u, v] = b.reduce((a, p) => [a[0] + p[0] / b.length, a[1] + p[1] / b.length], [0, 0]);
  const t = controls.target; if (inside(t.x / S(), t.z / S(), b)) [u, v] = [t.x / S(), t.z / S()];
  const count = items().filter(i => i.type === type).length + 1;
  const it = { id: `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, type, name: `${T.short} ${count}`, u, v, rot: type === 'parallels' ? 180 : 0, params: defaults(type) };
  if (type === 'parallels' && $('#parallels-version')) { it.params.version = $('#parallels-version').value; it.params.bottom = parallelsBottom[it.params.version]; }
  items().push(it); selectedId = it.id; selectedTree = null; save(); buildItems(); buildTrees();
  message(`${it.name} added. Drag it to move; R rotates 15°.`);
}

// ---------- side panel ----------
function buildCatalogue() {
  const el = $('#catalogue'); el.replaceChildren();
  let last = '';
  for (const [key, T] of Object.entries(types)) {
    if (T.group !== last) { const g = document.createElement('div'); g.className = 'group'; g.textContent = T.group.toUpperCase(); el.append(g); last = T.group; }
    const btn = document.createElement('button'), b = document.createElement('b'), i = document.createElement('i');
    i.style.background = T.color; b.append(i, '＋ ' + T.label); btn.append(b); btn.title = T.note; btn.onclick = () => addItem(key); el.append(btn);
  }
  // Always-visible PARALLELS version menu, as in the ASC planner.
  const l = document.createElement('label'); l.className = 'version-menu'; l.textContent = 'PARALLELS version';
  const sel = document.createElement('select'); sel.id = 'parallels-version';
  for (const [value, text] of Object.entries(types.parallels.params.version.options)) sel.append(new Option(text, value));
  sel.onchange = () => {
    const pieces = items().filter(i => i.type === 'parallels');
    if (!pieces.length) { addItem('parallels'); setVersion(items().at(-1), sel.value); return; }
    // Applies to the selected PARALLELS, or to every PARALLELS in this option.
    const sel1 = pieces.find(i => i.id === selectedId);
    for (const it of sel1 ? [sel1] : pieces) setVersion(it, sel.value);
  };
  sel.value = types.parallels.params.version.value;
  l.append(sel); el.querySelector('.group').after(l);
}
function syncVersionMenu() {
  const m = $('#parallels-version'); if (!m) return;
  const pieces = items().filter(i => i.type === 'parallels'), it = pieces.find(i => i.id === selectedId) || pieces[0];
  m.value = it ? it.params.version : m.value;
}
function setVersion(it, value) {
  if (it.params.version === value) return;
  it.params.version = value; it.params.bottom = parallelsBottom[value]; save(); buildItems();
  message(`${it.name} switched to ${types.parallels.params.version.options[value]}.`);
}
const versionText = it => it.type === 'parallels' ? types.parallels.params.version.options[it.params.version].split(' · ')[0] : '';
function updatePlaced() {
  const el = $('#placed'); el.replaceChildren();
  if (!items().length) { const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'Nothing placed in this option yet.'; el.append(p); return; }
  for (const it of items()) {
    const b = document.createElement('button'); b.className = 'tree-row' + (it.id === selectedId ? ' active' : '');
    const w = warnings(it).length; b.textContent = `${it.name} · ${versionText(it) || types[it.type].label}${w ? '  ⚠' : ''}`;
    b.onclick = () => select(it.id, true); el.append(b);
  }
}
function field(parent, text, value, onChange, opts = {}) {
  const l = document.createElement('label'); l.textContent = text;
  const inp = document.createElement('input'); inp.type = opts.type || 'number';
  if (inp.type === 'checkbox') { inp.checked = value; inp.onchange = () => onChange(inp.checked); l.prepend(inp); }
  else { inp.value = value; if (opts.step) inp.step = opts.step; inp.onchange = () => onChange(inp.type === 'number' ? Number(inp.value) : inp.value, inp); l.append(inp); }
  parent.append(l); return inp;
}
function inspect() {
  const el = $('#selection'); el.replaceChildren();
  if (selectedTree) return inspectTree(el);
  const it = items().find(i => i.id === selectedId); if (!it) return;
  const T = types[it.type], f = factor(), step = units === 'imperial' ? .5 : .1;
  const ey = document.createElement('div'); ey.className = 'eyebrow'; ey.textContent = 'SELECTED · ' + T.label.toUpperCase(); el.append(ey);
  const h = document.createElement('h3'); h.textContent = it.name; el.append(h);
  field(el, 'Name', it.name, v => { it.name = v.trim() || it.name; save(); buildItems(); }, { type: 'text' });
  const origin = state.boundary[0];
  const posNum = (m, inp, apply) => { if (!Number.isFinite(m)) return; apply(m); save(); buildItems(); };
  field(el, `East of boundary corner 1 (${unit()})`, ((it.u - origin[0]) * S() * f).toFixed(2), (v, inp) => posNum(v / f, inp, m => it.u = origin[0] + m / S()), { step });
  field(el, `South of boundary corner 1 (${unit()})`, ((it.v - origin[1]) * S() * f).toFixed(2), (v, inp) => posNum(v / f, inp, m => it.v = origin[1] + m / S()), { step });
  field(el, 'Rotation (° clockwise)', it.rot, v => { if (Number.isFinite(v)) { it.rot = ((v % 360) + 360) % 360; save(); buildItems(); } }, { step: 5 });
  for (const [k, P] of Object.entries(T.params)) {
    if (P.bool) { field(el, P.label, it.params[k], v => { it.params[k] = v; save(); buildItems(); }, { type: 'checkbox' }); continue; }
    if (P.options) {
      const l = document.createElement('label'); l.textContent = P.label;
      const sel = document.createElement('select');
      for (const [value, text] of Object.entries(P.options)) sel.append(new Option(text, value));
      sel.value = it.params[k];
      sel.onchange = () => setVersion(it, sel.value);
      l.append(sel); el.append(l); continue;
    }
    field(el, `${P.label} (${P.length ? unit() : ''})`, (it.params[k] * (P.length ? f : 1)).toFixed(2), (v, inp) => {
      const m = v / (P.length ? f : 1);
      if (!Number.isFinite(m) || m < P.min || m > P.max) { inp.value = (it.params[k] * (P.length ? f : 1)).toFixed(2); message(`${P.label} must be between ${lengthText(P.min)} and ${lengthText(P.max)}.`); return; }
      it.params[k] = m; save(); buildItems();
    }, { step });
  }
  if (it.type === 'block') field(el, 'Colour', colorOf(it), v => { it.color = v; save(); buildItems(); }, { type: 'color' });
  const o = itemObjects.get(it.id), [x0, x1, z0, z1] = o.rect;
  const sum = document.createElement('div'); sum.className = 'art-summary';
  sum.textContent = `Footprint ${lengthText(x1 - x0)} × ${lengthText(z1 - z0)} (${areaText((x1 - x0) * (z1 - z0))}) · ${lengthText(o.height)} high · ${it.type === 'parallels' ? `${types.parallels.params.version.options[it.params.version]} · mirror wall faces ${facing(it)}, lasers stand on that side` : `faces ${facing(it)}`}. ${T.note}`;
  el.append(sum);
  const warn = warnings(it);
  const w = document.createElement('p'); w.className = warn.length ? 'warning' : 'ok'; w.textContent = warn.length ? '⚠ ' + warn.join(' ') : 'Clear of the boundary, trees, structures and other pieces.'; el.append(w);
  const row = document.createElement('div'); row.className = 'row-buttons';
  for (const [text, fn] of [['⟲ 15°', () => rotate(-15)], ['⟳ 15°', () => rotate(15)], ['Duplicate', duplicate], ['Focus', () => focusItem(it)], ['Remove', remove]]) { const b = document.createElement('button'); b.textContent = text; b.onclick = fn; row.append(b); }
  el.append(row);
}
function facing(it) { const d = ((it.rot % 360) + 360) % 360; return ['south (image bottom)', 'west', 'north (image top)', 'east'][Math.round(d / 90) % 4]; }
function inspectTree(el) {
  const t = state.trees.find(x => x.id === selectedTree); if (!t) return;
  const f = factor(), step = units === 'imperial' ? .5 : .1;
  const h = document.createElement('h3'); h.textContent = t.name + ' · estimated'; el.append(h);
  field(el, `Canopy diameter (${unit()})`, (t.r * 2 * S() * f).toFixed(2), v => { if (v > 0) { t.r = v / f / S() / 2; save(); buildTrees(); updateMetrics(); buildItems(); } }, { step });
  field(el, `Height (${unit()})`, (t.height * f).toFixed(2), v => { if (v > 0) { t.height = v / f; save(); buildTrees(); } }, { step });
  const p = document.createElement('p'); p.className = 'hint'; p.textContent = 'Drag the tree in top view to re-centre it. Canopy is a planning allowance, not the trunk.'; el.append(p);
  const row = document.createElement('div'); row.className = 'row-buttons';
  const del = document.createElement('button'); del.textContent = 'Remove tree'; del.onclick = () => { state.trees = state.trees.filter(x => x !== t); selectedTree = null; save(); buildTrees(); updateTreeList(); updateMetrics(); inspect(); }; row.append(del);
  el.append(row);
}
function updateTreeList() {
  const el = $('#tree-sizes'); el.replaceChildren();
  for (const t of state.trees) { const b = document.createElement('button'); b.className = 'tree-row' + (t.id === selectedTree ? ' active' : ''); b.textContent = `${t.name} · ${lengthText(t.r * 2 * S())} canopy · ${lengthText(t.height)} high`; b.onclick = () => { selectedTree = t.id; selectedId = null; buildTrees(); buildItems(); updateTreeList(); }; el.append(b); }
}
function updateScenarios() {
  const s = $('#scenario'); s.replaceChildren();
  state.scenarios.forEach((sc, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${sc.name} · ${sc.items.length} piece${sc.items.length === 1 ? '' : 's'}`; s.append(o); });
  s.value = state.active; $('#scenario-delete').disabled = state.scenarios.length < 2;
}
function select(id, focus = false) {
  selectedId = id; selectedTree = null; buildItems(); buildTrees(); updateTreeList();
  if (focus) { const it = items().find(i => i.id === id); if (it && view === 'perspective') focusItem(it); }
}
function rotate(deg) { const it = items().find(i => i.id === selectedId); if (!it) return; it.rot = (((it.rot + deg) % 360) + 360) % 360; save(); buildItems(); }
function duplicate() { const it = items().find(i => i.id === selectedId); if (!it) return; const c = structuredClone(it); c.id = `item-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`; c.name = it.name + ' copy'; c.u += 2 / S(); c.v += 2 / S(); items().push(c); selectedId = c.id; save(); buildItems(); }
function remove() { const i = items().findIndex(x => x.id === selectedId); if (i < 0) return; items().splice(i, 1); selectedId = null; save(); buildItems(); updateScenarios(); }
function message(s) { $('#message').textContent = s; }

// ---------- measuring ----------
function buildMeasures() {
  clear(groups.measures); dropLabels('measures');
  const list = $('#measures'); list.replaceChildren();
  scenario().measures.forEach((m, i) => {
    const a = new THREE.Vector3(m.a[0] * S(), m.a[1], m.a[2] * S()), b = new THREE.Vector3(m.b[0] * S(), m.b[1], m.b[2] * S());
    drawMeasure(a, b, groups.measures, `${i + 1}`);
    const row = document.createElement('div'); row.className = 'measure-row';
    const t = document.createElement('span'); t.textContent = `#${i + 1} · ${measureText(a, b)}`;
    const x = document.createElement('button'); x.textContent = 'Remove'; x.onclick = () => { scenario().measures.splice(i, 1); save(); buildMeasures(); };
    row.append(t, x); list.append(row);
  });
}
function measureText(a, b) {
  const d = a.distanceTo(b), dy = Math.abs(a.y - b.y), dh = Math.hypot(a.x - b.x, a.z - b.z);
  return dy > .05 && dh > .05 ? `${lengthText(d)} (plan ${lengthText(dh)} · rise ${lengthText(dy)})` : lengthText(d);
}
function drawMeasure(a, b, parent, tag) {
  const lift = new THREE.Vector3(0, .16, 0), p = a.clone().add(lift), q = b.clone().add(lift);
  // Screen-space fat line so measurements read at any zoom.
  const geo = new LineGeometry(); geo.setPositions([...p.toArray(), ...q.toArray()]);
  const mat = tmp(new LineMaterial({ color: '#d2552d', linewidth: 3, depthTest: false, transparent: true }));
  mat.resolution.set(host.clientWidth, host.clientHeight); fatMaterials.add(mat);
  const fat = new Line2(geo, mat); fat.renderOrder = 6; parent.add(fat);
  for (const e of [p, q]) { const dot = new THREE.Mesh(new THREE.SphereGeometry(.22, 12, 8), tmp(new THREE.MeshBasicMaterial({ color: '#d2552d', depthTest: false, transparent: true }))); dot.position.copy(e); dot.renderOrder = 7; parent.add(dot); }
  return label(`${tag ? '#' + tag + ' · ' : ''}${measureText(a, b)}`, p.clone().lerp(q, .5).add(new THREE.Vector3(0, .25, 0)).toArray(), 'measure', parent === groups.measures ? 'measures' : 'preview');
}
const previewGroup = new THREE.Group(); scene.add(previewGroup);
const fatMaterials = new Set();
function setMeasuring(on) {
  measuring = on; pending = null; clear(previewGroup); dropLabels('preview');
  $('#measure-toggle').classList.toggle('active', on); $('#measure-toggle').textContent = on ? 'Measuring · click two points (Esc to stop)' : 'Measure distance';
  host.classList.toggle('measuring', on);
  if (on) { setBoundaryEdit(false); message('Click the first point. Alt places freely, Shift locks to an axis.'); } else message('Click an installation to select · Drag it to move · Drag empty space to orbit');
}
function snapCandidates() {
  const c = [];
  for (const it of items()) { if (!itemObjects.has(it.id)) continue; const fp = footprintOf(it), h = itemObjects.get(it.id).height; fp.forEach((p, i) => { const q = fp[(i + 1) % 4]; c.push([p[0], 0, p[1]], [(p[0] + q[0]) / 2, 0, (p[1] + q[1]) / 2]); if (view !== 'perspective' && view !== 'top') c.push([p[0], h, p[1]]); }); c.push([it.u * S(), 0, it.v * S()]); }
  boundaryM().forEach(([x, z]) => c.push([x, 0, z]));
  state.trees.forEach(t => c.push([t.u * S(), 0, t.v * S()]));
  return c.map(p => new THREE.Vector3(...p));
}
function measurePoint(e) {
  const hit = pickPlane(e, measurePlane()); if (!hit) return null;
  if (!e.altKey) {
    const r = canvas.getBoundingClientRect(); let best = null, bd = 14;
    for (const c of snapCandidates()) { const s = c.clone().project(camera), sx = (s.x + 1) / 2 * r.width, sy = (1 - s.y) / 2 * r.height, d = Math.hypot(sx - (e.clientX - r.left), sy - (e.clientY - r.top)); if (d < bd && s.z < 1) { bd = d; best = c; } }
    if (best) { hit.copy(best); flattenToPlane(hit); }
  }
  if (e.shiftKey && pending) {
    const d = hit.clone().sub(pending), ax = Math.abs(d.x), ay = Math.abs(d.y), az = Math.abs(d.z), m = Math.max(ax, ay, az);
    if (m !== ax) hit.x = pending.x; if (m !== ay) hit.y = pending.y; if (m !== az) hit.z = pending.z;
  }
  return hit;
}
function measurePlane() {
  const t = controls.target;
  if (view === 'front' || view === 'back') return new THREE.Plane(new THREE.Vector3(0, 0, 1), -t.z);
  if (view === 'left' || view === 'right') return new THREE.Plane(new THREE.Vector3(1, 0, 0), -t.x);
  return new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
}
function flattenToPlane(p) { const t = controls.target; if (view === 'front' || view === 'back') p.z = t.z; else if (view === 'left' || view === 'right') p.x = t.x; else p.y = 0; }

// ---------- picking and dragging ----------
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function setRay(e) { const r = canvas.getBoundingClientRect(); ndc.set((e.clientX - r.left) / r.width * 2 - 1, -(e.clientY - r.top) / r.height * 2 + 1); ray.setFromCamera(ndc, camera); }
function pickPlane(e, plane) { setRay(e); const p = new THREE.Vector3(); return ray.ray.intersectPlane(plane, p) ? p : null; }
function visible(o) { while (o) { if (!o.visible) return false; o = o.parent; } return true; }
function pickObject(e) {
  setRay(e);
  // Priority: boundary handles, then installations (even under a canopy), then trees.
  const layers = [editingBoundary ? groups.handles.children : [], [], []];
  groups.items.traverse(n => { if (n.isMesh || n.isInstancedMesh) layers[1].push(n); });
  groups.trees.traverse(n => { if (n.isMesh) layers[2].push(n); });
  for (const targets of layers) { const hit = ray.intersectObjects(targets.filter(visible), false)[0]; if (hit) return hit.object.userData; }
  return null;
}
let drag = null, down = null;
function onPointerDown(e) {
  if (e.button !== 0) return;
  down = { x: e.clientX, y: e.clientY };
  if (measuring) return; // clicks handled on pointerup so orbiting still works
  const hit = pickObject(e); if (!hit) return;
  let plane;
  if (view === 'perspective' || view === 'top') plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  else plane = measurePlane();
  const start = pickPlane(e, plane); if (!start) return;
  if (hit.handle !== undefined) drag = { kind: 'handle', index: hit.handle, plane, start, orig: [...state.boundary[hit.handle]] };
  else if (hit.item) { const it = items().find(i => i.id === hit.item); if (!it) return; if (selectedId !== it.id) select(it.id); drag = { kind: 'item', it, plane, start, orig: [it.u, it.v] }; }
  else if (hit.tree && view === 'top') { const t = state.trees.find(x => x.id === hit.tree); drag = { kind: 'tree', t, plane, start, orig: [t.u, t.v] }; }
  else return;
  controls.enabled = false; canvas.setPointerCapture(e.pointerId); host.classList.add('dragging'); drag.moved = false;
}
const snap = v => { if (!$('#snap')?.checked) return v; const s = units === 'imperial' ? .3048 / 2 : .25; return Math.round(v / s) * s; };
canvas.addEventListener('pointermove', e => {
  if (drag) {
    const p = pickPlane(e, drag.plane); if (!p) return;
    let dx = p.x - drag.start.x, dz = p.z - drag.start.z;
    if (view === 'front' || view === 'back') dz = 0; if (view === 'left' || view === 'right') dx = 0;
    if (Math.hypot(dx, dz) > .02) drag.moved = true;
    if (drag.kind === 'item') { drag.it.u = drag.orig[0] + snap(dx) / S(); drag.it.v = drag.orig[1] + snap(dz) / S(); const o = itemObjects.get(drag.it.id); o.root.position.set(drag.it.u * S(), 0, drag.it.v * S()); dropLabels('clear'); clear(groups.overlay); moveLabelsFor(drag.it); }
    else if (drag.kind === 'tree') { drag.t.u = drag.orig[0] + dx / S(); drag.t.v = drag.orig[1] + dz / S(); buildTrees(); applySection(); }
    else { state.boundary[drag.index] = [drag.orig[0] + dx / S(), drag.orig[1] + dz / S()]; buildBoundary(); }
    return;
  }
  if (measuring && pending) {
    const p = measurePoint(e); clear(previewGroup); dropLabels('preview');
    if (p) drawMeasure(pending, p, previewGroup);
  }
});
function moveLabelsFor(it) {
  // Cheap live update while dragging: shift this item's labels by its displacement.
  const o = itemObjects.get(it.id), [x0, x1, z0, z1] = o.rect, mine = labels.filter(l => l.layer === 'items' && l.owner === it.id);
  if (mine[0]) { const [x, z] = toWorld(it, (x0 + x1) / 2, (z0 + z1) / 2); mine[0].p.set(x, o.height + .6, z); }
  if (mine[1]) { const [x, z] = toWorld(it, (x0 + x1) / 2, z1 + 1.1); mine[1].p.set(x, .2, z); }
}
canvas.addEventListener('pointerup', e => {
  const click = down && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5; down = null;
  if (drag) {
    const d = drag; drag = null; controls.enabled = true; host.classList.remove('dragging');
    if (d.kind === 'item') { save(); buildItems(); if (d.moved) message(`${d.it.name} moved. ${warnings(d.it)[0] || 'Clear of obstacles.'}`); }
    else if (d.kind === 'tree') { save(); buildTrees(); updateMetrics(); buildItems(); }
    else if (d.moved) { save(); buildBoundary(); buildItems(); }
    return;
  }
  if (!click) return;
  if (measuring) {
    const p = measurePoint(e); if (!p) return;
    if (!pending) { pending = p; message('Click the second point.'); return; }
    scenario().measures.push({ a: [pending.x / S(), pending.y, pending.z / S()], b: [p.x / S(), p.y, p.z / S()] });
    pending = null; clear(previewGroup); dropLabels('preview'); save(); buildMeasures();
    const last = scenario().measures.at(-1); message(`Measured ${measureText(new THREE.Vector3(last.a[0] * S(), last.a[1], last.a[2] * S()), p)}. Click to start another.`);
    return;
  }
  const hit = pickObject(e);
  if (hit?.tree) { selectedTree = hit.tree; selectedId = null; buildTrees(); buildItems(); updateTreeList(); return; }
  if (!hit?.item && (selectedId || selectedTree)) { selectedId = null; selectedTree = null; buildItems(); buildTrees(); updateTreeList(); }
});

// ---------- cameras ----------
function siteBox() { const b = boundaryM(), xs = b.map(p => p[0]), zs = b.map(p => p[1]); return { cx: (Math.min(...xs) + Math.max(...xs)) / 2, cz: (Math.min(...zs) + Math.max(...zs)) / 2, w: Math.max(...xs) - Math.min(...xs), d: Math.max(...zs) - Math.min(...zs) }; }
const viewNames = { perspective: 'PERSPECTIVE', top: 'TOP · PLAN', front: 'FRONT · FROM IMAGE BOTTOM, LOOKING NORTH', back: 'BACK · FROM IMAGE TOP, LOOKING SOUTH', left: 'LEFT · FROM THE BUILDING, LOOKING EAST', right: 'RIGHT · FROM THE EAST, LOOKING WEST' };
function setView(name, keepTarget = false) {
  view = name; const { cx, cz, w, d } = siteBox(), far = 300;
  document.querySelectorAll('#views button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  $('#view-pill').textContent = viewNames[name];
  perspControls.enabled = name === 'perspective'; orthoControls.enabled = name !== 'perspective';
  if (name === 'perspective') {
    camera = persp; controls = perspControls;
    if (!keepTarget) fitPerspective();
  } else {
    camera = ortho; controls = orthoControls; ortho.zoom = 1;
    orthoFit = { top: { H: w * 1.15, V: d * 1.06 }, front: { H: w * 1.5, V: 16 }, back: { H: w * 1.5, V: 16 }, left: { H: d * 1.15, V: 16 }, right: { H: d * 1.15, V: 16 } }[name];
    resize();
    // Elevations: put the ground line a little above the bottom edge of the view.
    const fh = ortho.top - ortho.bottom, y = name === 'top' ? 0 : fh / 2 - fh * .25;
    const pos = { top: [cx, far, cz + .001], front: [cx, y, cz + far], back: [cx, y, cz - far], left: [cx - far, y, cz], right: [cx + far, y, cz] }[name];
    controls.target.set(cx, y, cz); ortho.position.set(...pos); ortho.up.set(0, 1, 0);
  }
  resize(); controls.update();
  $('#compass').textContent = { perspective: 'N ↑ on plan', top: 'N ↑', front: 'W ← → E', back: 'E ← → W', left: 'N ← → S', right: 'S ← → N' }[name];
  // Fade canopies in elevations so pieces behind them stay readable.
  treeMats.forEach(m => m.opacity = name === 'perspective' ? .92 : name === 'top' ? .5 : .55);
  applySection();
  if (measuring) { pending = null; clear(previewGroup); dropLabels('preview'); }
}
// Elevations work as a section: anything between the camera and the backyard is hidden.
function inFront(x, z) {
  const b = boundaryM(), xs = b.map(p => p[0]), zs = b.map(p => p[1]), m = 1;
  return { front: z > Math.max(...zs) + m, back: z < Math.min(...zs) - m, left: x < Math.min(...xs) - m, right: x > Math.max(...xs) + m }[view] || false;
}
function applySection() {
  for (const g of [groups.context, groups.trees]) for (const o of g.children) {
    const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3());
    o.visible = !inFront(c.x, c.z);
  }
}
// Frame the backyard from the open building side (west), looking east, so the long
// north–south axis runs across the screen. Distance fits both screen axes.
function fitPerspective() {
  resize();
  const { cx, cz, w, d } = siteBox(), aspect = Math.max(host.clientWidth / Math.max(host.clientHeight, 1), .3);
  const vHalf = THREE.MathUtils.degToRad(persp.fov / 2), hHalf = Math.atan(Math.tan(vHalf) * aspect);
  const elev = THREE.MathUtils.degToRad(48);
  // Seen from the west the yard's depth (w) is foreshortened by sin(elevation).
  const dist = Math.max((d / 2 * 1.1) / Math.tan(hHalf), (w * Math.sin(elev) / 2 + w * .25 + 6) / Math.tan(vHalf)) * 1.08;
  const dir = new THREE.Vector3(-Math.cos(elev) * .94, Math.sin(elev), Math.cos(elev) * .34).normalize();
  controls.target.set(cx + 1, 1.5, cz); persp.position.copy(controls.target).addScaledVector(dir, dist); controls.update();
}
function focusItem(it) {
  setView('perspective', true);
  const o = itemObjects.get(it.id), x = it.u * S(), z = it.v * S(), r = Math.max(o.rect[1] - o.rect[0], o.rect[3] - o.rect[2], o.height);
  // Approach from the building side, where the yard is open, slightly from the south.
  controls.target.set(x, o.height / 3, z); persp.position.set(x - r * 2.3, o.height + r * 1.8, z + r * 1.4); controls.update();
}
let orthoFit = { H: 80, V: 60 };
function resize() {
  const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h); const aspect = w / h;
  persp.aspect = aspect; persp.updateProjectionMatrix();
  // Fit the required horizontal (H) and vertical (V) coverage in metres.
  const fh = Math.max(orthoFit.V, orthoFit.H / aspect);
  ortho.top = fh / 2; ortho.bottom = -fh / 2; ortho.left = -fh * aspect / 2; ortho.right = fh * aspect / 2;
  ortho.updateProjectionMatrix();
  for (const m of fatMaterials) m.resolution.set(w, h);
}
new ResizeObserver(resize).observe(host);

// ---------- boundary editing ----------
function setBoundaryEdit(on) {
  editingBoundary = on; groups.handles.visible = on; $('#boundary-edit').classList.toggle('active', on);
  $('#boundary-edit').textContent = on ? 'Done editing boundary' : 'Edit boundary corners';
  if (on) { if (measuring) setMeasuring(false); if (view !== 'top') setView('top'); message('Drag the orange corners to match the real lot line.'); }
}

// ---------- wiring ----------
document.querySelectorAll('#views button').forEach(b => b.onclick = () => setView(b.dataset.view));
$('#fit').onclick = () => setView(view);
$('#units').value = units;
$('#units').onchange = e => { units = e.target.value; store.set('site-display-units', units); refreshAll(); };
for (const [id, g] of [['layer-context', 'context'], ['layer-trees', 'trees'], ['layer-canopy', 'canopy'], ['layer-boundary', 'boundary'], ['layer-grid', 'grid']]) $('#' + id).onchange = e => { groups[g].visible = e.target.checked; };
$('#layer-satellite').onchange = () => { buildGround(); buildContext(); applySection(); };
$('#layer-clearance').onchange = () => buildClearances();
$('#measure-toggle').onclick = () => setMeasuring(!measuring);
$('#measure-clear').onclick = () => { scenario().measures = []; save(); buildMeasures(); };
$('#boundary-edit').onclick = () => setBoundaryEdit(!editingBoundary);
$('#boundary-reset').onclick = () => { if (!confirm('Reset the backyard boundary to the traced outline?')) return; state.boundary = structuredClone(defaultBoundary); save(); buildBoundary(); buildItems(); };
$('#scenario').onchange = e => { state.active = Number(e.target.value); selectedId = null; save(); buildItems(); buildMeasures(); updateScenarios(); };
$('#scenario-new').onclick = () => { const c = structuredClone(scenario()); c.name = `Option ${String.fromCharCode(65 + state.scenarios.length % 26)}`; state.scenarios.push(c); state.active = state.scenarios.length - 1; save(); updateScenarios(); buildItems(); buildMeasures(); message(`${c.name} created as a copy. Rearrange it without changing the original.`); };
$('#scenario-rename').onclick = () => { const n = prompt('Name this option', scenario().name); if (n?.trim()) { scenario().name = n.trim(); save(); updateScenarios(); } };
$('#scenario-delete').onclick = () => { if (state.scenarios.length < 2 || !confirm(`Delete ${scenario().name}?`)) return; state.scenarios.splice(state.active, 1); state.active = Math.max(0, state.active - 1); selectedId = null; save(); updateScenarios(); buildItems(); buildMeasures(); };
$('#scale').onchange = e => { const v = Number(e.target.value); if (!(v > .02 && v < 1)) { e.target.value = S().toFixed(4); return; } state.scale = v; save(); refreshAll(); };
$('#scale-reset').onclick = () => { state.scale = defaultScale; save(); refreshAll(); $('#scale-status').textContent = 'Scale reset to the screenshot estimate.'; };
$('#calibrate').onclick = () => {
  const m = scenario().measures.at(-1), real = Number($('#calibrate-length').value) / factor();
  if (!m) return $('#scale-status').textContent = 'Measure a known distance first.';
  if (!(real > 0)) return $('#scale-status').textContent = 'Enter the real length of the last measurement.';
  if (Math.abs(m.a[1] - m.b[1]) > .05) return $('#scale-status').textContent = 'Use a plan (ground) measurement to calibrate; heights do not depend on the image scale.';
  const px = Math.hypot(m.a[0] - m.b[0], m.a[2] - m.b[2]); if (px < 3) return $('#scale-status').textContent = 'That measurement is too short to calibrate from.';
  const old = S(); state.scale = real / px; save(); refreshAll();
  $('#scale-status').textContent = `Rescaled from ${old.toFixed(4)} to ${S().toFixed(4)} m per pixel (${((S() / old - 1) * 100).toFixed(1)}%). Everything placed keeps its real size.`;
};
$('#export').onclick = () => {
  const data = { schemaVersion: 1, note: 'MAD Arts backyard layout. Positions in image pixels, sizes in metres. Screenshot-derived; not a survey.', displayUnits: units, ...state };
  const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = url; a.download = 'museum-backyard-layout.json'; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('#import').onclick = () => $('#file').click();
$('#file').onchange = async e => {
  try { const v = migrate(JSON.parse(await e.target.files[0].text())); if (!validState(v)) throw Error(); state = { scale: v.scale, boundary: v.boundary, trees: v.trees, scenarios: v.scenarios, active: Math.min(v.active, v.scenarios.length - 1), southFacing: true, asc5x3: true, cloudMemory: true }; selectedId = selectedTree = null; save(); refreshAll(); message('Layout imported.'); }
  catch { message('Could not import: use a layout JSON exported from this planner.'); }
  e.target.value = '';
};
$('#reset').onclick = () => { if (!confirm('Reset scale, boundary, trees and every option? Export first to keep your work.')) return; state = freshState(); selectedId = selectedTree = null; save(); refreshAll(); setView('perspective'); };
$('#snapshot').onclick = () => {
  renderer.render(scene, camera);
  const a = document.createElement('a'); a.href = canvas.toDataURL('image/png'); a.download = `backyard-${scenario().name.replace(/\W+/g, '-').toLowerCase()}-${view}.png`; a.click();
};
addEventListener('keydown', e => {
  if (e.target.closest?.('input,select,textarea')) return;
  const views = ['perspective', 'top', 'front', 'back', 'left', 'right'];
  if (/^[1-6]$/.test(e.key)) return setView(views[Number(e.key) - 1]);
  if (e.key === 'm' || e.key === 'M') return setMeasuring(!measuring);
  if (e.key === 'Escape') { if (measuring) setMeasuring(false); if (editingBoundary) setBoundaryEdit(false); return; }
  const it = items().find(i => i.id === selectedId); if (!it) return;
  if (e.key === 'r' || e.key === 'R') { rotate(e.shiftKey ? -15 : 15); e.preventDefault(); }
  else if (e.key === 'Delete' || e.key === 'Backspace') { remove(); e.preventDefault(); }
  else if (e.key.startsWith('Arrow')) {
    const step = (units === 'imperial' ? (e.shiftKey ? .3048 : .0762) : (e.shiftKey ? 1 : .1)) / S();
    if (e.key === 'ArrowLeft') it.u -= step; if (e.key === 'ArrowRight') it.u += step; if (e.key === 'ArrowUp') it.v -= step; if (e.key === 'ArrowDown') it.v += step;
    save(); buildItems(); e.preventDefault();
  }
});

function refreshAll() {
  dropLabels('items'); dropLabels('clear');
  buildGround(); buildContext(); buildTrees(); buildBoundary(); buildItems(); buildMeasures(); updateTreeList(); updateScenarios(); applySection();
  $('#unit-badge').textContent = units === 'imperial' ? 'DIMENSIONS IN FEET' : 'DIMENSIONS IN METRES';
  $('#calibrate-unit').textContent = unit();
}
function renderOnce() { renderer.render(scene, camera); }

// Snap toggle lives with the catalogue.
const snapLabel = document.createElement('label'); snapLabel.innerHTML = '<input type="checkbox" id="snap" checked>Snap moves to ½ ft / 0.25 m';
$('#catalogue').after(snapLabel);
buildCatalogue(); refreshAll(); setView('perspective');
if (!items().length && state.scenarios.length === 1 && !store.get(STORE + '-seeded')) {
  // First visit: start Option A with the long PARALLELS wall so there is something to move.
  store.set(STORE + '-seeded', '1'); addItem('cloud-memory'); Object.assign(items()[0], { u: 521, v: 258, name: 'Cloud Memory' }); selectedId = null; save(); buildItems();
}

const tmpV = new THREE.Vector3();
renderer.setAnimationLoop(() => {
  controls.update();
  const show = $('#layer-dims').checked, w = host.clientWidth, h = host.clientHeight;
  for (const l of labels) {
    const plan = view === 'perspective' || view === 'top';
    const layerOn = show && (l.layer !== 'boundary' || (groups.boundary.visible && plan)) && (l.layer !== 'ctx' || (groups.context.visible && $('#layer-names').checked && plan)) && (l.layer !== 'clear' || plan);
    tmpV.copy(l.p).project(camera);
    const on = layerOn && tmpV.z < 1 && tmpV.z > -1 && Math.abs(tmpV.x) < 1.1 && Math.abs(tmpV.y) < 1.1;
    l.el.style.display = on ? 'block' : 'none';
    if (on) { l.el.style.left = `${(tmpV.x + 1) / 2 * w}px`; l.el.style.top = `${(1 - tmpV.y) / 2 * h}px`; }
  }
  renderer.render(scene, camera);
});
