import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { ARENA_WIDTH, WALL_THICKNESS } from '../arena';
import { BATH, bathTileSlipperiness, effectiveBathDryerRadius } from '../bathroom';
import type { GameEngine } from '../engine';
import type { ArenaMap } from '../types';
import { ClassicBathFurniture } from './bathroomClassic';
import {
  bathroomWindows,
  furnish,
  MAT_DYES,
  SIDE_WALL_END,
  TILE_TOP,
  WALL_TOP,
  type FurnishingGroup,
  type Placement,
} from './bathroomLayout';
import { BathroomPhoto, makeMatTexture, makeWetMap, makeZoneTexture } from './bathroomPhoto';
import { makeGalleryArtTexture, makeSunbeamTexture } from './kitchen';
import { kitchenWindowSun } from './kitchenPhoto';
import { windowWall } from './livingRoomTrim';
import { OcclusionFader } from './occlusionFade';
import { BATH_MAT_HEIGHT, freezeStaticHierarchy, type IArenaScene3D } from './sceneBase3d';

/** Centimetres covered by one repeat of the floor and wall tile scans (8 tiles each). */
const FLOOR_REPEAT = 500;
const WALL_REPEAT = 184;

export class BathroomScene3D implements IArenaScene3D {
  readonly root = new THREE.Group();
  readonly backgroundHex: string;
  readonly ambientKind = 'bubbles';
  readonly ambientColorHex = '#b5faff';
  /** The bath water. */
  readonly glassTop?: THREE.Box3;
  readonly glassReflectivity = 1.25;
  readonly reflections?: IArenaScene3D['reflections'];
  readonly aoStrength = 0.6;

  private readonly photo =
    new URLSearchParams(location.search).get('bathroom') === 'classic' ? undefined : new BathroomPhoto();
  private readonly sun = new THREE.DirectionalLight();
  private readonly windowLights: THREE.SpotLight[] = [];
  private readonly sunbeams: THREE.MeshBasicMaterial[] = [];
  private readonly occlusionFader = new OcclusionFader();
  private readonly floorWetUniform = { value: 1 };
  private readonly dryerZoneDecals: THREE.Mesh[] = [];
  private readonly dryerLights: THREE.PointLight[] = [];
  private readonly disposables: { dispose(): void }[] = [];

  get loadState() {
    return this.photo?.loadState ?? 'ready';
  }
  get environment() {
    return this.photo?.environment;
  }
  get envIntensity() {
    return this.photo ? 0.36 : 0.43;
  }

  constructor(readonly arena: ArenaMap) {
    this.backgroundHex = this.photo ? '#4a3524' : '#366369';
    if (!this.photo) this.buildClassic();
    else {
      this.buildLights();
      const film = this.buildFloor(this.photo);
      const tub = arena.obstacles.find((o) => o.prop === 'bath')!;
      const vanity = arena.obstacles.find((o) => o.prop === 'vanity')!;
      this.glassTop = new THREE.Box3(new THREE.Vector3(tub.x, 46, tub.y), new THREE.Vector3(tub.x + tub.w, 49.6, tub.y + tub.h));
      this.reflections = {
        floor: {
          box: new THREE.Box3(
            new THREE.Vector3(WALL_THICKNESS, -0.6, WALL_THICKNESS),
            new THREE.Vector3(arena.width - WALL_THICKNESS, 0.6, arena.height - WALL_THICKNESS)
          ),
          film,
        },
        mirrors: { box: new THREE.Box3(), shelf: new THREE.Vector2(78, vanity.y + vanity.h + 1) },
      };
      this.buildMats(this.photo);
      this.buildShell(this.photo);
      this.buildNeighbours(this.photo);
      for (const group of furnish(arena)) this.furnish(this.photo, group);
    }
    freezeStaticHierarchy(this.root, this.dryerZoneDecals);
  }

