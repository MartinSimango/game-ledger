/**
 * The 3D board (three.js). Loaded only when someone switches to 3D.
 *
 * One canvas lives for the whole session and is moved into each freshly rendered page, so the
 * WebGL context survives the app's full re-renders. It draws only when something changes (the
 * camera moves or the game updates), never in a loop.
 */
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { buildBoard, HEX_SIZE, isCoastal, type BoardGeom } from '../board/geometry';
import { featureOn, violatesDistance } from '../engine/actions';
import { litVertices } from '../engine/production';
import type { GameState } from '../types';
import { harborSpot, type Mode } from '../ui/board';
import {
  beachMesh, cityMesh, frameMesh, harborMesh, hoverMesh, markerMesh, roadMesh, robberMesh, seaMesh,
  settlementMesh, TILE_TOP, tileMesh, tileProps, tokenMesh,
} from './meshes';
import { pickTarget, type Pick } from './pick';

export interface View3D {
  /** What a tap does ('view' = nothing). */
  mode: Mode;
  highlightRoll: number | null;
  myBest: number[];
  /** Starting direction (degrees), from the device's 2D rotation. */
  rotation: number;
}

export interface Board3DOptions {
  onPick(pick: Pick): void;
  /** Called (debounced) when the camera moves, to remember it per device. */
  onCamera?(camera: SavedCamera): void;
  savedCamera?: SavedCamera | null;
}

export interface SavedCamera { azimuth: number; polar: number; distance: number }

const DEFAULT_POLAR = (50 * Math.PI) / 180;
const MAX_POLAR = (75 * Math.PI) / 180;
const TAP_SLOP = 6;

export class Board3D {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(38, 1, 1, 5000);
  private controls: OrbitControls;
  private static_ = new THREE.Group(); // tiles, sea, frame, harbors: rebuilt when the map changes
  private dynamic = new THREE.Group(); // pieces, robber, markers: rebuilt on every update
  private hover = hoverMesh();
  private geom: BoardGeom | null = null;
  private origin = { x: 0, y: 0 };
  private mapKey = '';
  private state: GameState | null = null;
  private view: View3D | null = null;
  private frameSize = 600;
  private queued = false;
  private down: { x: number; y: number } | null = null;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private resizeObserver: ResizeObserver;
  private host: HTMLElement | null = null;
  private hasView = false;

  constructor(private opts: Board3DOptions) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'board3d';
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    const sky = new THREE.HemisphereLight('#fff6e0', '#24404d', 1.1);
    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(160, 380, 240);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    const s = sun.shadow.camera;
    s.left = s.bottom = -450;
    s.right = s.top = 450;
    s.near = 50;
    s.far = 1200;
    sun.shadow.bias = -0.0008;
    this.scene.add(sky, sun, this.static_, this.dynamic, this.hover);

    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = MAX_POLAR;
    this.controls.addEventListener('change', () => {
      this.faceTokens();
      this.requestRender();
      this.saveCameraSoon();
    });

