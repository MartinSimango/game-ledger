/** Mesh builders for the 3D board. Board units: one hex is 50 across corners (HEX_SIZE). */
import * as THREE from 'three';
import { HEX_SIZE } from '../board/geometry';
import type { HarborKind, Terrain } from '../types';
import { pips, TERRAIN_STYLE } from '../ui/theme';

/** Height of a land tile's top face. */
export const TILE_TOP = HEX_SIZE * 0.18;
const BEACH_TOP = TILE_TOP * 0.55;

const mat = (color: THREE.ColorRepresentation, extra: THREE.MeshStandardMaterialParameters = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, flatShading: true, ...extra });

const shared = {
  tile: new THREE.CylinderGeometry(HEX_SIZE * 0.975, HEX_SIZE * 0.975, TILE_TOP, 6),
  beach: new THREE.CylinderGeometry(HEX_SIZE * 1.12, HEX_SIZE * 1.16, BEACH_TOP, 6),
  token: new THREE.CylinderGeometry(HEX_SIZE * 0.36, HEX_SIZE * 0.36, 2.4, 40),
  tokenFace: new THREE.PlaneGeometry(HEX_SIZE * 0.72, HEX_SIZE * 0.72),
  marker: new THREE.SphereGeometry(3.4, 12, 8),
};
const sandMat = mat('#e6d3a3');
const tokenSideMat = mat('#d8c8a4');
const unsetMat = mat('#efe5cc', { transparent: true, opacity: 0.55 });

/** Tile materials, so every tile of a terrain shares one. */
const tileMats = new Map<string, THREE.MeshStandardMaterial>();
export function tileMaterial(terrain: Terrain | null): THREE.Material {
  if (!terrain) return unsetMat;
  let m = tileMats.get(terrain);
  if (!m) {
    m = mat(TERRAIN_STYLE[terrain].fill);
    tileMats.set(terrain, m);
  }
  return m;
}