  private buildClassic() {
    const { width, height } = this.arena;
    new ClassicBathFurniture().build(this.arena, this.root, this.occlusionFader);
    const sun = this.sun;
    sun.color.set(0xffeccf);
    sun.intensity = 1.95;
    sun.target.position.set(width / 2, 0, height / 2);
    sun.position.copy(sun.target.position).add(new THREE.Vector3(-540, 1120, 410));
    const span = width * 0.66;
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 20, far: 2600 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.00035;
    sun.shadow.normalBias = 0.65;
    const rim = new THREE.DirectionalLight(0xfff4da, 0.85);
    rim.position.set(3, 4, -5);
    this.root.add(sun, sun.target, rim, new THREE.HemisphereLight(0xe9f8ff, 0xb7784b, 0.67));
  }

  private track<T extends { dispose(): void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number, cast = false) {
    const mesh = new THREE.Mesh(this.track(geometry), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    this.root.add(mesh);
    return mesh;
  }

  private trim(material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number, r = 1) {
    return this.mesh(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), material, x, y, z);
  }

  /** Low sun through the windows, cool sky from above and warm lamps at the fixtures. */
  private buildLights() {
    const { width, height } = this.arena;
    const scale = width / ARENA_WIDTH;
    const hemi = new THREE.HemisphereLight(0xf1f5ff, 0xcfa887, 0.55);
    const { sun } = this;
    sun.color.set(0xffcd93);
    sun.intensity = 2.5;
    sun.position.set(126 * scale, 452 * scale, -471 * scale);
    sun.target.position.set(width * 0.52, 0, height * 0.5);
    const { camera } = sun.shadow;
    Object.assign(camera, {
      left: -width * 0.7, right: width * 0.7, top: height * 0.78, bottom: -height * 0.78,
      near: 110 * scale, far: 2450 * scale,
    });
    camera.updateProjectionMatrix();
    sun.shadow.bias = -0.00042;
    sun.shadow.normalBias = 0.65;
    sun.shadow.radius = 3.6;
    const rim = new THREE.DirectionalLight(0xd3ecff, 0.45);
    rim.position.set(width * 0.9, 320 * scale, -330 * scale);
    rim.target.position.set(width / 2, 24, height / 2);
    const fill = new THREE.DirectionalLight(0xffdcc0, 0.5);
    fill.position.set(width * 0.42, 290 * scale, height * 1.3);
    fill.target.position.set(width / 2, 20, height / 2);
    this.root.add(hemi, sun, sun.target, rim, rim.target, fill, fill.target);

    const vanity = this.arena.obstacles.find((o) => o.prop === 'vanity')!;
    const lamps = new THREE.PointLight(0xffc27a, 6400, 340, 2);
    lamps.position.set(vanity.x + vanity.w / 2, 178, 78);
    this.root.add(lamps);
    for (const { x, y } of this.arena.bath!.dryers) {
      const heat = new THREE.PointLight(0xff8d3c, 2300, 135, 2);
      heat.position.set(x, 64, y);
      this.dryerLights.push(heat);
      this.root.add(heat);
    }
  }

