/**
 * The Scrabble board in 3D (three.js), loaded only when someone switches to 3D. Like the hex
 * board it keeps one canvas for the whole session, draws only when something changes, and
 * lets everyone orbit it; the game master can tap a square to choose where a word starts.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { boardOf } from '../engine/scrabble/actions';
import { CENTER, premiumAt, SIZE, tileValue, type Premium } from '../engine/scrabble/rules';
import type { GameState } from '../types';
import { previewFor, type ScrabbleUI } from '../ui/scrabble';

export interface ScrabbleView3D {
  /** The game master can tap squares. */
  editable: boolean;
  ui: ScrabbleUI | null;
  /** The device's 2D rotation (degrees, clockwise): the starting direction of the camera. */
  rotation: number;
}

export interface SavedCamera { azimuth: number; polar: number; distance: number }

export interface Scrabble3DOptions {
  onPick(pick: { action: 'sb-cell'; r: string; c: string }): void;
  onCamera?(camera: SavedCamera): void;
  savedCamera?: SavedCamera | null;
}

const CELL = 20;
const BOARD = SIZE * CELL;
const RIM = 16;
const BASE = 5; // height of the wooden base; the playing surface sits on top of it
const THICK = 5; // tile thickness
const TAP_SLOP = 6;
const DEFAULT_POLAR = (42 * Math.PI) / 180;
const MAX_POLAR = (80 * Math.PI) / 180;

const PREMIUM_FILL: Record<Premium, string> = { TW: '#c63d27', DW: '#eab0a4', TL: '#3a78a8', DL: '#a6cfe2' };

const cellCenter = (r: number, c: number) => ({ x: (c - CENTER) * CELL, z: (r - CENTER) * CELL });

function canvasTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

let surfaceTexture: THREE.CanvasTexture | null = null;
/** The printed board: premium squares and the star, drawn once. */
function surface(): THREE.CanvasTexture {
  if (surfaceTexture) return surfaceTexture;
  const px = 80;
  const c = document.createElement('canvas');
  c.width = c.height = SIZE * px;
  const g = c.getContext('2d')!;
  g.fillStyle = '#cdb98d';
  g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let r = 0; r < SIZE; r++) {
    for (let col = 0; col < SIZE; col++) {
      const p = premiumAt(r, col);
      const x = col * px;
      const y = r * px;
      g.fillStyle = p ? PREMIUM_FILL[p] : '#e9dfc2';
      g.beginPath();
      g.roundRect(x + 2, y + 2, px - 4, px - 4, 7);
      g.fill();
      if (p || (r === CENTER && col === CENTER)) {
        g.fillStyle = p === 'DW' || p === 'DL' ? 'rgba(60,25,15,0.8)' : 'rgba(255,255,255,0.92)';
        g.font = r === CENTER && col === CENTER ? '700 44px sans-serif' : '700 22px sans-serif';
        g.fillText(r === CENTER && col === CENTER ? '★' : p!, x + px / 2, y + px / 2 + 1);
      }
    }
  }
  surfaceTexture = canvasTexture(c);
  return surfaceTexture;
}

export type TileLook = 'plain' | 'last' | 'ghost' | 'swapping' | 'swappable';
const faceTextures = new Map<string, THREE.CanvasTexture>();

/** The top of a tile: letter and value. */
function faceTexture(letter: string, blank: boolean, look: TileLook): THREE.CanvasTexture {
  const key = `${letter}:${blank}:${look}`;
  const cached = faceTextures.get(key);
  if (cached) return cached;
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.fillStyle = look === 'ghost' ? '#fff3c4' : blank ? '#f7efd9' : '#f2d9a2';
  g.fillRect(0, 0, s, s);
  g.lineWidth = look === 'plain' ? 6 : 12;
  g.strokeStyle = look === 'last' ? '#c63d27' : look === 'ghost' ? '#3e7d4a' : look === 'swapping' || look === 'swappable' ? '#e0b45c' : '#b98a3a';
  if (blank || look === 'ghost' || look === 'swapping') g.setLineDash([14, 8]);
  g.strokeRect(g.lineWidth / 2, g.lineWidth / 2, s - g.lineWidth, s - g.lineWidth);
  g.setLineDash([]);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = blank ? '#7a2b1f' : '#2a1f15';
  g.font = '800 84px Fraunces, Georgia, serif';
  g.fillText(letter, s / 2 - 3, s / 2 + 6);
  if (!blank) {
    g.fillStyle = '#5b3a20';
    g.font = '700 26px sans-serif';
    g.textAlign = 'right';
    g.fillText(String(tileValue({ letter })), s - 12, s - 20);
  }
  const t = canvasTexture(c);
  faceTextures.set(key, t);
  return t;
}