export function tileMesh(terrain: Terrain | null): THREE.Mesh {
  const m = new THREE.Mesh(shared.tile, tileMaterial(terrain));
  m.position.y = TILE_TOP / 2;
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

export function beachMesh(): THREE.Mesh {
  const m = new THREE.Mesh(shared.beach, sandMat);
  m.position.y = BEACH_TOP / 2;
  m.receiveShadow = true;
  return m;
}

const haloMat = new THREE.MeshBasicMaterial({ color: '#ffd76a' });
const haloGeos = new Map<number, THREE.TorusGeometry>();

/** A gold ring around something that's part of this roll: a number token or a collecting piece. */
function halo(radius: number, y: number): THREE.Mesh {
  let geo = haloGeos.get(radius);
  if (!geo) haloGeos.set(radius, (geo = new THREE.TorusGeometry(radius, 1.6, 8, 32)));
  const m = new THREE.Mesh(geo, haloMat);
  m.rotation.x = -Math.PI / 2;
  m.position.y = y;
  return m;
}

// ── Number tokens ──────────────────────────────────────────────────────────

export type TokenLook = 'plain' | 'rolled' | 'best';
const tokenTextures = new Map<string, THREE.Texture>();

function tokenTexture(n: number, look: TokenLook): THREE.Texture {
  const key = `${n}:${look}`;
  const cached = tokenTextures.get(key);
  if (cached) return cached;
  const size = 256;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(size / 2, size / 2, size / 2 - 6, 0, Math.PI * 2);
  g.fillStyle = look === 'rolled' ? '#ffd76a' : '#f7ecd3';
  g.fill();
  g.lineWidth = look === 'best' ? 18 : 6;
  g.strokeStyle = look === 'best' ? '#e0b45c' : '#b9a27a';
  g.stroke();
  const hot = n === 6 || n === 8;
  g.fillStyle = hot ? '#c63d27' : '#2a1f15';
  g.font = `800 ${n >= 10 ? 112 : 124}px Fraunces, Georgia, serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), size / 2, size / 2 - 14);
  const dots = pips(n);
  for (let i = 0; i < dots; i++) {
    g.beginPath();
    g.arc(size / 2 + (i - (dots - 1) / 2) * 20, size / 2 + 62, 6.5, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  tokenTextures.set(key, t);
  return t;
}

const faceMats = new Map<string, THREE.Material>();
function tokenFaceMaterial(n: number, look: TokenLook): THREE.Material {
  const key = `${n}:${look}`;
  let m = faceMats.get(key);
  if (!m) faceMats.set(key, (m = new THREE.MeshStandardMaterial({ map: tokenTexture(n, look), transparent: true, roughness: 0.7 })));
  return m;
}

/** A number token: a disc on the tile with a face that turns to stay readable (see `faceCamera`). */
export function tokenMesh(n: number, look: TokenLook): THREE.Group {
  const group = new THREE.Group();
  const disc = new THREE.Mesh(shared.token, tokenSideMat);
  disc.position.y = TILE_TOP + 1.2;
  disc.castShadow = true;
  const face = new THREE.Mesh(shared.tokenFace, tokenFaceMaterial(n, look));
  face.rotation.x = -Math.PI / 2;
  face.position.y = TILE_TOP + 2.5;
  face.userData.faceCamera = true;
  group.add(disc, face);
  if (look === 'rolled') group.add(halo(HEX_SIZE * 0.4, TILE_TOP + 1.5));
  return group;
}

// ── Terrain props ──────────────────────────────────────────────────────────

const propMats = {
  tree: mat('#2c5a2a'),
  trunk: mat('#5b3a20'),
  brick: mat('#8e3f25'),
  sheep: mat('#f4f1e8'),
  sheepHead: mat('#2a1f15'),
  wheat: mat('#d9a53a'),
  ore: mat('#6b7179'),
  dune: mat('#d8c08a'),
};
const propGeo = {
  tree: new THREE.ConeGeometry(5, 13, 7),
  trunk: new THREE.CylinderGeometry(1, 1.2, 3, 5),
  brick: new THREE.BoxGeometry(6.5, 3.6, 4),
  sheep: new THREE.SphereGeometry(3.4, 8, 6),
  sheepHead: new THREE.SphereGeometry(1.5, 6, 5),
  wheat: new THREE.CylinderGeometry(1.4, 2.3, 9, 6),
  ore: new THREE.DodecahedronGeometry(4.4),
  dune: new THREE.SphereGeometry(13, 14, 8),
};

function prop(terrain: Terrain, seed: number): THREE.Object3D {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, s = 1) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.scale.setScalar(s);
    mesh.castShadow = true;
    g.add(mesh);
  };
  const s = 0.85 + ((seed * 37) % 30) / 100;
  switch (terrain) {
    case 'wood':
      add(propGeo.trunk, propMats.trunk, 0, 1.5, 0, s);
      add(propGeo.tree, propMats.tree, 0, 3 + 6.5 * s, 0, s);
      break;
    case 'brick':
      add(propGeo.brick, propMats.brick, 0, 1.8, 0);
      add(propGeo.brick, propMats.brick, 1.5, 5.4, 0.5, 0.95);
      break;
    case 'sheep':
      add(propGeo.sheep, propMats.sheep, 0, 3.2, 0, s);
      add(propGeo.sheepHead, propMats.sheepHead, 3.2 * s, 4 * s, 0);
      break;
    case 'wheat':
      add(propGeo.wheat, propMats.wheat, -2, 4.5, 0);
      add(propGeo.wheat, propMats.wheat, 2, 4.5, 1, 0.9);
      add(propGeo.wheat, propMats.wheat, 0, 4.5, -2, 1.05);
      break;
    case 'ore':
      add(propGeo.ore, propMats.ore, 0, 3, 0, s);
      add(propGeo.ore, propMats.ore, 4, 2, 2, 0.6);
      break;
    case 'desert': {
      const dune = new THREE.Mesh(propGeo.dune, propMats.dune);
      dune.scale.set(1, 0.22, 0.7);
      dune.receiveShadow = true;
      g.add(dune);
      break;
    }
  }
  g.rotation.y = seed;
  return g;
}

/** A few props around the edge of a tile, clear of the number token in the middle. */
export function tileProps(terrain: Terrain, hexId: number): THREE.Group {
  const group = new THREE.Group();
  const count = terrain === 'desert' ? 2 : 3;
  for (let k = 0; k < count; k++) {
    const angle = hexId * 1.7 + (k * Math.PI * 2) / count;
    const r = HEX_SIZE * (terrain === 'desert' ? 0.45 : 0.62);
    const p = prop(terrain, hexId * 3 + k);
    p.position.set(Math.cos(angle) * r, TILE_TOP, Math.sin(angle) * r);
    group.add(p);
  }
  return group;
}

// ── Pieces ─────────────────────────────────────────────────────────────────

const pieceGeo = {
  houseBody: new THREE.BoxGeometry(11, 8, 9),
  houseRoof: (() => {
    const shape = new THREE.Shape([new THREE.Vector2(-6.5, 0), new THREE.Vector2(6.5, 0), new THREE.Vector2(0, 6)]);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 10, bevelEnabled: false });
    geo.translate(0, 0, -5);
    return geo;
  })(),
  cityBody: new THREE.BoxGeometry(18, 9, 11),
  cityTower: new THREE.BoxGeometry(8, 9, 9),
  cityRoof: new THREE.ConeGeometry(6.4, 6, 4),
  road: new THREE.BoxGeometry(1, 4, 5.2),
};
const playerMats = new Map<string, THREE.MeshStandardMaterial>();
/** `glow`: the piece is collecting on the number just rolled. */
const playerMat = (color: string, glow = false) => {
  const key = `${color}:${glow}`;
  let m = playerMats.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.05, ...(glow ? { emissive: color, emissiveIntensity: 0.45 } : {}) });
    playerMats.set(key, m);
  }
  return m;
};

function part(geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, m);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function settlementMesh(color: string, glow = false): THREE.Group {
  const g = new THREE.Group();
  const m = playerMat(color, glow);
  g.add(part(pieceGeo.houseBody, m, 0, 4, 0), part(pieceGeo.houseRoof, m, 0, 8, 0));
  if (glow) g.add(halo(12, 1));
  g.position.y = TILE_TOP;
  return g;
}

export function cityMesh(color: string, glow = false): THREE.Group {
  const g = new THREE.Group();
  const m = playerMat(color, glow);
  const roof = part(pieceGeo.cityRoof, m, 4.5, 21, 0);
  roof.rotation.y = Math.PI / 4;
  g.add(part(pieceGeo.cityBody, m, 0, 4.5, 0), part(pieceGeo.cityTower, m, 4.5, 13.5, 0), roof);
  if (glow) g.add(halo(12, 1));
  g.position.y = TILE_TOP;
  return g;
}

/** A road along the edge from (x1, z1) to (x2, z2). */
export function roadMesh(color: string, x1: number, z1: number, x2: number, z2: number): THREE.Mesh {
  const len = Math.hypot(x2 - x1, z2 - z1) * 0.74;
  const m = part(pieceGeo.road, playerMat(color), (x1 + x2) / 2, TILE_TOP + 2, (z1 + z2) / 2);
  m.scale.x = len;
  m.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
  return m;
}

export function robberMesh(): THREE.Mesh {
  const profile = [[0, 0], [6.5, 0], [6.5, 1.6], [4.6, 3.2], [5.6, 10], [3.2, 13], [4.4, 16.5], [3.2, 19.5], [0, 20.5]]
    .map(([x, y]) => new THREE.Vector2(x, y));
  const m = new THREE.Mesh(new THREE.LatheGeometry(profile, 24), new THREE.MeshStandardMaterial({ color: '#26211d', roughness: 0.45 }));
  m.castShadow = true;
  m.position.y = TILE_TOP;
  return m;
}

// ── Sea, frame and harbors ─────────────────────────────────────────────────

/** Shape in the board plane (x, z), for meshes laid flat. */
const flatShape = (pts: [number, number][]) => new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));

export function seaMesh(frame: [number, number][]): THREE.Mesh {
  const geo = new THREE.ShapeGeometry(flatShape(frame));
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#2a7690', roughness: 0.35, metalness: 0.1 }));
  m.receiveShadow = true;
  return m;
}

/** The wooden rim around the sea: the frame hexagon, widened, with the sea cut out. */
export function frameMesh(frame: [number, number][]): THREE.Mesh {
  const cx = frame.reduce((t, p) => t + p[0], 0) / frame.length;
  const cz = frame.reduce((t, p) => t + p[1], 0) / frame.length;
  const outer = frame.map(([x, z]) => [cx + (x - cx) * 1.045, cz + (z - cz) * 1.045] as [number, number]);
  const shape = flatShape(outer);
  shape.holes.push(new THREE.Path(flatShape(frame).getPoints()));
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 9, bevelEnabled: true, bevelSize: 1.2, bevelThickness: 1.2, bevelSegments: 1 });
  geo.rotateX(-Math.PI / 2);
  const m = new THREE.Mesh(geo, mat('#5b3a20', { flatShading: false, roughness: 0.7 }));
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const labelTextures = new Map<string, THREE.Texture>();
function harborTexture(kind: HarborKind): THREE.Texture {
  const cached = labelTextures.get(kind);
  if (cached) return cached;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.beginPath();
  g.arc(64, 64, 58, 0, Math.PI * 2);
  g.fillStyle = kind === 'any' ? '#f3e8cf' : TERRAIN_STYLE[kind].fill;
  g.fill();
  g.lineWidth = 6;
  g.strokeStyle = '#1b140e';
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (kind === 'any') {
    g.fillStyle = '#2a1f15';
    g.font = '800 44px Commissioner, system-ui, sans-serif';
    g.fillText('3:1', 64, 66);
  } else {
    g.font = '52px system-ui, "Apple Color Emoji", sans-serif';
    g.fillText(TERRAIN_STYLE[kind].icon, 64, 54);
    g.fillStyle = '#fffaf0';
    g.font = '800 24px Commissioner, system-ui, sans-serif';
    g.fillText('2:1', 64, 100);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  labelTextures.set(kind, t);
  return t;
}

const pierMat = mat('#c99a5b');
const pierGeo = new THREE.BoxGeometry(1, 1.6, 2.2);

/** A harbor: a badge floating on the sea at (bx, bz) with piers to the two coast corners. */
export function harborMesh(kind: HarborKind, bx: number, bz: number, corners: [number, number][]): THREE.Group {
  const g = new THREE.Group();
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: harborTexture(kind) }));
  sprite.scale.set(22, 22, 1);
  sprite.position.set(bx, 12, bz);
  g.add(sprite);
  for (const [x, z] of corners) {
    const pier = new THREE.Mesh(pierGeo, pierMat);
    pier.scale.x = Math.hypot(x - bx, z - bz);
    pier.position.set((x + bx) / 2, 1.5, (z + bz) / 2);
    pier.rotation.y = -Math.atan2(z - bz, x - bx);
    pier.castShadow = true;
    g.add(pier);
  }
  return g;
}

// ── Tap hints ──────────────────────────────────────────────────────────────

const markerMat = new THREE.MeshStandardMaterial({ color: '#fffaeb', emissive: '#fff2c4', emissiveIntensity: 0.5, transparent: true, opacity: 0.85 });
const markerDimMat = new THREE.MeshStandardMaterial({ color: '#3a2c20', transparent: true, opacity: 0.45 });
const hoverMat = new THREE.MeshStandardMaterial({ color: '#e0b45c', emissive: '#e0b45c', emissiveIntensity: 0.6 });

export function markerMesh(x: number, z: number, dim = false): THREE.Mesh {
  const m = new THREE.Mesh(shared.marker, dim ? markerDimMat : markerMat);
  m.position.set(x, TILE_TOP + 3, z);
  if (dim) m.scale.setScalar(0.6);
  return m;
}

export function hoverMesh(): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.TorusGeometry(7, 1.3, 8, 28), hoverMat);
  m.rotation.x = -Math.PI / 2;
  m.visible = false;
  return m;
}