  private buildFloor(photo: BathroomPhoto) {
    const { width: w, height: h, bath, size, obstacles } = this.arena;
    const oak = this.track(new THREE.MeshStandardMaterial({
      ...photo.house('oak', (w + 3400) / 400, (h * 2.1) / 400),
      normalScale: new THREE.Vector2(0.85, 0.85), roughness: 1, envMapIntensity: 0.68,
    }));
    this.mesh(new THREE.PlaneGeometry(w + 3400, h * 2.1), oak, w / 2, -0.45, h * 0.88).rotation.x = -Math.PI / 2;

    const marble = this.track(new THREE.MeshStandardMaterial({
      ...photo.bath('floor', w / FLOOR_REPEAT, h / FLOOR_REPEAT),
      color: '#f0ede7', normalScale: new THREE.Vector2(0.55, 0.55),
      aoMap: photo.light('floor', size),
      roughness: 1,
      envMapIntensity: 1.05,
    }));
    const tub = obstacles.find((o) => o.prop === 'bath')!;
    const { shower } = bath!;
    const wetMap = this.track(makeWetMap(w, h, [
      ...bath!.sources.map((s) => ({ ...s, r: 130 })),
      { x: shower.x + shower.w - 20, y: shower.y + shower.h + 16, r: 90 },
      { x: tub.x + tub.w + 10, y: tub.y + tub.h + 20, r: 110 },
    ], bath!.mats));
    // Puddles: a smooth dark film over the same stone, with a rounded meniscus around it.
    // `uFloorWet` fades linearly from 1 -> 0 across 30s -> 90s as the bathroom floor dries out.
    marble.onBeforeCompile = (shader) => {
      shader.uniforms.wetMap = { value: wetMap };
      shader.uniforms.uFloorWet = this.floorWetUniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vRoom;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvRoom = uv;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec2 vRoom;\nuniform sampler2D wetMap;\nuniform float uFloorWet;')
        .replace('#include <map_fragment>', `#include <map_fragment>
          float film = texture2D(wetMap, vRoom).r * uFloorWet;
          diffuseColor.rgb *= mix(vec3(1.), vec3(.84, .9, .92), film);`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = mix(roughnessFactor, .035, smoothstep(.2, .8, film));`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec2 cell = vec2(.0022, .003);
          vec2 slope = vec2(
            texture2D(wetMap, vRoom + vec2(cell.x, 0.)).r - texture2D(wetMap, vRoom - vec2(cell.x, 0.)).r,
            texture2D(wetMap, vRoom - vec2(0., cell.y)).r - texture2D(wetMap, vRoom + vec2(0., cell.y)).r) * uFloorWet;
          normal = normalize(mix(normal, nonPerturbedNormal, film * .9)
            - (viewMatrix * vec4(slope.x, 0., slope.y, 0.)).xyz * .16);`);
    };
    this.mesh(new THREE.PlaneGeometry(w, h), marble, w / 2, 0, h / 2).rotation.x = -Math.PI / 2;

    // Inlaid zones, painted at their exact gameplay radius over both tile and mats.
    const zone = (kind: 'refill' | 'dryer', spots: { x: number; y: number }[]) => {
      const radius = kind === 'refill' ? BATH.refillRadius : BATH.dryerRadius;
      const material = this.track(new THREE.MeshStandardMaterial({
        map: this.track(makeZoneTexture(kind)),
        transparent: true, depthWrite: false,
        roughness: kind === 'refill' ? 0.1 : 0.4, envMapIntensity: 1.2,
      }));
      if (kind === 'refill') {
        material.normalMap = photo.ripples;
        material.normalScale.setScalar(0.12);
      }
      const disc = this.track(new THREE.PlaneGeometry(radius * 2, radius * 2).rotateX(-Math.PI / 2));
      for (const { x, y } of spots) {
        const decal = this.mesh(disc, material, x, BATH_MAT_HEIGHT + 0.35, y);
        decal.renderOrder = -2;
        if (kind === 'dryer') this.dryerZoneDecals.push(decal);
      }
    };
    zone('refill', bath!.sources);
    zone('dryer', bath!.dryers);
    return wetMap;
  }