const sideMat = new THREE.MeshStandardMaterial({ color: '#d9b878', roughness: 0.7 });
const topMats = new Map<string, THREE.Material>();
function tileMaterials(letter: string, blank: boolean, look: TileLook): THREE.Material[] {
  const key = `${letter}:${blank}:${look}`;
  let top = topMats.get(key);
  if (!top) {
    top = new THREE.MeshStandardMaterial({
      map: faceTexture(letter, blank, look), roughness: 0.55,
      ...(look === 'ghost' ? { transparent: true, opacity: 0.88 } : {}),
    });
    topMats.set(key, top);
  }
  return [sideMat, sideMat, top, sideMat, sideMat, sideMat];
}

const tileGeo = new THREE.BoxGeometry(CELL * 0.92, THICK, CELL * 0.92);
const squareGeo = new THREE.PlaneGeometry(CELL * 0.96, CELL * 0.96);

let arrowTextures: Record<'across' | 'down', THREE.CanvasTexture> | null = null;
function arrows() {
  if (arrowTextures) return arrowTextures;
  const make = (glyph: string) => {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    g.strokeStyle = '#e0b45c';
    g.lineWidth = 10;
    g.setLineDash([16, 10]);
    g.strokeRect(6, 6, 116, 116);
    g.setLineDash([]);
    g.fillStyle = '#e0b45c';
    g.strokeStyle = 'rgba(0,0,0,0.55)';
    g.lineWidth = 8;
    g.font = '800 84px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.strokeText(glyph, 64, 68);
    g.fillText(glyph, 64, 68);
    return canvasTexture(c);
  };
  arrowTextures = { across: make('→'), down: make('↓') };
  return arrowTextures;
}

export class Scrabble3D {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(36, 1, 1, 4000);
  private controls: OrbitControls;
  private dynamic = new THREE.Group();
  private hover: THREE.Mesh;
  private view: ScrabbleView3D | null = null;
  private tiles: THREE.Object3D[] = [];
  private queued = false;
  private down: { x: number; y: number } | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeObserver: ResizeObserver;
  private host: HTMLElement | null = null;
  private hasView = false;

  constructor(private opts: Scrabble3DOptions) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'board3d';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const sky = new THREE.HemisphereLight('#fff6e0', '#2a3b2f', 1.15);
    const sun = new THREE.DirectionalLight('#ffffff', 2.1);
    sun.position.set(140, 320, 200);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -260;
    sc.right = sc.top = 260;
    sc.near = 50;
    sc.far = 900;
    sun.shadow.bias = -0.0008;

    this.hover = new THREE.Mesh(squareGeo, new THREE.MeshBasicMaterial({ color: '#e0b45c', transparent: true, opacity: 0.45, depthWrite: false }));
    this.hover.rotation.x = -Math.PI / 2;
    this.hover.position.y = BASE + 0.3;
    this.hover.visible = false;

