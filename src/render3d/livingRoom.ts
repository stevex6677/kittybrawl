import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { hashString, mulberry32, obstacleHeight, obstacleRole } from '../render/view';
import { ArenaMap, RectObstacle } from '../types';
import {
  AmbientKind3D,
  freezeStaticHierarchy,
  IArenaScene3D,
} from './sceneBase3d';
import {
  createCardboardTextures,
  createHardwoodTextures,
  createOvalRugTextures,
  createRectAoTexture,
  createSisalTextures,
  createUpholsteryBumpTexture,
} from './textures';

interface PomPomRig {
  pivot: THREE.Group;
  cord: THREE.Mesh;
  ball: THREE.Mesh;
  seed: number;
}

function makeWindowSkyTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');
  const sky = g.createLinearGradient(0, 0, 0, 192);
  sky.addColorStop(0, '#3aa4f2');
  sky.addColorStop(0.58, '#9cd8ff');
  sky.addColorStop(1, '#e6f7ff');
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 192);

  // Warm sun glow in upper-left of window view
  const sunGlow = g.createRadialGradient(42, 34, 4, 42, 34, 96);
  sunGlow.addColorStop(0, 'rgba(255, 252, 224, 0.95)');
  sunGlow.addColorStop(0.4, 'rgba(255, 238, 185, 0.38)');
  sunGlow.addColorStop(1, 'rgba(255, 238, 185, 0)');
  g.fillStyle = sunGlow;
  g.fillRect(0, 0, 256, 192);

  // Puffy sunlit clouds
  g.fillStyle = 'rgba(255, 255, 255, 0.94)';
  for (const [cx, cy, s] of [
    [72, 54, 1],
    [186, 44, 0.88],
    [132, 88, 0.72],
  ]) {
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.arc(
        cx + (k - 1.5) * 16 * s,
        cy + (k % 2) * -7 * s,
        15 * s,
        0,
        Math.PI * 2
      );
      g.fill();
    }
  }

  // Lush layered garden foliage outside
  for (let i = 0; i < 9; i++) {
    const tx = 10 + i * 31;
    const tr = 24 + (i % 3) * 8;
    const treeGrad = g.createRadialGradient(
      tx - 6,
      188 - tr,
      2,
      tx,
      192 - tr * 0.25,
      tr * 1.15
    );
    treeGrad.addColorStop(0, i % 2 === 0 ? '#86df6a' : '#6fd05c');
    treeGrad.addColorStop(1, '#2f8a3c');
    g.fillStyle = treeGrad;
    g.beginPath();
    g.arc(tx, 192 - tr * 0.28, tr, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWallArtTexture(
  kind: 'fish' | 'paw' | 'yarn',
  bgHex: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');
  g.fillStyle = bgHex;
  g.fillRect(0, 0, 128, 128);

  // Subtle cream mat border inside picture frame
  g.strokeStyle = 'rgba(0,0,0,0.08)';
  g.lineWidth = 2;
  g.strokeRect(10, 10, 108, 108);

  const cx = 64;
  const cy = 64;
  if (kind === 'fish') {
    g.fillStyle = '#ff7b42';
    g.beginPath();
    g.ellipse(cx - 8, cy, 32, 18, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.moveTo(cx + 18, cy);
    g.lineTo(cx + 44, cy - 17);
    g.lineTo(cx + 44, cy + 17);
    g.closePath();
    g.fill();
    g.fillStyle = '#2b2233';
    g.beginPath();
    g.arc(cx - 23, cy - 4, 4.5, 0, Math.PI * 2);
    g.fill();
  } else if (kind === 'yarn') {
    g.fillStyle = '#ff5e8a';
    g.beginPath();
    g.arc(cx, cy, 31, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.65)';
    g.lineWidth = 3;
    for (let k = -2; k <= 2; k++) {
      g.beginPath();
      g.ellipse(cx, cy, 29, 10 + Math.abs(k) * 5, k * 0.5, 0, Math.PI * 2);
      g.stroke();
    }
  } else {
    g.fillStyle = '#3c3352';
    g.beginPath();
    g.ellipse(cx, cy + 12, 18, 14, 0, 0, Math.PI * 2);
    g.fill();
    for (const [tx, ty] of [
      [-20, -5],
      [-8, -18],
      [8, -18],
      [20, -5],
    ]) {
      g.beginPath();
      g.ellipse(cx + tx, cy + ty, 6.5, 8.5, tx * 0.02, 0, Math.PI * 2);
      g.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSunbeamTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');

  const img = g.createImageData(128, 256);
  for (let y = 0; y < 256; y++) {
    const v = y / 255;
    const vFade =
      Math.sin(Math.min(1, v * 3.5) * Math.PI * 0.5) * Math.pow(1 - v, 1.35);
    for (let x = 0; x < 128; x++) {
      const u = (x / 127) * 2 - 1;
      const hFade = Math.pow(Math.max(0, 1 - u * u), 1.85);
      const a = Math.round(255 * vFade * hFade);
      const idx = (y * 128 + x) * 4;
      img.data[idx] = 255;
      img.data[idx + 1] = 236;
      img.data[idx + 2] = 184;
      img.data[idx + 3] = a;
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeWallpaperTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D context unavailable');
  const grad = g.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0, '#efd0aa');
  grad.addColorStop(1, '#fdf0dc');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 256);

  g.fillStyle = 'rgba(255, 255, 255, 0.28)';
  for (let x = 0; x < 256; x += 32) {
    g.fillRect(x, 0, 15, 256);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(10, 1);
  return tex;
}

/**
 * Cozy Living Room (`courtyard`) 3D scene builder & golden-hour lighting rig.
 */
export class LivingRoomScene3D implements IArenaScene3D {
  public readonly arenaId = 'courtyard';
  public readonly backgroundHex = '#6b452b';
  public readonly envIntensity = 0.45;
  public readonly ambientKind: AmbientKind3D = 'dust';
  public readonly ambientColorHex = '#fff2cf';
  public readonly root = new THREE.Group();
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly keyLight: THREE.DirectionalLight;
  public readonly rimLight: THREE.DirectionalLight;
  public readonly fillLight: THREE.DirectionalLight;

  private readonly pomPoms: PomPomRig[] = [];
  private readonly sunbeams: THREE.Mesh[] = [];
  private readonly disposables: { dispose: () => void }[] = [];

  constructor(arena: ArenaMap) {
    // 1. High-contrast golden-hour lighting: restrained ambient so shadows stay deep & rich,
    // warm directional sunlight casting clear shadows, plus rim & soft front bounce
    this.hemiLight = new THREE.HemisphereLight(0xdceeff, 0x8f5628, 0.44);
    this.hemiLight.position.set(600, 520, 450);
    this.root.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xffe5be, 1.92);
    this.keyLight.position.set(110, 560, -210);
    this.keyLight.target.position.set(630, 0, 470);
    this.keyLight.castShadow = true;
    this.keyLight.shadow.mapSize.set(1536, 1536);
    this.keyLight.shadow.camera.near = 120;
    this.keyLight.shadow.camera.far = 1750;
    this.keyLight.shadow.camera.left = -760;
    this.keyLight.shadow.camera.right = 760;
    this.keyLight.shadow.camera.top = 690;
    this.keyLight.shadow.camera.bottom = -690;
    this.keyLight.shadow.bias = -0.00045;
    this.keyLight.shadow.normalBias = 0.65;
    this.keyLight.shadow.radius = 2.4;
    this.root.add(this.keyLight);
    this.root.add(this.keyLight.target);

    // Crisp rim light from north-east to give plush fur & water balloons a vivid halo
    this.rimLight = new THREE.DirectionalLight(0xcce8ff, 0.85);
    this.rimLight.position.set(1080, 310, -340);
    this.rimLight.target.position.set(600, 22, 450);
    this.root.add(this.rimLight);
    this.root.add(this.rimLight.target);

    // Subtle front bounce fill so south-facing upholstery & cat faces stay expressive
    this.fillLight = new THREE.DirectionalLight(0xffcfa6, 0.28);
    this.fillLight.position.set(480, 240, 1180);
    this.fillLight.target.position.set(600, 16, 450);
    this.root.add(this.fillLight);
    this.root.add(this.fillLight.target);

    this.buildFloorAndRug(arena);
    this.buildBackdropWall(arena);
    this.buildObstacles(arena);

    freezeStaticHierarchy(
      this.root,
      this.pomPoms.map((p) => p.pivot)
    );
  }

  public setShadows(enabled: boolean, mapSize: number): void {
    if (this.keyLight.castShadow !== enabled) {
      this.keyLight.castShadow = enabled;
    }
    const targetSize = mapSize === 1024 ? 1536 : mapSize;
    if (
      enabled &&
      (this.keyLight.shadow.mapSize.x !== targetSize ||
        this.keyLight.shadow.mapSize.y !== targetSize)
    ) {
      this.keyLight.shadow.mapSize.set(targetSize, targetSize);
      this.keyLight.shadow.map?.dispose();
      this.keyLight.shadow.map = null;
    }
  }

  public update(time: number): void {
    for (const p of this.pomPoms) {
      const swingX = Math.sin(time * 2.15 + p.seed) * 0.34;
      const swingZ = Math.cos(time * 1.65 + p.seed * 1.7) * 0.2;
      p.pivot.rotation.z = swingX;
      p.pivot.rotation.x = swingZ;
    }
    for (let i = 0; i < this.sunbeams.length; i++) {
      const mat = this.sunbeams[i].material as THREE.MeshBasicMaterial;
      mat.opacity = 0.11 + Math.sin(time * 0.75 + i * 1.9) * 0.025;
    }
  }

  private track<T extends { dispose: () => void }>(item: T): T {
    this.disposables.push(item);
    return item;
  }

  private buildFloorAndRug(arena: ArenaMap): void {
    const hw = createHardwoodTextures();
    this.track(hw.map);
    this.track(hw.bumpMap);
    this.track(hw.roughnessMap);

    // Outer room margin floor around the arena (dark walnut planked texture so the lit arena pops!)
    const marginMap = hw.map.clone();
    marginMap.wrapS = THREE.RepeatWrapping;
    marginMap.wrapT = THREE.RepeatWrapping;
    marginMap.repeat.set(1.7, 1.7);
    marginMap.needsUpdate = true;
    this.track(marginMap);

    const marginGeo = this.track(
      new THREE.PlaneGeometry(arena.width + 860, arena.height + 620)
    );
    const marginMat = this.track(
      new THREE.MeshStandardMaterial({
        map: marginMap,
        color: '#6e472b',
        roughness: 0.72,
        metalness: 0.02,
        envMapIntensity: 0.35,
      })
    );
    const marginMesh = new THREE.Mesh(marginGeo, marginMat);
    marginMesh.rotation.x = -Math.PI / 2;
    marginMesh.position.set(arena.width / 2, -0.6, arena.height / 2 + 60);
    marginMesh.receiveShadow = true;
    this.root.add(marginMesh);

    // Main satin-varnished oak hardwood floor [0..1200] x [0..900]
    const floorGeo = this.track(new THREE.PlaneGeometry(arena.width, arena.height));
    const floorMat = this.track(
      new THREE.MeshStandardMaterial({
        map: hw.map,
        bumpMap: hw.bumpMap,
        bumpScale: 1.35,
        roughnessMap: hw.roughnessMap,
        roughness: 0.92,
        metalness: 0.03,
        envMapIntensity: 0.75,
      })
    );
    const floorMesh = new THREE.Mesh(floorGeo, floorMat);
    floorMesh.rotation.x = -Math.PI / 2;
    floorMesh.position.set(arena.width / 2, 0, arena.height / 2);
    floorMesh.receiveShadow = true;
    this.root.add(floorMesh);

    // Plush woven oval area rug
    const rugTex = createOvalRugTextures();
    this.track(rugTex.map);
    this.track(rugTex.bumpMap);

    const rx = arena.width * 0.3;
    const rz = arena.height * 0.29;
    const cx = arena.width / 2;
    const cz = arena.height / 2;

    // Soft contact drop shadow under the rug border
    const rugShadowGeo = this.track(new THREE.CircleGeometry(1, 64));
    const rugShadowMat = this.track(
      new THREE.MeshBasicMaterial({
        color: '#261105',
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      })
    );
    const rugShadow = new THREE.Mesh(rugShadowGeo, rugShadowMat);
    rugShadow.rotation.x = -Math.PI / 2;
    rugShadow.scale.set(rx + 6, rz + 6, 1);
    rugShadow.position.set(cx + 2, 0.08, cz + 3.5);
    this.root.add(rugShadow);

    // Raised piped border base
    const rugBaseGeo = this.track(
      new THREE.CylinderGeometry(0.992, 1.008, 1.45, 64)
    );
    const rugBaseMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#d44c4c',
        roughness: 0.9,
        sheen: 0.65,
        sheenRoughness: 0.6,
        sheenColor: new THREE.Color('#ffb8a8'),
      })
    );
    const rugBase = new THREE.Mesh(rugBaseGeo, rugBaseMat);
    rugBase.scale.set(rx, 1, rz);
    rugBase.position.set(cx, 0.72, cz);
    rugBase.receiveShadow = true;
    this.root.add(rugBase);

    // Top patterned bouclé rug surface (rich warm tone so it never washes out under sun)
    const rugTopGeo = this.track(new THREE.CircleGeometry(1, 64));
    const rugTopMat = this.track(
      new THREE.MeshPhysicalMaterial({
        map: rugTex.map,
        color: '#f5e4cf',
        bumpMap: rugTex.bumpMap,
        bumpScale: 2.0,
        roughness: 0.92,
        metalness: 0,
        envMapIntensity: 0.4,
        sheen: 0.38,
        sheenRoughness: 0.7,
        sheenColor: new THREE.Color('#ffe8cc'),
      })
    );
    const rugTop = new THREE.Mesh(rugTopGeo, rugTopMat);
    rugTop.rotation.x = -Math.PI / 2;
    rugTop.scale.set(rx * 0.994, rz * 0.994, 1);
    rugTop.position.set(cx, 1.48, cz);
    rugTop.receiveShadow = true;
    this.root.add(rugTop);

    // Soft cream fringe tufts around the oval rug
    const fringeCount = 104;
    const fringeGeo = this.track(new THREE.CapsuleGeometry(1.35, 5.8, 3, 6));
    fringeGeo.rotateZ(Math.PI / 2);
    const fringeMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#fff3df',
        roughness: 0.88,
      })
    );
    const fringes = new THREE.InstancedMesh(fringeGeo, fringeMat, fringeCount);
    const dummy = new THREE.Object3D();
    for (let i = 0; i < fringeCount; i++) {
      const a = (i / fringeCount) * Math.PI * 2;
      const px = cx + Math.cos(a) * (rx + 3.0);
      const pz = cz + Math.sin(a) * (rz + 3.0);
      const outAng = Math.atan2(Math.sin(a) / rz, Math.cos(a) / rx);
      dummy.position.set(px, 0.6, pz);
      dummy.rotation.set(0, -outAng, 0);
      dummy.updateMatrix();
      fringes.setMatrixAt(i, dummy.matrix);
    }
    fringes.receiveShadow = true;
    this.root.add(fringes);
  }

  private buildBackdropWall(arena: ArenaMap): void {
    const rng = mulberry32(hashString('courtyard-backdrop-3d'));
    const wallPaper = this.track(makeWallpaperTexture());
    const upperWallGeo = this.track(
      new THREE.BoxGeometry(arena.width + 520, 108, 12)
    );
    const upperWallMat = this.track(
      new THREE.MeshStandardMaterial({
        map: wallPaper,
        roughness: 0.82,
      })
    );
    const upperWall = new THREE.Mesh(upperWallGeo, upperWallMat);
    upperWall.position.set(arena.width / 2, 34 + 54, -4);
    upperWall.receiveShadow = true;
    this.root.add(upperWall);

    // Crown/chair molding separating wainscot north wall from upper wallpaper
    const moldingMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#fffdf9',
        roughness: 0.38,
      })
    );
    const longRail = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(arena.width + 520, 4.2, 15, 2, 1.2)),
      moldingMat
    );
    longRail.position.set(arena.width / 2, 34.5, -2.5);
    this.root.add(longRail);

    // Two sunny sash windows with coral curtains & brass rods
    const winSky = this.track(makeWindowSkyTexture());
    const glassMat = this.track(
      new THREE.MeshPhysicalMaterial({
        map: winSky,
        emissiveMap: winSky,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 0.62,
        roughness: 0.08,
        clearcoat: 1.0,
      })
    );
    const curtainMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f9776b',
        roughness: 0.82,
        sheen: 0.75,
        sheenRoughness: 0.55,
        sheenColor: new THREE.Color('#ffd4cc'),
      })
    );
    const brassMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e0b165',
        roughness: 0.22,
        metalness: 0.82,
      })
    );

    const winW = 84;
    const winH = 58;
    const winCentersX = [310, 890];

    for (const wx of winCentersX) {
      const wy = 73;
      const wz = 2.2;
      const winGroup = new THREE.Group();
      winGroup.position.set(wx, wy, wz);

      const pane = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(winW, winH)),
        glassMat
      );
      pane.position.z = 0.5;
      winGroup.add(pane);

      const barGeoH = this.track(new RoundedBoxGeometry(winW + 8, 4.2, 4.4, 2, 1.2));
      const barGeoV = this.track(new RoundedBoxGeometry(4.2, winH + 6, 4.4, 2, 1.2));
      const topBar = new THREE.Mesh(barGeoH, moldingMat);
      topBar.position.set(0, winH / 2 + 1, 1.5);
      const botSill = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(winW + 16, 4.8, 8, 2, 1.5)),
        moldingMat
      );
      botSill.position.set(0, -winH / 2 - 1.5, 2.8);
      const leftBar = new THREE.Mesh(barGeoV, moldingMat);
      leftBar.position.set(-winW / 2 - 1.5, 0, 1.5);
      const rightBar = new THREE.Mesh(barGeoV, moldingMat);
      rightBar.position.set(winW / 2 + 1.5, 0, 1.5);

      const midH = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(winW, 2.4, 2.8, 2, 0.8)),
        moldingMat
      );
      midH.position.z = 1.3;
      const midV = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(2.4, winH, 2.8, 2, 0.8)),
        moldingMat
      );
      midV.position.z = 1.3;

      winGroup.add(topBar, botSill, leftBar, rightBar, midH, midV);

      // Pleated 3D coral curtains (2 pleats per side for realistic drape!)
      const pleatGeo = this.track(new THREE.CapsuleGeometry(4.8, winH - 4, 6, 12));
      for (const side of [-1, 1]) {
        for (const pOff of [-3.6, 3.6]) {
          const pleat = new THREE.Mesh(pleatGeo, curtainMat);
          pleat.position.set(side * (winW / 2 + 8.5) + pOff, -1, 4.0 + Math.abs(pOff) * 0.12);
          pleat.scale.set(1, 1, 0.72);
          pleat.castShadow = true;
          winGroup.add(pleat);
        }

        const tie = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(17, 3.2, 6.2, 2, 1.2)),
          moldingMat
        );
        tie.position.set(side * (winW / 2 + 8.5), -6, 4.6);
        winGroup.add(tie);
      }

      const rodLen = winW + 44;
      const rod = new THREE.Mesh(
        this.track(new THREE.CylinderGeometry(1.5, 1.5, rodLen, 12)),
        brassMat
      );
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0, winH / 2 + 7.5, 4.8);
      winGroup.add(rod);
      for (const side of [-1, 1]) {
        const finial = new THREE.Mesh(
          this.track(new THREE.SphereGeometry(3.0, 12, 10)),
          brassMat
        );
        finial.position.set(side * (rodLen / 2 + 1), winH / 2 + 7.5, 4.8);
        winGroup.add(finial);
      }

      this.root.add(winGroup);
    }

    // Framed cute cat art with glossy glass cover
    const frames: {
      x: number;
      y: number;
      w: number;
      h: number;
      frameCol: string;
      kind: 'fish' | 'paw' | 'yarn';
      bg: string;
    }[] = [
      { x: 120, y: 70, w: 32, h: 27, frameCol: '#b87d3e', kind: 'fish', bg: '#d9f2ff' },
      { x: 535, y: 86, w: 26, h: 30, frameCol: '#2e2d3d', kind: 'paw', bg: '#fff2d8' },
      { x: 695, y: 70, w: 28, h: 28, frameCol: '#b87d3e', kind: 'yarn', bg: '#fff7e8' },
    ];
    for (const f of frames) {
      const fMat = this.track(
        new THREE.MeshStandardMaterial({ color: f.frameCol, roughness: 0.45 })
      );
      const box = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(f.w, f.h, 2.2, 2, 0.7)),
        fMat
      );
      box.position.set(f.x, f.y, 2.2);
      this.root.add(box);

      const artTex = this.track(makeWallArtTexture(f.kind, f.bg));
      const artPlane = new THREE.Mesh(
        this.track(new THREE.PlaneGeometry(f.w - 5, f.h - 5)),
        this.track(
          new THREE.MeshPhysicalMaterial({
            map: artTex,
            roughness: 0.25,
            clearcoat: 0.85,
          })
        )
      );
      artPlane.position.set(f.x, f.y, 3.4);
      this.root.add(artPlane);
    }

    // Floating oak shelves with colorful mini-books & potted houseplants
    const shelfWoodMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#9e6230', roughness: 0.45 })
    );
    const bookColors = [
      '#ff5e6c',
      '#3dc7be',
      '#ffca4b',
      '#7868f5',
      '#ff9658',
      '#54ba52',
    ];
    const shelves = [
      { x: 535, y: 48, w: 68, plantOff: -19, potCol: '#74c4e8', bookStart: -2 },
      { x: 1080, y: 52, w: 76, plantOff: 23, potCol: '#f29f4e', bookStart: -31 },
    ];
    for (const sh of shelves) {
      const plank = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(sh.w, 3.8, 12, 2, 1)),
        shelfWoodMat
      );
      plank.position.set(sh.x, sh.y, 7);
      plank.castShadow = true;
      this.root.add(plank);

      let bx = sh.x + sh.bookStart;
      for (let i = 0; i < 7; i++) {
        const bw = 2.9 + rng() * 1.4;
        const bh = 10.5 + rng() * 5;
        const bMat = this.track(
          new THREE.MeshStandardMaterial({
            color: bookColors[(i + Math.floor(rng() * 3)) % bookColors.length],
            roughness: 0.5,
          })
        );
        const book = new THREE.Mesh(
          this.track(new RoundedBoxGeometry(bw, bh, 8.2, 1, 0.5)),
          bMat
        );
        book.position.set(bx + bw / 2, sh.y + 1.9 + bh / 2, 7);
        this.root.add(book);
        bx += bw + 0.6;
      }

      this.addPottedPlant(sh.x + sh.plantOff, sh.y + 1.9, 7.2, sh.potCol, rng);
    }

    // Soft golden sunbeam shafts slanting from the two sunny windows
    const beamTex = this.track(makeSunbeamTexture());
    for (const wx of winCentersX) {
      const beamGeo = this.track(new THREE.PlaneGeometry(145, 480));
      const beamMat = this.track(
        new THREE.MeshBasicMaterial({
          map: beamTex,
          transparent: true,
          opacity: 0.17,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.position.set(wx + 78, 36, 220);
      beam.rotation.set(-1.18, 0.2, -0.3);
      this.sunbeams.push(beam);
      this.root.add(beam);
    }
  }

  private addPottedPlant(
    x: number,
    y: number,
    z: number,
    potHex: string,
    rng: () => number
  ): void {
    const potMat = this.track(
      new THREE.MeshStandardMaterial({ color: potHex, roughness: 0.42 })
    );
    const pot = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(5.4, 3.9, 9.8, 12)),
      potMat
    );
    pot.position.set(x, y + 4.9, z);
    this.root.add(pot);

    const leafMat = this.track(
      new THREE.MeshStandardMaterial({ color: '#45b852', roughness: 0.48 })
    );
    const leafGeo = this.track(new THREE.SphereGeometry(1, 8, 6));
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + rng() * 0.4;
      const leaf = new THREE.Mesh(leafGeo, leafMat);
      leaf.scale.set(2.5, 5.8, 1.1);
      leaf.position.set(
        x + Math.cos(ang) * 3.4,
        y + 12 + rng() * 3,
        z + Math.sin(ang) * 2.4
      );
      leaf.rotation.set(Math.sin(ang) * 0.48, ang, -Math.cos(ang) * 0.48);
      this.root.add(leaf);
    }
  }

  private addFurnitureAoPad(
    cx: number,
    y: number,
    cz: number,
    w: number,
    d: number,
    aoMat: THREE.Material
  ): void {
    const pad = new THREE.Mesh(this.track(new THREE.PlaneGeometry(w + 22, d + 22)), aoMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(cx + 1.5, y, cz + 2.5);
    this.root.add(pad);
  }

  private buildObstacles(arena: ArenaMap): void {
    const sofaBump = this.track(createUpholsteryBumpTexture());
    const sisal = createSisalTextures();
    this.track(sisal.map);
    this.track(sisal.bumpMap);
    const cardboard = createCardboardTextures();
    this.track(cardboard.sideMap);
    this.track(cardboard.topMap);

    const rectAoTex = this.track(createRectAoTexture());
    const furnitureAoMat = this.track(
      new THREE.MeshBasicMaterial({
        map: rectAoTex,
        transparent: true,
        opacity: 0.95,
        depthWrite: false,
      })
    );

    const wainscotBodyMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#ead0ae',
        roughness: 0.72,
        envMapIntensity: 0.45,
      })
    );
    const wainscotTrimMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#f7f1e6',
        roughness: 0.48,
        envMapIntensity: 0.45,
      })
    );

    // Velvet/bouclé plush upholstery materials with physical fabric sheen
    const sofaFrameMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#257a73',
        bumpMap: sofaBump,
        bumpScale: 0.85,
        roughness: 0.82,
        sheen: 0.72,
        sheenRoughness: 0.52,
        sheenColor: new THREE.Color('#9ff5eb'),
      })
    );
    const sofaCushionMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#46b5aa',
        bumpMap: sofaBump,
        bumpScale: 1.0,
        roughness: 0.78,
        sheen: 0.82,
        sheenRoughness: 0.48,
        sheenColor: new THREE.Color('#c2fff7'),
      })
    );
    const sofaPillowGoldMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#ffca52',
        bumpMap: sofaBump,
        bumpScale: 0.55,
        roughness: 0.74,
        sheen: 0.75,
        sheenColor: new THREE.Color('#fff1c2'),
      })
    );
    const woodLegMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#784824',
        roughness: 0.38,
      })
    );
    const brassTipMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#e3b566',
        roughness: 0.22,
        metalness: 0.82,
      })
    );

    const catCarpetMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#c295f0',
        bumpMap: sofaBump,
        bumpScale: 1.25,
        roughness: 0.88,
        sheen: 0.88,
        sheenRoughness: 0.5,
        sheenColor: new THREE.Color('#f2e0ff'),
      })
    );
    const catCarpetTrimMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#9f6fd4',
        roughness: 0.86,
        sheen: 0.75,
        sheenColor: new THREE.Color('#e8cfff'),
      })
    );
    const sisalMat = this.track(
      new THREE.MeshStandardMaterial({
        map: sisal.map,
        bumpMap: sisal.bumpMap,
        bumpScale: 2.1,
        roughness: 0.86,
      })
    );
    const donutBedRimMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#ff85b8',
        bumpMap: sofaBump,
        bumpScale: 0.9,
        roughness: 0.8,
        sheen: 0.92,
        sheenRoughness: 0.45,
        sheenColor: new THREE.Color('#ffd6e8'),
      })
    );
    const donutCushionMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#fff8ee',
        roughness: 0.85,
        sheen: 0.8,
        sheenColor: new THREE.Color('#ffffff'),
      })
    );

    const boxSideMat = this.track(
      new THREE.MeshStandardMaterial({
        map: cardboard.sideMap,
        roughness: 0.78,
      })
    );
    const boxTopMat = this.track(
      new THREE.MeshStandardMaterial({
        map: cardboard.topMap,
        roughness: 0.75,
      })
    );
    const boxBottomMat = this.track(
      new THREE.MeshStandardMaterial({
        color: '#9e6b36',
        roughness: 0.9,
      })
    );
    const tapeGlossMat = this.track(
      new THREE.MeshPhysicalMaterial({
        color: '#f2dcb0',
        roughness: 0.14,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
        transparent: true,
        opacity: 0.55,
      })
    );
    const cardboardMaterials = [
      boxSideMat,
      boxSideMat,
      boxTopMat,
      boxBottomMat,
      boxSideMat,
      boxSideMat,
    ];

    for (const obs of arena.obstacles) {
      const role = obstacleRole(obs, arena);
      const H = obstacleHeight(obs, arena);

      if (role !== 'inner') {
        this.buildPerimeterWainscot(
          obs,
          role,
          H,
          arena,
          wainscotBodyMat,
          wainscotTrimMat
        );
      } else if (obs.kind === 'wall') {
        this.addFurnitureAoPad(
          obs.x + obs.w / 2,
          0.12,
          obs.y + obs.h / 2,
          obs.w,
          obs.h,
          furnitureAoMat
        );
        this.buildSofa(
          obs,
          H,
          sofaFrameMat,
          sofaCushionMat,
          sofaPillowGoldMat,
          woodLegMat,
          brassTipMat
        );
      } else if (obs.kind === 'pillar') {
        this.addFurnitureAoPad(
          obs.x + obs.w / 2,
          1.52,
          obs.y + obs.h / 2,
          obs.w + 4,
          obs.h + 4,
          furnitureAoMat
        );
        this.buildCatTree(
          obs,
          H,
          catCarpetMat,
          catCarpetTrimMat,
          sisalMat,
          donutBedRimMat,
          donutCushionMat
        );
      } else if (obs.kind === 'crate') {
        this.addFurnitureAoPad(
          obs.x + obs.w / 2,
          1.52,
          obs.y + obs.h / 2,
          obs.w + 2,
          obs.h + 2,
          furnitureAoMat
        );
        this.buildCardboardBox(obs, H, cardboardMaterials, tapeGlossMat);
      }
    }
  }

  private buildPerimeterWainscot(
    obs: RectObstacle,
    role: 'north' | 'south' | 'side',
    H: number,
    arena: ArenaMap,
    bodyMat: THREE.Material,
    trimMat: THREE.Material
  ): void {
    let x = obs.x;
    let z = obs.y;
    const w = obs.w;
    let d = obs.h;
    if (role === 'side') {
      z += 28;
      d -= 56;
    }

    const cx = x + w / 2;
    const cz = z + d / 2;

    const wallGeo = this.track(new RoundedBoxGeometry(w, H, d, 2, 2.2));
    const wall = new THREE.Mesh(wallGeo, bodyMat);
    wall.position.set(cx, H / 2, cz);
    wall.castShadow = role !== 'south';
    wall.receiveShadow = true;
    this.root.add(wall);

    const capH = 3.2;
    const capGeo = this.track(
      new RoundedBoxGeometry(w + 1.6, capH, d + 1.6, 2, 1.1)
    );
    const cap = new THREE.Mesh(capGeo, trimMat);
    cap.position.set(cx, H - capH / 2 + 0.3, cz);
    cap.receiveShadow = true;
    this.root.add(cap);

    const baseH = Math.min(4.6, H * 0.32);
    const baseGeo = this.track(
      new RoundedBoxGeometry(w + 1.8, baseH, d + 1.8, 1, 0.8)
    );
    const base = new THREE.Mesh(baseGeo, trimMat);
    base.position.set(cx, baseH / 2, cz);
    base.receiveShadow = true;
    this.root.add(base);

    // Raised wainscot molding panels on north AND inner side walls (visible in perspective!)
    if (role === 'north' && H >= 24) {
      const panelGeo = this.track(
        new RoundedBoxGeometry(44, H - 13, 2.4, 2, 0.8)
      );
      const panelCount = Math.floor((arena.width - 80) / 56);
      const panels = new THREE.InstancedMesh(panelGeo, trimMat, panelCount);
      const dummy = new THREE.Object3D();
      for (let i = 0; i < panelCount; i++) {
        dummy.position.set(58 + i * 56, H * 0.5 + 0.5, z + d + 0.4);
        dummy.updateMatrix();
        panels.setMatrixAt(i, dummy.matrix);
      }
      panels.receiveShadow = true;
      this.root.add(panels);
    } else if (role === 'side' && H >= 18) {
      const isLeft = cx < arena.width * 0.5;
      const panelGeo = this.track(
        new RoundedBoxGeometry(2.4, H - 9.5, 44, 2, 0.7)
      );
      const panelCount = Math.floor((d - 30) / 56);
      const panels = new THREE.InstancedMesh(panelGeo, trimMat, panelCount);
      const dummy = new THREE.Object3D();
      const innerX = isLeft ? x + w + 0.3 : x - 0.3;
      for (let i = 0; i < panelCount; i++) {
        dummy.position.set(innerX, H * 0.5 + 0.4, z + 38 + i * 56);
        dummy.updateMatrix();
        panels.setMatrixAt(i, dummy.matrix);
      }
      panels.receiveShadow = true;
      this.root.add(panels);
    }
  }

  private buildSofa(
    obs: RectObstacle,
    H: number,
    frameMat: THREE.Material,
    cushionMat: THREE.Material,
    pillowMat: THREE.Material,
    legMat: THREE.Material,
    brassMat: THREE.Material
  ): void {
    const group = new THREE.Group();
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    group.position.set(cx, 0, cz);

    const w = obs.w;
    const d = obs.h;
    const horizontal = w >= d;
    const legH = 4.6;

    // 4 mid-century tapered walnut legs with polished brass ferrules
    const legGeo = this.track(new THREE.CylinderGeometry(2.8, 1.75, legH, 10));
    const tipGeo = this.track(new THREE.CylinderGeometry(2.05, 1.72, 1.5, 10));
    const insetX = Math.max(4, w / 2 - 5.5);
    const insetZ = Math.max(4, d / 2 - 5.5);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(sx * insetX, legH / 2, sz * insetZ);
        leg.castShadow = true;
        const tip = new THREE.Mesh(tipGeo, brassMat);
        tip.position.set(sx * insetX, 0.75, sz * insetZ);
        group.add(leg, tip);
      }
    }

    // Walnut wood under-rail trim
    const woodPlinth = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w - 3, 2.0, d - 3, 2, 0.8)),
      legMat
    );
    woodPlinth.position.y = legH + 0.5;
    group.add(woodPlinth);

    // Upholstered rounded base frame
    const baseH = (H - legH) * 0.52;
    const baseMesh = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(w, baseH, d, 3, 3.8)),
      frameMat
    );
    baseMesh.position.y = legH + 1.0 + baseH / 2;
    baseMesh.castShadow = true;
    baseMesh.receiveShadow = true;
    group.add(baseMesh);

    // Plump segmented seat cushions on top
    const span = horizontal ? w : d;
    const nCush = Math.max(2, Math.round(span / 46));
    const cushH = (H - legH) * 0.56;
    const cushY = legH + baseH + cushH * 0.38;

    for (let i = 0; i < nCush; i++) {
      const cw = horizontal ? (w - 2.6) / nCush - 1.2 : w - 2.8;
      const cd = horizontal ? d - 2.8 : (d - 2.6) / nCush - 1.2;
      const off = -span / 2 + ((i + 0.5) * span) / nCush;

      const cush = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(cw, cushH, cd, 3, 4.4)),
        cushionMat
      );
      cush.position.set(horizontal ? off : 0, cushY, horizontal ? 0 : off);
      cush.castShadow = true;
      cush.receiveShadow = true;
      group.add(cush);

      const btn = new THREE.Mesh(
        this.track(new THREE.SphereGeometry(1.75, 8, 6)),
        frameMat
      );
      btn.scale.set(1, 0.42, 1);
      btn.position.set(
        horizontal ? off : 0,
        cushY + cushH * 0.46,
        horizontal ? 0 : off
      );
      group.add(btn);
    }

    // Soft outer backrest bolster rail
    const outerIsLeft = cx < 600;
    const outerIsTop = cz < 450;
    if (horizontal) {
      const backZ = outerIsTop ? -d / 2 + 4.8 : d / 2 - 4.8;
      const bolster = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(w - 1.5, 8.2, 9.6, 3, 4.2)),
        frameMat
      );
      bolster.position.set(0, H + 1.8, backZ);
      bolster.castShadow = true;
      bolster.receiveShadow = true;
      group.add(bolster);
    } else {
      const backX = outerIsLeft ? -w / 2 + 4.8 : w / 2 - 4.8;
      const bolster = new THREE.Mesh(
        this.track(new RoundedBoxGeometry(9.6, 8.2, d - 1.5, 3, 4.2)),
        frameMat
      );
      bolster.position.set(backX, H + 1.8, 0);
      bolster.castShadow = true;
      bolster.receiveShadow = true;
      group.add(bolster);
    }

    // Plump golden-mustard throw pillow
    const pillow = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(15.5, 8.0, 13.5, 3, 3.5)),
      pillowMat
    );
    if (horizontal) {
      pillow.position.set((outerIsLeft ? 1 : -1) * (w / 2 - 14), H + 1.6, 0);
      pillow.rotation.set(0.2, 0.28, -0.16);
    } else {
      pillow.position.set(0, H + 1.6, (outerIsTop ? -1 : 1) * (d / 2 - 14));
      pillow.rotation.set(0.22, -0.22, 0.14);
    }
    pillow.castShadow = true;
    pillow.receiveShadow = true;
    group.add(pillow);

    this.root.add(group);
  }

  private buildCatTree(
    obs: RectObstacle,
    H: number,
    carpetMat: THREE.Material,
    carpetTrimMat: THREE.Material,
    sisalMat: THREE.Material,
    bedRimMat: THREE.Material,
    bedCushionMat: THREE.Material
  ): void {
    const group = new THREE.Group();
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    group.position.set(cx, 1.2, cz);

    const baseH = 7;
    const base = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, baseH, obs.h, 3, 3.2)),
      carpetTrimMat
    );
    base.position.y = baseH / 2;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const baseTop = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 4.5, 2.4, obs.h - 4.5, 2, 1.1)),
      carpetMat
    );
    baseTop.position.y = baseH + 0.5;
    baseTop.receiveShadow = true;
    group.add(baseTop);

    const mainPostR = 12.8;
    const mainPostH = H - baseH - 4;
    const mainPost = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(mainPostR, mainPostR, mainPostH, 22)),
      sisalMat
    );
    mainPost.position.set(0, baseH + mainPostH / 2, -6);
    mainPost.castShadow = true;
    mainPost.receiveShadow = true;
    group.add(mainPost);

    const subPostH = (H - baseH) * 0.54;
    const subPost = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(8.8, 8.8, subPostH, 16)),
      sisalMat
    );
    subPost.position.set(8, baseH + subPostH / 2, 20);
    subPost.castShadow = true;
    subPost.receiveShadow = true;
    group.add(subPost);

    const midStep = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(35, 4.8, 33, 3, 2.2)),
      carpetMat
    );
    midStep.position.set(9, baseH + subPostH + 1.8, 21);
    midStep.castShadow = true;
    midStep.receiveShadow = true;
    group.add(midStep);

    const platH = 5.8;
    const platform = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w - 3, platH, obs.h - 9, 3, 2.6)),
      carpetMat
    );
    platform.position.set(0, H - platH / 2, -2);
    platform.castShadow = true;
    platform.receiveShadow = true;
    group.add(platform);

    const topPostH = 10.5;
    const topPost = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(6.8, 6.8, topPostH, 14)),
      sisalMat
    );
    topPost.position.set(0, H + topPostH / 2 - 1, -4);
    topPost.castShadow = true;
    group.add(topPost);

    const bedY = H + topPostH + 1.5;
    const bedR = 20;
    const torus = new THREE.Mesh(
      this.track(new THREE.TorusGeometry(bedR, 6.0, 16, 30)),
      bedRimMat
    );
    torus.rotation.x = Math.PI / 2;
    torus.scale.set(1, 1, 0.78);
    torus.position.set(0, bedY, -4);
    torus.castShadow = true;
    torus.receiveShadow = true;
    group.add(torus);

    const innerCushion = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(bedR * 0.84, 18, 12)),
      bedCushionMat
    );
    innerCushion.scale.set(1, 0.3, 1);
    innerCushion.position.set(0, bedY - 0.8, -4);
    innerCushion.receiveShadow = true;
    group.add(innerCushion);

    const pivot = new THREE.Group();
    pivot.position.set(bedR + 2.5, bedY - 2, -2);
    const cordLen = 17;
    const cord = new THREE.Mesh(
      this.track(new THREE.CylinderGeometry(0.55, 0.55, cordLen, 6)),
      this.track(new THREE.MeshBasicMaterial({ color: 0xffffff }))
    );
    cord.position.y = -cordLen / 2;
    const ball = new THREE.Mesh(
      this.track(new THREE.SphereGeometry(4.6, 12, 10)),
      this.track(
        new THREE.MeshPhysicalMaterial({
          color: '#ff6ca5',
          roughness: 0.88,
          sheen: 0.9,
          sheenColor: new THREE.Color('#ffd0e3'),
        })
      )
    );
    ball.position.y = -cordLen - 2;
    ball.castShadow = true;
    pivot.add(cord, ball);
    group.add(pivot);

    this.pomPoms.push({
      pivot,
      cord,
      ball,
      seed: obs.x * 0.13 + obs.y * 0.07,
    });

    this.root.add(group);
  }

  private buildCardboardBox(
    obs: RectObstacle,
    H: number,
    materials: THREE.Material[],
    tapeGlossMat: THREE.Material
  ): void {
    const cx = obs.x + obs.w / 2;
    const cz = obs.y + obs.h / 2;
    const group = new THREE.Group();
    group.position.set(cx, H / 2 + 1.2, cz);

    const outerRound = new THREE.Mesh(
      this.track(new RoundedBoxGeometry(obs.w, H, obs.h, 3, 2.8)),
      this.track(
        new THREE.MeshStandardMaterial({
          color: '#c88e50',
          roughness: 0.8,
        })
      )
    );
    outerRound.castShadow = true;
    outerRound.receiveShadow = true;
    group.add(outerRound);

    const innerTextured = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(obs.w - 3.2, H + 0.35, obs.h - 3.2)),
      materials
    );
    innerTextured.receiveShadow = true;
    group.add(innerTextured);

    const sideTextured = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(obs.w + 0.3, H - 3.0, obs.h - 4.0)),
      materials
    );
    sideTextured.receiveShadow = true;
    group.add(sideTextured);

    const frontTextured = new THREE.Mesh(
      this.track(new THREE.BoxGeometry(obs.w - 4.0, H - 3.0, obs.h + 0.3)),
      materials
    );
    frontTextured.receiveShadow = true;
    group.add(frontTextured);

    // Glossy clearcoat packing-tape strip across the top & flaps
    const tapeTop = new THREE.Mesh(
      this.track(new THREE.PlaneGeometry(9.5, obs.h - 1.5)),
      tapeGlossMat
    );
    tapeTop.rotation.x = -Math.PI / 2;
    tapeTop.position.y = H / 2 + 0.25;
    group.add(tapeTop);

    this.root.add(group);
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.disposables.length = 0;
  }
}