  private buildMats(photo: BathroomPhoto) {
    const strand = this.track(new THREE.CapsuleGeometry(0.62, 6, 2, 6).rotateZ(Math.PI / 2));
    const cotton = this.track(new THREE.MeshStandardMaterial({ color: '#efe2ca', roughness: 0.95 }));
    const ends: THREE.Matrix4[] = [];
    for (const [i, { x, y, w, h }] of this.arena.bath!.mats.entries()) {
      const r = 20;
      const a = w / 2 - 1;
      const b = h / 2 - 1;
      const shape = new THREE.Shape();
      shape.moveTo(-a + r, -b).lineTo(a - r, -b).quadraticCurveTo(a, -b, a, -b + r).lineTo(a, b - r)
        .quadraticCurveTo(a, b, a - r, b).lineTo(-a + r, b).quadraticCurveTo(-a, b, -a, b - r)
        .lineTo(-a, -b + r).quadraticCurveTo(-a, -b, -a + r, -b);
      const pile = new THREE.ExtrudeGeometry(shape, {
        depth: BATH_MAT_HEIGHT - 1, bevelThickness: 1, bevelSize: 1, bevelOffset: 0, bevelSegments: 3, curveSegments: 10,
      });
      const { position, uv } = pile.attributes;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, position.getX(k) / w + 0.5, position.getY(k) / h + 0.5);
      const terry = photo.bath('terry', w / 46, h / 46);
      const material = this.track(new THREE.MeshStandardMaterial({
        map: this.track(makeMatTexture(w, h, MAT_DYES[i % MAT_DYES.length], 300 + i)),
        normalMap: terry.normalMap, normalScale: new THREE.Vector2(1.25, 1.25),
        roughness: 0.97, envMapIntensity: 0.5,
      }));
      const mat = this.mesh(pile, material, x, 0, y);
      mat.rotation.x = -Math.PI / 2;
      const count = Math.floor((h - r * 2) / 2.7);
      for (const side of [-1, 1]) {
        for (let k = 0; k <= count; k++) {
          const m = new THREE.Matrix4().makeRotationY(Math.sin(k * 7.3 + i) * 0.16);
          m.setPosition(x + side * (w / 2 + 3.2), 0.62, y - h / 2 + r + (k / count) * (h - r * 2));
          ends.push(m);
        }
      }
    }
    const fringe = this.track(new THREE.InstancedMesh(strand, cotton, ends.length));
    ends.forEach((m, i) => fringe.setMatrixAt(i, m));
    fringe.receiveShadow = true;
    this.root.add(fringe);
  }

  /** Plane in wall coordinates. UVs are centimetres over `repeat`; UV1 indexes the baked light atlas. */
  private wallPanel(length: number, y0: number, y1: number, repeat: number, row: number, from = 0, full = length) {
    const geometry = new THREE.PlaneGeometry(length, y1 - y0);
    const { uv } = geometry.attributes;
    const light = new Float32Array(uv.count * 2);
    for (let i = 0; i < uv.count; i++) {
      const s = from + uv.getX(i) * length;
      const t = y0 + uv.getY(i) * (y1 - y0);
      uv.setXY(i, s / repeat, t / repeat);
      light[i * 2] = s / full;
      light[i * 2 + 1] = (2 - row + THREE.MathUtils.clamp(t / WALL_TOP, 0.01, 0.99)) / 3;
    }
    geometry.setAttribute('uv1', new THREE.BufferAttribute(light, 2));
    return geometry;
  }

  private buildShell(photo: BathroomPhoto) {
    const { width: w, height: h, size, bath } = this.arena;
    const wall = WALL_THICKNESS;
    const windows = bathroomWindows(this.arena);
    const light = photo.light('walls', size);
    light.channel = 1;
    const tile = this.track(new THREE.MeshStandardMaterial({
      ...photo.bath('zellige', 1, 1), normalScale: new THREE.Vector2(0.8, 0.8),
      aoMap: light, roughness: 1, envMapIntensity: 1.25,
    }));
    const plaster = this.track(new THREE.MeshStandardMaterial({
      ...photo.house('plaster', 1, 1), normalScale: new THREE.Vector2(0.35, 0.35),
      color: '#fff5e4', aoMap: light, aoMapIntensity: 0.65, roughness: 0.86,
    }));
    const paint = this.track(new THREE.MeshStandardMaterial({ color: '#faf5ea', roughness: 0.38, envMapIntensity: 0.55 }));
    const stone = this.track(new THREE.MeshStandardMaterial({ color: '#e9e8e2', roughness: 0.2, envMapIntensity: 0.9 }));
    const brass = this.track(new THREE.MeshStandardMaterial({ color: '#dcae5c', metalness: 0.9, roughness: 0.26, envMapIntensity: 1.2 }));
    const cap = this.track(new THREE.MeshStandardMaterial({ color: '#463223', roughness: 0.65 }));
    const jade = this.track(new THREE.MeshStandardMaterial({ color: '#4d8f87', roughness: 0.16, envMapIntensity: 1.2 }));

    // North wall in two storeys, each cut around the casements.
    for (const [bottom, top, material, repeat] of [
      [0, TILE_TOP, tile, WALL_REPEAT],
      [TILE_TOP, WALL_TOP, plaster, 105],
    ] as const) {
      const geometry = windowWall(w, bottom, top, wall, windows);
      const { uv } = geometry.attributes;
      const baked = new Float32Array(uv.count * 2);
      for (let i = 0; i < uv.count; i++) {
        const y = bottom + uv.getY(i) * (top - bottom);
        baked[i * 2] = uv.getX(i);
        baked[i * 2 + 1] = (2 + THREE.MathUtils.clamp(y / WALL_TOP, 0.01, 0.99)) / 3;
        uv.setXY(i, (uv.getX(i) * w) / repeat, y / repeat);
      }
      geometry.setAttribute('uv1', new THREE.BufferAttribute(baked, 2));
      this.mesh(geometry, material, w / 2, (bottom + top) / 2, wall / 2, bottom === 0);
    }
    // Tiles continue up to the crown inside the shower.
    const { shower } = bath!;
    const showerEnd = shower.x + shower.w;
    const high = WALL_TOP - 6;
    this.mesh(this.wallPanel(showerEnd - wall, TILE_TOP, high, WALL_REPEAT, 0, wall, w), tile, (showerEnd + wall) / 2, (TILE_TOP + high) / 2, wall + 0.4);

    const span = SIDE_WALL_END - wall;
    for (const side of [-1, 1]) {
      const inner = side < 0 ? wall : w - wall;
      const middle = side < 0 ? wall / 2 : w - wall / 2;
      const row = side < 0 ? 1 : 2;
      this.mesh(new THREE.BoxGeometry(wall - 0.4, WALL_TOP, SIDE_WALL_END), paint, middle, WALL_TOP / 2, SIDE_WALL_END / 2);
      const face = (y0: number, y1: number, z0: number, z1: number, material: THREE.Material, repeat: number, out = 0.2) => {
        const geometry = this.wallPanel(z1 - z0, y0, y1, repeat, row, z0 - wall, span);
        // Mirror the west face so both atlases run from the back wall to the front.
        if (side < 0) geometry.scale(-1, 1, 1).index!.array.reverse();
        geometry.computeVertexNormals();
        const panel = this.mesh(geometry, material, inner - side * out, (y0 + y1) / 2, (z0 + z1) / 2);
        panel.rotation.y = (-side * Math.PI) / 2;
        return panel;
      };
      face(0, TILE_TOP, wall, SIDE_WALL_END, tile, WALL_REPEAT);
      face(TILE_TOP, WALL_TOP, wall, SIDE_WALL_END, plaster, 105);
      if (side < 0) face(TILE_TOP, high, wall, shower.y + shower.h, tile, WALL_REPEAT, 0.5);

      const gaps = side < 0 ? [[shower.y + shower.h, SIDE_WALL_END]] : [[wall, 199], [325, SIDE_WALL_END]];
      for (const [z0, z1] of gaps) {
        const mid = (z0 + z1) / 2;
        this.trim(jade, inner - side * 1, TILE_TOP, mid, 3, 4.4, z1 - z0, 1.4);
        this.trim(brass, inner - side * 0.9, TILE_TOP + 3.2, mid, 1.6, 1.3, z1 - z0, 0.5);
      }
      for (const [z0, z1] of side < 0 ? [[wall, SIDE_WALL_END]] : [[wall, 199], [325, SIDE_WALL_END]]) {
        this.trim(stone, inner - side * 0.9, 6.5, (z0 + z1) / 2, 2.8, 13, z1 - z0, 0.8);
      }
      this.trim(paint, inner - side * 1.4, WALL_TOP - 3.5, wall + span / 2, 5, 7, span + 2, 1.3);
      this.trim(paint, inner - side * 0.8, WALL_TOP - 9, wall + span / 2, 2.4, 3, span, 1);
      this.mesh(new THREE.BoxGeometry(wall + 2, 2.4, SIDE_WALL_END), cap, middle, WALL_TOP + 1.2, SIDE_WALL_END / 2);
      this.mesh(new THREE.BoxGeometry(wall + 1, WALL_TOP, 2.4), cap, middle, WALL_TOP / 2, SIDE_WALL_END);

      // Marble threshold with brass markers where the tiles meet the neighbouring room.
      const end = h - wall;
      const open = end - SIDE_WALL_END;
      const edge = side < 0 ? wall : w - wall;
      this.trim(jade, edge, 0.35, SIDE_WALL_END + open / 2, 10, 0.8, open, 0.3);
      const dash = this.track(new THREE.BoxGeometry(4.4, 0.6, 22));
      const glint = this.track(new THREE.MeshBasicMaterial({ color: '#ffdd86' }));
      for (let z = SIDE_WALL_END + 14; z < end - 10; z += 34) this.mesh(dash, glint, edge, 0.85, z);
    }

    // Rails and skirting along the north wall stop at the window casings.
    const stops = [showerEnd, ...windows.centers.flatMap((c) => [c - windows.width / 2 - 12, c + windows.width / 2 + 12]), w - wall];
    for (let i = 0; i < stops.length; i += 2) {
      const length = stops[i + 1] - stops[i];
      this.trim(jade, (stops[i] + stops[i + 1]) / 2, TILE_TOP, wall + 1, length, 4.4, 3, 1.4);
      this.trim(brass, (stops[i] + stops[i + 1]) / 2, TILE_TOP + 3.2, wall + 0.9, length, 1.3, 1.6, 0.5);
    }
    this.trim(stone, w / 2, 6.5, wall + 0.9, w - wall * 2, 13, 2.8, 0.8);
    this.trim(paint, w / 2, WALL_TOP - 3.5, wall + 1.6, w + 3400, 7, 5.4, 1.4);
    this.trim(paint, w / 2, WALL_TOP - 9, wall + 0.8, w - wall * 2, 3, 2.4, 1);
    this.mesh(new THREE.BoxGeometry(w + 3400, 2.4, wall + 4), cap, w / 2, WALL_TOP + 1.3, wall / 2 + 1);

    // Low cutaway sill along the south edge.
    this.trim(paint, w / 2, 5.5, h - wall / 2 + 1, w + 2, 15, wall + 2, 1);
    this.trim(cap, w / 2, 13.6, h - wall / 2, w + 1, 2.2, wall - 2, 0.6);
    this.trim(stone, w / 2, 6, h - wall - 0.5, w - wall * 2, 12, 2.6, 0.6);

    // Pairs of small prints above the washer and between the large room's windows.
    const washer = this.arena.obstacles.find((o) => o.prop === 'washer')!;
    const prints: [number, 'botanical' | 'landscape' | 'citrus'][] = [
      [washer.x + washer.w / 2 - 31, 'botanical'],
      [washer.x + washer.w / 2 + 31, 'landscape'],
    ];
    if (size === 'large') prints.push([w / 2 - 32, 'citrus'], [w / 2 + 32, 'botanical']);
    const walnut = this.track(new THREE.MeshStandardMaterial({ color: '#6b4128', roughness: 0.5 }));
    for (const [x, kind] of prints) {
      this.trim(walnut, x, 194, wall + 1.5, 50, 64, 3, 0.8);
      this.mesh(new THREE.PlaneGeometry(45, 59), this.track(new THREE.MeshStandardMaterial({
        map: this.track(makeGalleryArtTexture(kind)), roughness: 0.2,
      })), x, 194, wall + 3.1);
    }

    for (const [i, x] of windows.centers.entries()) this.buildWindow(photo, x, i === windows.centers.length - 1);
  }

  private buildWindow(photo: BathroomPhoto, x: number, east: boolean) {
    const { y, width: w, height: h } = bathroomWindows(this.arena);
    const view = photo.garden(east ? 'east' : 'west');
    this.mesh(new THREE.PlaneGeometry(w - 2, h - 2), this.track(new THREE.MeshStandardMaterial({
      map: view, emissiveMap: view, color: '#ffe1b6', emissive: '#ffcf92', emissiveIntensity: 1.25, roughness: 0.1,
    })), x, y, WALL_THICKNESS - 10);
    const sun = kitchenWindowSun(x, y, WALL_THICKNESS, w, h);
    sun.intensity = 9;
    sun.shadow.mapSize.set(512, 512);
    sun.shadow.camera.near = 1260;
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.normalBias = 0.45;
    sun.shadow.radius = 2.6;
    this.track(sun.map!);
    this.track(sun.shadow);
    this.windowLights.push(sun);
    this.root.add(sun, sun.target);

    const beam = this.track(new THREE.MeshBasicMaterial({
      map: this.track(makeSunbeamTexture()), transparent: true, opacity: 0.1,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.sunbeams.push(beam);
    for (const dx of [-48, 48]) {
      const shaft = this.mesh(new THREE.PlaneGeometry(165, 510), beam, x + dx + 96, 62, WALL_THICKNESS + 188);
      shaft.rotation.set(-1.18, -0.18, 0.48);
      shaft.receiveShadow = false;
    }
  }

  /** Plastered hall on both sides with a towel console, a runner and prints. */
  private buildNeighbours(photo: BathroomPhoto) {
    const { width: w, height: h } = this.arena;
    const plaster = this.track(new THREE.MeshStandardMaterial({
      ...photo.house('plaster', 1700 / 110, WALL_TOP / 110), normalScale: new THREE.Vector2(0.35, 0.35), roughness: 0.86, envMapIntensity: 0.4,
    }));
    const paint = this.track(new THREE.MeshStandardMaterial({ color: '#f3eadb', roughness: 0.5, envMapIntensity: 0.5 }));
    const frame = this.track(new THREE.MeshStandardMaterial({ color: '#6b4128', roughness: 0.5 }));
    const wool = this.track(new THREE.MeshStandardMaterial({ color: '#f0e2c8', roughness: 0.95 }));
    for (const side of [-1, 1]) {
      const edge = side < 0 ? 0 : w;
      this.mesh(new THREE.BoxGeometry(1700, WALL_TOP, WALL_THICKNESS), plaster, edge + side * 850, WALL_TOP / 2, WALL_THICKNESS / 2);
      this.trim(paint, edge + side * 850, 9, WALL_THICKNESS + 0.8, 1700, 18, 3.2, 0.9);
      this.trim(paint, edge + side * 850, 98, WALL_THICKNESS + 1.2, 1700, 5, 4.4, 1.3);

      const art = side < 0 ? (['landscape', 'botanical', 'citrus'] as const) : (['botanical', 'landscape', 'cat-chef'] as const);
      for (const [j, kind] of art.entries()) {
        const x = edge + side * (88 + j * 118);
        this.trim(frame, x, 164, WALL_THICKNESS + 1.5, 82, 102, 3.4, 0.8);
        this.mesh(new THREE.PlaneGeometry(76, 96), this.track(new THREE.MeshStandardMaterial({
          map: this.track(makeGalleryArtTexture(kind)), roughness: 0.2,
        })), x, 164, WALL_THICKNESS + 3.3);
      }
      const runner = edge + side * 118;
      const depth = h - 190;
      this.trim(this.track(new THREE.MeshStandardMaterial({ color: side < 0 ? '#a4533c' : '#47736b', roughness: 0.95 })),
        runner, 0, 150 + depth / 2, 150, 1.8, depth, 0.6);
      for (const dx of [-64, -57, 57, 64]) this.trim(wool, runner + dx, 0.55, 150 + depth / 2, 2.6, 1, depth - 12, 0.3);
      const diamond = this.track(new THREE.BoxGeometry(38, 1, 38));
      for (let z = 208; z < 150 + depth - 40; z += 92) this.mesh(diamond, wool, runner, 0.55, z).rotation.y = Math.PI / 4;
      this.furnish(photo, { items: [{ name: 'Console', x: edge + side * 116, y: -0.4, z: 72, turn: 0 }] });
      this.furnish(photo, { items: [{ name: 'FloorPlant', x: edge + side * 232, y: -0.4, z: 92, turn: side }] });
    }
  }

  private furnish(photo: BathroomPhoto, { items, fade }: FurnishingGroup) {
    photo.place(items.map((item) => item.name), (models) => {
      models.forEach((model, i) => {
        const { name, x, y, z, turn }: Placement = items[i];
        model.position.set(x, y, z);
        model.rotation.y = turn;
        if (name === 'VanityMirror') {
          this.reflections!.mirrors!.box.expandByPoint(new THREE.Vector3(x - 66, y - 70, z + 2.6));
          this.reflections!.mirrors!.box.expandByPoint(new THREE.Vector3(x + 66, y + 68, z + 3.8));
        }
        // Water, then glass, then bubbles, whatever the camera distance.
        model.traverse((node) => {
          if (!(node instanceof THREE.Mesh)) return;
          const finish = (node.material as THREE.Material).name;
          if (finish === 'Pane') node.renderOrder = 2;
          if (finish === 'Bubble') node.renderOrder = 1;
        });
        this.root.add(model);
      });
      if (fade) this.occlusionFader.addBox(models, fade, fade.top, { padX: fade.padX });
      for (const model of models) {
        model.updateMatrixWorld(true);
        model.traverse((node) => {
          node.matrixAutoUpdate = node.matrixWorldAutoUpdate = false;
        });
      }
    });
  }

  setShadows(enabled: boolean, mapSize: number) {
    this.sun.castShadow = enabled;
    for (const light of this.windowLights) light.castShadow = enabled && mapSize >= 2048;
    const size = this.photo && mapSize === 1024 ? 1536 : mapSize;
    const { shadow } = this.sun;
    if (enabled && shadow.mapSize.x !== size) {
      shadow.mapSize.set(size, size);
      shadow.map?.dispose();
      shadow.map = null;
    }
  }

  update(time: number, engine?: GameEngine) {
    const simTime = engine ? engine.simTime : 0;
    this.floorWetUniform.value = engine ? bathTileSlipperiness(simTime) : 1;
    const dryerScale = engine ? effectiveBathDryerRadius(simTime) / BATH.dryerRadius : 1;
    for (const decal of this.dryerZoneDecals) {
      decal.visible = dryerScale > 0.015;
      if (decal.visible) {
        decal.scale.set(dryerScale, 1, dryerScale);
      }
    }
    for (const light of this.dryerLights) {
      light.intensity = 2300 * dryerScale * dryerScale;
      light.distance = 25 + 110 * dryerScale;
    }
    if (this.photo) {
      this.photo.ripples.offset.set(time * 0.021, time * 0.034);
      for (const [i, beam] of this.sunbeams.entries()) beam.opacity = 0.095 + Math.sin(time * 0.7 + i * 1.8) * 0.018;
    }
    this.occlusionFader.update(engine);
  }

  dispose() {
    this.photo?.dispose();
    this.occlusionFader.dispose();
    this.sun.shadow.dispose();
    for (const item of this.disposables) item.dispose();
    if (this.photo) return;

    const materials = new Set<THREE.Material>();
    this.root.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      if (node instanceof THREE.InstancedMesh) node.dispose();
      node.geometry.dispose();
      node.material.map?.dispose();
      materials.add(node.material);
    });
    for (const mat of materials) mat.dispose();
  }
}