    this.canvas.addEventListener('pointerdown', (e) => { this.down = { x: e.clientX, y: e.clientY }; });
    this.canvas.addEventListener('pointerup', (e) => this.onPointerUp(e));
    this.canvas.addEventListener('pointermove', (e) => this.onPointerMove(e));
    this.canvas.addEventListener('pointerleave', () => { this.hover.visible = false; this.requestRender(); });
    this.resizeObserver = new ResizeObserver(() => this.resize());
  }

  /** Put the canvas into this page's board slot (after each full re-render). */
  mount(host: HTMLElement) {
    if (this.host !== host) {
      if (this.host) this.resizeObserver.unobserve(this.host);
      host.appendChild(this.canvas);
      this.host = host;
      this.resizeObserver.observe(host);
    }
    this.resize();
  }

  update(state: GameState, view: View3D) {
    this.state = state;
    this.view = view;
    const key = JSON.stringify([state.layout, state.hexes, featureOn(state, 'harbors') ? state.harbors : null]);
    if (key !== this.mapKey || this.geom?.hexes.length !== state.hexes.length) {
      this.mapKey = key;
      this.buildStatic(state);
    }
    this.buildDynamic(state, view);
    if (!this.hasView) this.placeCamera(view.rotation);
    this.canvas.classList.toggle('interactive', view.mode !== 'view');
    this.resize();
  }

  /** Back to the starting view for this device's rotation. */
  resetView(rotation: number) {
    this.hasView = false;
    this.opts.savedCamera = null;
    this.placeCamera(rotation);
    this.saveCameraSoon();
  }

  /** Where a board point is on screen (page coordinates): used by tests to tap exact targets. */
  project(kind: 'vertex' | 'edge' | 'hex', id: string): { x: number; y: number } | null {
    if (!this.geom) return null;
    let bx: number, by: number;
    if (kind === 'hex') {
      const h = this.geom.hexes[Number(id)];
      if (!h) return null;
      [bx, by] = [h.cx, h.cy];
    } else if (kind === 'vertex') {
      const v = this.geom.vertexByKey.get(id);
      if (!v) return null;
      [bx, by] = [v.x, v.y];
    } else {
      const e = this.geom.edgeByKey.get(id);
      if (!e) return null;
      const a = this.geom.vertexByKey.get(e.a)!;
      const b = this.geom.vertexByKey.get(e.b)!;
      [bx, by] = [(a.x + b.x) / 2, (a.y + b.y) / 2];
    }
    const p = new THREE.Vector3(bx - this.origin.x, TILE_TOP, by - this.origin.y).project(this.camera);
    const r = this.canvas.getBoundingClientRect();
    return { x: r.left + ((p.x + 1) / 2) * r.width, y: r.top + ((1 - p.y) / 2) * r.height };
  }

  // ── Scene building ─────────────────────────────────────────────────────

  private clear(group: THREE.Group) {
    for (const child of [...group.children]) group.remove(child);
  }

  private at(bx: number, by: number) {
    return { x: bx - this.origin.x, z: by - this.origin.y };
  }

  private buildStatic(state: GameState) {
    const geom = buildBoard(state.layout);
    this.geom = geom;
    this.origin = { x: geom.viewBox.x + geom.viewBox.w / 2, y: geom.viewBox.y + geom.viewBox.h / 2 };
    this.frameSize = Math.max(geom.viewBox.w, geom.viewBox.h);
    this.clear(this.static_);
    const frame = geom.frame.map(([x, y]) => [x - this.origin.x, y - this.origin.y] as [number, number]);
    this.static_.add(seaMesh(frame), frameMesh(frame));
    for (const hex of geom.hexes) {
      const { x, z } = this.at(hex.cx, hex.cy);
      const beach = beachMesh();
      beach.position.x = x;
      beach.position.z = z;
      this.static_.add(beach);
      const terrain = state.hexes[hex.id]?.terrain ?? null;
      if (terrain) {
        const props = tileProps(terrain, hex.id);
        props.position.set(x, 0, z);
        this.static_.add(props);
      }
    }
    if (featureOn(state, 'harbors')) {
      for (const [key, kind] of Object.entries(state.harbors ?? {})) {
        const edge = geom.edgeByKey.get(key);
        if (!edge || !isCoastal(edge)) continue;
        const spot = harborSpot(geom, edge);
        const b = this.at(spot.bx, spot.by);
        const a1 = this.at(spot.a.x, spot.a.y);
        const a2 = this.at(spot.b.x, spot.b.y);
        this.static_.add(harborMesh(kind, b.x, b.z, [[a1.x, a1.z], [a2.x, a2.z]]));
      }
    }
  }

  private buildDynamic(state: GameState, view: View3D) {
    const geom = this.geom!;
    this.clear(this.dynamic);
    // Tiles and tokens change look with each roll, so they live here (cheap: shared geometry).
    for (const hex of geom.hexes) {
      const tile = state.hexes[hex.id];
      const { x, z } = this.at(hex.cx, hex.cy);
      const robbed = state.robberHex === hex.id;
      const hit = view.highlightRoll !== null && tile.number === view.highlightRoll && !robbed;
      const mesh = tileMesh(tile.terrain, hit);
      mesh.position.x = x;
      mesh.position.z = z;
      this.dynamic.add(mesh);
      if (tile.number !== null) {
        const token = tokenMesh(tile.number, hit ? 'rolled' : view.myBest.includes(tile.number) ? 'best' : 'plain');
        token.position.set(x, 0, z);
        this.dynamic.add(token);
      }
      if (robbed) {
        const robber = robberMesh();
        robber.position.set(x - HEX_SIZE * 0.5, TILE_TOP, z + HEX_SIZE * 0.1);
        this.dynamic.add(robber);
      }
    }
    if (featureOn(state, 'roads')) {
      for (const [key, owner] of Object.entries(state.roads ?? {})) {
        const edge = geom.edgeByKey.get(key);
        const player = state.players[owner];
        if (!edge || !player) continue;
        const a = geom.vertexByKey.get(edge.a)!;
        const b = geom.vertexByKey.get(edge.b)!;
        const p = this.at(a.x, a.y);
        const q = this.at(b.x, b.y);
        this.dynamic.add(roadMesh(player.color, p.x, p.z, q.x, q.z));
      }
    }
    const lit = litVertices(state, view.highlightRoll);
    for (const [key, b] of Object.entries(state.buildings)) {
      const v = geom.vertexByKey.get(key);
      const player = state.players[b.player];
      if (!v || !player) continue;
      const piece = (b.type === 'city' ? cityMesh : settlementMesh)(player.color, lit.has(key));
      const { x, z } = this.at(v.x, v.y);
      piece.position.x = x;
      piece.position.z = z;
      piece.rotation.y = ((v.x * 7 + v.y * 3) % 6) * 0.25; // a little variety
      this.dynamic.add(piece);
    }
    // Tap hints, like the dots on the flat board.
    if (view.mode === 'build') {
      for (const v of geom.vertices) {
        if (state.buildings[v.key]) continue;
        const { x, z } = this.at(v.x, v.y);
        this.dynamic.add(markerMesh(x, z, !state.allowDistanceBreak && violatesDistance(state, v.key)));
      }
    } else if (view.mode === 'roads' && featureOn(state, 'roads')) {
      for (const e of geom.edges) {
        if (state.roads?.[e.key] !== undefined) continue;
        const a = geom.vertexByKey.get(e.a)!;
        const b = geom.vertexByKey.get(e.b)!;
        const { x, z } = this.at((a.x + b.x) / 2, (a.y + b.y) / 2);
        this.dynamic.add(markerMesh(x, z));
      }
    }
    this.faceTokens();
  }

  /** Turn number tokens to face the camera's direction, so they read upright like on the flat board. */
  private faceTokens() {
    const angle = this.controls.getAzimuthalAngle();
    this.dynamic.traverse((o) => {
      if (o.userData.faceCamera) o.rotation.z = angle;
    });
  }

  // ── Camera ─────────────────────────────────────────────────────────────

  private placeCamera(rotationDeg: number) {
    const saved = this.opts.savedCamera;
    const distance = saved?.distance ?? this.frameSize * 1.25;
    const polar = saved?.polar ?? DEFAULT_POLAR;
    const azimuth = saved?.azimuth ?? -(rotationDeg * Math.PI) / 180;
    this.controls.minDistance = this.frameSize * 0.45;
    this.controls.maxDistance = this.frameSize * 2.2;
    this.camera.position.set(
      distance * Math.sin(polar) * Math.sin(azimuth),
      distance * Math.cos(polar),
      distance * Math.sin(polar) * Math.cos(azimuth),
    );
    this.controls.target.set(0, 0, 0);
    this.controls.update();
    this.hasView = true;
    this.faceTokens();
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
    if (!this.host || !this.geom) return;
    const width = this.host.clientWidth;
    if (!width) return;
    const height = Math.min(width * 0.82, window.innerHeight * 0.72);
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

  /** Where a screen point meets the table (tile tops), in board coordinates. */
  private boardPoint(clientX: number, clientY: number): { x: number; y: number } | null {
    const r = this.canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -TILE_TOP), hit)) return null;
    return { x: hit.x + this.origin.x, y: hit.z + this.origin.y };
  }

  private pickAt(clientX: number, clientY: number): Pick | null {
    if (!this.state || !this.view || !this.geom || this.view.mode === 'view') return null;
    const p = this.boardPoint(clientX, clientY);
    return p ? pickTarget(p.x, p.y, this.view.mode, this.state, this.geom) : null;
  }

  private onPointerUp(e: PointerEvent) {
    const start = this.down;
    this.down = null;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) > TAP_SLOP) return; // a drag, not a tap
    const pick = this.pickAt(e.clientX, e.clientY);
    if (pick) this.opts.onPick(pick);
  }

  private onPointerMove(e: PointerEvent) {
    if (e.pointerType !== 'mouse' || this.down) return;
    const pick = this.pickAt(e.clientX, e.clientY);
    const geom = this.geom;
    let target: { x: number; y: number } | null = null;
    if (pick && geom) {
      if (pick.action === 'hex') {
        const h = geom.hexes[Number(pick.hex)];
        target = { x: h.cx, y: h.cy };
      } else if (pick.action === 'vertex') {
        const v = geom.vertexByKey.get(pick.key)!;
        target = { x: v.x, y: v.y };
      } else {
        const edge = geom.edgeByKey.get(pick.key)!;
        const a = geom.vertexByKey.get(edge.a)!;
        const b = geom.vertexByKey.get(edge.b)!;
        target = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      }
    }
    const was = this.hover.visible;
    this.hover.visible = !!target;
    if (target) {
      const { x, z } = this.at(target.x, target.y);
      this.hover.position.set(x, TILE_TOP + 1.5, z);
      this.hover.scale.setScalar(pick?.action === 'hex' ? 3.2 : 1);
    }
    this.canvas.style.cursor = target ? 'pointer' : 'grab';
    if (was || target) this.requestRender();
  }
}

/** Can this browser draw WebGL at all? */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    return false;
  }
}