    this.scene.add(sky, sun, this.buildTable(), this.dynamic, this.hover);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = MAX_POLAR;
    this.controls.minDistance = BOARD * 0.7;
    this.controls.maxDistance = BOARD * 3;
    this.controls.addEventListener('change', () => {
      this.requestRender();
      this.saveCameraSoon();
    });
    this.canvas.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.canvas.addEventListener('pointerleave', () => { this.hover.visible = false; this.requestRender(); });
    this.resizeObserver = new ResizeObserver(() => this.resize());
  }

  /** The wooden board: base, rim, and the printed surface. */
  private buildTable(): THREE.Group {
    const g = new THREE.Group();
    const wood = new THREE.MeshStandardMaterial({ color: '#5b3a20', roughness: 0.75 });
    const total = BOARD + RIM * 2;
    const base = new THREE.Mesh(new THREE.BoxGeometry(total, BASE, total), wood);
    base.position.y = BASE / 2;
    base.castShadow = base.receiveShadow = true;
    g.add(base);
    const rimH = 4;
    for (const [w, d, x, z] of [[total, RIM, 0, -(BOARD + RIM) / 2], [total, RIM, 0, (BOARD + RIM) / 2], [RIM, BOARD, -(BOARD + RIM) / 2, 0], [RIM, BOARD, (BOARD + RIM) / 2, 0]] as const) {
      const rim = new THREE.Mesh(new THREE.BoxGeometry(w, rimH, d), wood);
      rim.position.set(x, BASE + rimH / 2 - 0.5, z);
      rim.castShadow = rim.receiveShadow = true;
      g.add(rim);
    }
    const top = new THREE.Mesh(new THREE.PlaneGeometry(BOARD, BOARD), new THREE.MeshStandardMaterial({ map: surface(), roughness: 0.8 }));
    top.rotation.x = -Math.PI / 2;
    top.position.y = BASE + 0.05;
    top.receiveShadow = true;
    g.add(top);
    // The table under the board.
    const felt = new THREE.Mesh(new THREE.CircleGeometry(BOARD * 1.6, 48), new THREE.MeshStandardMaterial({ color: '#1f5a3d', roughness: 1 }));
    felt.rotation.x = -Math.PI / 2;
    felt.position.y = -0.1;
    felt.receiveShadow = true;
    g.add(felt);
    return g;
  }

  mount(host: HTMLElement) {
    if (this.host !== host) {
      if (this.host) this.resizeObserver.unobserve(this.host);
      host.appendChild(this.canvas);
      this.host = host;
      this.resizeObserver.observe(host);
    }
    this.resize();
  }

  update(state: GameState, view: ScrabbleView3D) {
    this.view = view;
    this.buildDynamic(state, view);
    if (!this.hasView) this.placeCamera(view.rotation);
    this.canvas.classList.toggle('interactive', view.editable);
    this.resize();
  }

  resetView(rotation: number) {
    this.hasView = false;
    this.opts.savedCamera = null;
    this.placeCamera(rotation);
    this.saveCameraSoon();
  }

  /** Where a square is on screen (page coordinates), for tests that tap exact squares. */
  project(r: number, c: number): { x: number; y: number } {
    const { x, z } = cellCenter(r, c);
    const p = new THREE.Vector3(x, BASE + THICK, z).project(this.camera);
    const rect = this.canvas.getBoundingClientRect();
    return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
  }

  private buildDynamic(state: GameState, view: ScrabbleView3D) {
    for (const child of [...this.dynamic.children]) this.dynamic.remove(child);
    this.tiles = [];
    const board = boardOf(state);
    const ui = view.ui;
    const swapping = new Set((ui?.swaps ?? []).map((s) => `${s.r},${s.c}`));
    const lastPlay = [...(state.scrabble?.turns ?? [])].reverse().find((t) => t.kind === 'play' && !t.rejected);
    const lastKeys = new Set((lastPlay?.tiles ?? []).map((t) => `${t.r},${t.c}`));

    for (let r = 0; r < SIZE; r++) {
      for (let c = 0; c < SIZE; c++) {
        const cell = board[r][c];
        if (!cell) continue;
        const key = `${r},${c}`;
        const swap = swapping.has(key);
        const blank = !!cell.blank && !swap;
        const look: TileLook = swap ? 'swapping' : ui?.swapMode && cell.blank ? 'swappable' : lastKeys.has(key) ? 'last' : 'plain';
        this.dynamic.add(this.tile(r, c, cell.letter, blank, look, 0));
      }
    }
    if (ui) {
      const preview = previewFor(state, ui);
      for (const t of preview.tiles) this.dynamic.add(this.tile(t.r, t.c, t.letter, !!t.blank, 'ghost', 1.5));
      if (ui.r !== null && ui.c !== null && !ui.swapMode) {
        // The start square: an arrow in the direction of the word (the ghost tiles sit above it).
        const m = new THREE.Mesh(squareGeo, new THREE.MeshBasicMaterial({ map: arrows()[ui.dir], transparent: true, depthWrite: false }));
        const { x, z } = cellCenter(ui.r, ui.c);
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, BASE + 0.4, z);
        this.dynamic.add(m);
      }
    }
    this.requestRender();
  }

  private tile(r: number, c: number, letter: string, blank: boolean, look: TileLook, lift: number): THREE.Mesh {
    const m = new THREE.Mesh(tileGeo, tileMaterials(letter, blank, look));
    const { x, z } = cellCenter(r, c);
    m.position.set(x, BASE + THICK / 2 + lift, z);
    m.castShadow = true;
    m.receiveShadow = true;
    m.userData = { r, c };
    this.tiles.push(m);
    return m;
  }

  // ── Camera ─────────────────────────────────────────────────────────────

  private placeCamera(rotationDeg: number) {
    const saved = this.opts.savedCamera;
    const distance = saved?.distance ?? BOARD * 1.82;
    const polar = saved?.polar ?? DEFAULT_POLAR;
    const azimuth = saved?.azimuth ?? (rotationDeg * Math.PI) / 180;
    this.camera.position.set(
      distance * Math.sin(polar) * Math.sin(azimuth),
      distance * Math.cos(polar),
      distance * Math.sin(polar) * Math.cos(azimuth),
    );
    this.controls.target.set(0, BASE, 0);
    this.controls.update();
    this.hasView = true;
    this.requestRender();
  }

  private saveCameraSoon() {
    if (!this.opts.onCamera) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      const camera = { azimuth: this.controls.getAzimuthalAngle(), polar: this.controls.getPolarAngle(), distance: this.controls.getDistance() };
      this.opts.savedCamera = camera;
      this.opts.onCamera?.(camera);
    }, 400);
  }

  resize() {
    if (!this.host) return;
    const width = this.host.clientWidth;
    if (!width) return;
    const height = Math.min(width * 0.82, window.innerHeight * 0.74);
    this.renderer.setSize(width, height, true);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.requestRender();
  }

  private requestRender() {
    if (this.queued) return;
    this.queued = true;
    requestAnimationFrame(() => {
      this.queued = false;
      this.renderer.render(this.scene, this.camera);
    });
  }

  // ── Taps ───────────────────────────────────────────────────────────────

  private squareAt(clientX: number, clientY: number): { r: number; c: number } | null {
    const rect = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    // A tile you tap is a square; otherwise find where the ray meets the playing surface.
    const hit = ray.intersectObjects(this.tiles, false)[0];
    if (hit) return { r: hit.object.userData.r, c: hit.object.userData.c };
    const p = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -BASE), p)) return null;
    const c = Math.floor(p.x / CELL + SIZE / 2);
    const r = Math.floor(p.z / CELL + SIZE / 2);
    return r >= 0 && r < SIZE && c >= 0 && c < SIZE ? { r, c } : null;
  }

  private onPointerUp(e: PointerEvent) {
    const start = this.down;
    this.down = null;
    if (!start || !this.view?.editable || Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP) return;
    const sq = this.squareAt(e.clientX, e.clientY);
    if (sq) this.opts.onPick({ action: 'sb-cell', r: String(sq.r), c: String(sq.c) });
  }

  private onPointerMove(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || this.down || !this.view?.editable) return;
    const sq = this.squareAt(e.clientX, e.clientY);
    const was = this.hover.visible;
    this.hover.visible = !!sq;
    if (sq) {
      const { x, z } = cellCenter(sq.r, sq.c);
      this.hover.position.set(x, BASE + THICK + 0.4, z);
    }
    this.canvas.style.cursor = sq ? 'pointer' : 'grab';
    if (was || sq) this.requestRender();
  }
}
