import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { Crosshair, DoorOpen, Volume2, VolumeX, Smartphone, Mouse, Gavel, Sparkles } from 'lucide-react';
import type { DifficultyLevel, EthicsScenario } from '../types/game.ts';
import { soundSynth } from '../utils/sound.ts';

interface CourtroomFPSCanvasProps {
  scenario: EthicsScenario;
  stageIndex: number;
  totalStages: number;
  difficulty: DifficultyLevel;
  stageSolved: boolean;
  isModalOpen: boolean;
  isPaused: boolean;
  onShootStats: (hit: boolean) => void;
  onDroneDestroyed: (remaining: number) => void;
  onOpenTrial: (preselectedChoiceIndex?: number) => void;
  onEnterEscapeGate: () => void;
}

interface DroneEntity {
  id: string;
  group: THREE.Group;
  ring: THREE.Mesh;
  core: THREE.Mesh;
  hitMeshes: THREE.Object3D[];
  hp: number;
  maxHp: number;
  basePos: THREE.Vector3;
  phase: number;
  speed: number;
  flashTimer: number;
  alive: boolean;
}

interface LaserBolt {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
}

// Reusable module-scope math objects (Zero GC in render loop)
const _raycaster = new THREE.Raycaster();
const _centerNdc = new THREE.Vector2(0, 0);
const _forward = new THREE.Vector3();
const _right = new THREE.Vector3();
const _move = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _tmpVec = new THREE.Vector3();
const _tmpVec2 = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createCourtroomFloorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#141c2f';
  ctx.fillRect(0, 0, 512, 512);

  // Subtle tile bevel
  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 6;
  ctx.strokeRect(3, 3, 506, 506);

  // Inner brass/azure judicial grid line
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, 464, 464);

  // Diagonal subtle accents
  ctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
  ctx.fillRect(0, 0, 256, 256);
  ctx.fillRect(256, 256, 256, 256);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 10);
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createHazardDoorTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 512, 512);

  // Brushed metallic vertical seams
  ctx.fillStyle = '#273549';
  ctx.fillRect(24, 24, 464, 464);

  // Hazard stripe band at bottom
  ctx.save();
  ctx.beginPath();
  ctx.rect(24, 410, 464, 48);
  ctx.clip();
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(24, 410, 464, 48);
  ctx.fillStyle = '#f59e0b';
  for (let x = -60; x < 580; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 458);
    ctx.lineTo(x + 24, 458);
    ctx.lineTo(x + 48, 410);
    ctx.lineTo(x + 24, 410);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Security shield emblem
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.45)';
  ctx.lineWidth = 5;
  ctx.strokeRect(48, 56, 416, 320);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAnisotropy;
  return tex;
}

function createBadgeTexture(text: string, bgHex: string, borderHex: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 144;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = bgHex;
  ctx.beginPath();
  ctx.roundRect(8, 8, 496, 128, 22);
  ctx.fill();

  ctx.strokeStyle = borderHex;
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 42px "Noto Sans KR", "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 74, 456);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createChoiceTargetTexture(label: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.roundRect(10, 10, 236, 236, 28);
  ctx.fill();

  ctx.strokeStyle = '#38bdf8';
  ctx.lineWidth = 8;
  ctx.stroke();

  ctx.fillStyle = '#38bdf8';
  ctx.font = '800 96px "Outfit", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 104);

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'bold 26px "Noto Sans KR", sans-serif';
  ctx.fillText(subtitle, 128, 194, 210);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export const CourtroomFPSCanvas: React.FC<CourtroomFPSCanvasProps> = ({
  scenario,
  stageIndex,
  totalStages,
  difficulty,
  stageSolved,
  isModalOpen,
  isPaused,
  onShootStats,
  onDroneDestroyed,
  onOpenTrial,
  onEnterEscapeGate,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [touchMode, setTouchMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  });
  const [muted, setMuted] = useState(false);
  const [dronesLeft, setDronesLeft] = useState(scenario.droneCount);
  const [hitMarker, setHitMarker] = useState<'none' | 'hit' | 'kill'>('none');
  const [crosshairTargetLabel, setCrosshairTargetLabel] = useState<string | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);
  const [joystickVisual, setJoystickVisual] = useState({ active: false, dx: 0, dy: 0 });

  // Latest callbacks & reactive props kept in refs so WebGL mount runs once cleanly
  const propsRef = useRef({
    scenario,
    stageIndex,
    totalStages,
    difficulty,
    stageSolved,
    isModalOpen,
    isPaused,
    onShootStats,
    onDroneDestroyed,
    onOpenTrial,
    onEnterEscapeGate,
  });
  propsRef.current = {
    scenario,
    stageIndex,
    totalStages,
    difficulty,
    stageSolved,
    isModalOpen,
    isPaused,
    onShootStats,
    onDroneDestroyed,
    onOpenTrial,
    onEnterEscapeGate,
  };

  // Input state refs shared between DOM/Touch handlers and Three.js tick loop
  const inputRef = useRef({
    keys: new Set<string>(),
    joyX: 0,
    joyY: 0,
    yaw: 0,
    pitch: -0.02,
    jumpRequested: false,
    fireRequested: false,
    draggingLook: false,
    lastPointerX: 0,
    lastPointerY: 0,
    lookTouchId: null as number | null,
    lastLookTouchX: 0,
    lastLookTouchY: 0,
    joyTouchId: null as number | null,
    joyOriginX: 0,
    joyOriginY: 0,
  });

  const stageApiRef = useRef<{
    rebuildStage: (scn: EthicsScenario, diff: DifficultyLevel) => void;
    fireBlaster: () => void;
    requestLock: () => void;
  } | null>(null);

  const hitMarkerTimerRef = useRef<number | null>(null);

  const triggerHitMarker = (kind: 'hit' | 'kill') => {
    setHitMarker(kind);
    if (hitMarkerTimerRef.current) window.clearTimeout(hitMarkerTimerRef.current);
    hitMarkerTimerRef.current = window.setTimeout(() => setHitMarker('none'), 180);
  };

  // Rebuild 3D drones & reset player position whenever stage scenario changes
  useEffect(() => {
    setDronesLeft(scenario.droneCount);
    stageApiRef.current?.rebuildStage(scenario, difficulty);
  }, [scenario.id, difficulty]);

  // Release pointer lock when modal opens so user can click choices/type reasoning
  useEffect(() => {
    if (isModalOpen || isPaused) {
      if (document.pointerLockElement) {
        document.exitPointerLock?.();
      }
    }
  }, [isModalOpen, isPaused]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('3D 그래픽(WebGL)을 초기화할 수 없습니다. 브라우저 설정을 확인해 주세요.');
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

    const canvas = renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    container.appendChild(canvas);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b1222);
    scene.fog = new THREE.FogExp2(0x0b1222, 0.022);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTex = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(
      72,
      (container.clientWidth || window.innerWidth) / (container.clientHeight || window.innerHeight),
      0.1,
      120,
    );
    camera.position.set(0, 1.7, 11.5);
    scene.add(camera);

    // --- 3-Point Judicial Lighting Rig ---
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x1e293b, 0.75);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.65);
    keyLight.position.set(8, 16, 10);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 48;
    keyLight.shadow.camera.left = -18;
    keyLight.shadow.camera.right = 18;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.9);
    rimLight.position.set(-10, 10, -14);
    scene.add(rimLight);

    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const disposables: Array<{ dispose: () => void }> = [envTex];

    // --- Courtroom Architecture (Floor, Walls, Columns) ---
    const floorTex = createCourtroomFloorTexture(maxAniso);
    disposables.push(floorTex);
    const floorGeo = new THREE.PlaneGeometry(34, 38);
    const floorMat = new THREE.MeshStandardMaterial({
      map: floorTex,
      roughness: 0.35,
      metalness: 0.15,
    });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    scene.add(floor);
    disposables.push(floorGeo, floorMat);

    // Center aisle brass runner carpet
    const aisleGeo = new THREE.BoxGeometry(3.8, 0.02, 26);
    const aisleMat = new THREE.MeshStandardMaterial({
      color: 0x0f2942,
      roughness: 0.75,
      metalness: 0.1,
    });
    const aisle = new THREE.Mesh(aisleGeo, aisleMat);
    aisle.position.set(0, 0.012, 1.5);
    aisle.receiveShadow = true;
    scene.add(aisle);
    disposables.push(aisleGeo, aisleMat);

    // Walls
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x162033, roughness: 0.72, metalness: 0.12 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xd4a64a, roughness: 0.25, metalness: 0.85 });
    const ceilingMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85, metalness: 0.1 });
    disposables.push(wallMat, trimMat, ceilingMat);

    const wallSpecs = [
      { w: 34, h: 10, d: 0.8, x: 0, y: 5, z: -17.5 },
      { w: 34, h: 10, d: 0.8, x: 0, y: 5, z: 17.5 },
      { w: 0.8, h: 10, d: 35, x: -16.5, y: 5, z: 0 },
      { w: 0.8, h: 10, d: 35, x: 16.5, y: 5, z: 0 },
    ];
    wallSpecs.forEach((ws) => {
      const g = new THREE.BoxGeometry(ws.w, ws.h, ws.d);
      const m = new THREE.Mesh(g, wallMat);
      m.position.set(ws.x, ws.y, ws.z);
      m.receiveShadow = true;
      scene.add(m);
      disposables.push(g);
    });

    // Overhead skylit ceiling ring
    const ceilGeo = new THREE.PlaneGeometry(34, 36);
    const ceil = new THREE.Mesh(ceilGeo, ceilingMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = 10;
    scene.add(ceil);
    disposables.push(ceilGeo);

    // Architectural Columns (6 fluted pillars along left/right)
    const colGeo = new THREE.CylinderGeometry(0.55, 0.65, 9.8, 12);
    const colCapGeo = new THREE.BoxGeometry(1.5, 0.45, 1.5);
    disposables.push(colGeo, colCapGeo);
    [-11, -3, 5].forEach((zPos) => {
      [-13.2, 13.2].forEach((xPos) => {
        const colGroup = new THREE.Group();
        colGroup.position.set(xPos, 0, zPos);
        const shaft = new THREE.Mesh(colGeo, wallMat);
        shaft.position.y = 4.9;
        shaft.castShadow = true;
        const base = new THREE.Mesh(colCapGeo, trimMat);
        base.position.y = 0.22;
        const cap = new THREE.Mesh(colCapGeo, trimMat);
        cap.position.y = 9.55;
        colGroup.add(shaft, base, cap);
        scene.add(colGroup);
      });
    });

    // --- Composite Model 1: AI Judge Pedestal & Scales Hologram (7+ parts) ---
    const judgeGroup = new THREE.Group();
    judgeGroup.position.set(0, 0, -9.2);
    const plinthGeo = new THREE.CylinderGeometry(3.2, 3.6, 0.45, 8);
    const deskGeo = new THREE.CylinderGeometry(2.3, 2.5, 1.15, 8);
    const deskMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.4 });
    const holoMat = new THREE.MeshPhysicalMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.65,
      roughness: 0.15,
      metalness: 0.2,
      transparent: true,
      opacity: 0.88,
    });
    disposables.push(plinthGeo, deskGeo, deskMat, holoMat);

    const plinth = new THREE.Mesh(plinthGeo, wallMat);
    plinth.position.y = 0.225;
    plinth.receiveShadow = true;
    const desk = new THREE.Mesh(deskGeo, deskMat);
    desk.position.y = 1.02;
    desk.castShadow = true;
    const brassRingGeo = new THREE.TorusGeometry(2.35, 0.06, 10, 32);
    const brassRing = new THREE.Mesh(brassRingGeo, trimMat);
    brassRing.rotation.x = Math.PI / 2;
    brassRing.position.y = 1.62;
    disposables.push(brassRingGeo);

    // Judge Hologram Core & Judicial Scales
    const aiCoreGeo = new THREE.OctahedronGeometry(0.65, 0);
    const aiCore = new THREE.Mesh(aiCoreGeo, holoMat);
    aiCore.position.y = 3.1;
    aiCore.userData.action = 'openTrial';

    const scaleBeamGroup = new THREE.Group();
    scaleBeamGroup.position.y = 4.25;
    const beamGeo = new THREE.BoxGeometry(2.6, 0.08, 0.08);
    const panGeo = new THREE.CylinderGeometry(0.42, 0.28, 0.12, 16);
    const rodGeo = new THREE.CylinderGeometry(0.025, 0.025, 0.7, 8);
    const beamMesh = new THREE.Mesh(beamGeo, trimMat);
    const leftRod = new THREE.Mesh(rodGeo, trimMat);
    leftRod.position.set(-1.15, -0.35, 0);
    const rightRod = new THREE.Mesh(rodGeo, trimMat);
    rightRod.position.set(1.15, -0.35, 0);
    const leftPan = new THREE.Mesh(panGeo, holoMat);
    leftPan.position.set(-1.15, -0.72, 0);
    const rightPan = new THREE.Mesh(panGeo, holoMat);
    rightPan.position.set(1.15, -0.72, 0);
    scaleBeamGroup.add(beamMesh, leftRod, rightRod, leftPan, rightPan);
    disposables.push(aiCoreGeo, beamGeo, panGeo, rodGeo);

    const judgeLabelTex = createBadgeTexture('AI 재판소 심판대 (클릭/사격)', '#0c4a6e', '#38bdf8');
    const judgeLabelMat = new THREE.SpriteMaterial({ map: judgeLabelTex, transparent: true });
    const judgeLabelSprite = new THREE.Sprite(judgeLabelMat);
    judgeLabelSprite.position.set(0, 5.2, 0);
    judgeLabelSprite.scale.set(3.8, 1.05, 1);
    disposables.push(judgeLabelTex, judgeLabelMat);

    // Invisible easier click hitbox for Judge Bench
    const judgeHitGeo = new THREE.BoxGeometry(3.8, 3.6, 3.2);
    const judgeHitMat = new THREE.MeshBasicMaterial({ visible: false });
    const judgeHitBox = new THREE.Mesh(judgeHitGeo, judgeHitMat);
    judgeHitBox.position.y = 2.6;
    judgeHitBox.userData = { action: 'openTrial', label: 'AI 재판소 심판대' };
    disposables.push(judgeHitGeo, judgeHitMat);

    judgeGroup.add(plinth, desk, brassRing, aiCore, scaleBeamGroup, judgeLabelSprite, judgeHitBox);
    scene.add(judgeGroup);

    // --- Composite Model 2: Escape Security Blast Gate (North Wall) ---
    const gateGroup = new THREE.Group();
    gateGroup.position.set(0, 0, -16.6);
    const doorTex = createHazardDoorTexture(maxAniso);
    const doorMat = new THREE.MeshStandardMaterial({ map: doorTex, roughness: 0.45, metalness: 0.6 });
    const gateFrameMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.35, metalness: 0.75 });
    const beaconMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xef4444,
      emissiveIntensity: 1.5,
      roughness: 0.2,
    });
    disposables.push(doorTex, doorMat, gateFrameMat, beaconMat);

    const framePostGeo = new THREE.BoxGeometry(0.8, 5.4, 1.2);
    const frameTopGeo = new THREE.BoxGeometry(6.8, 0.9, 1.3);
    const beaconGeo = new THREE.BoxGeometry(4.4, 0.28, 0.35);
    const leftPost = new THREE.Mesh(framePostGeo, gateFrameMat);
    leftPost.position.set(-2.9, 2.7, 0);
    const rightPost = new THREE.Mesh(framePostGeo, gateFrameMat);
    rightPost.position.set(2.9, 2.7, 0);
    const topLintel = new THREE.Mesh(frameTopGeo, gateFrameMat);
    topLintel.position.set(0, 5.3, 0);
    const statusBeacon = new THREE.Mesh(beaconGeo, beaconMat);
    statusBeacon.position.set(0, 5.1, 0.6);

    const doorPanelGeo = new THREE.BoxGeometry(2.55, 4.75, 0.4);
    const leftDoor = new THREE.Mesh(doorPanelGeo, doorMat);
    leftDoor.position.set(-1.28, 2.38, 0);
    const rightDoor = new THREE.Mesh(doorPanelGeo, doorMat);
    rightDoor.position.set(1.28, 2.38, 0);

    // Glowing escape portal backdrop behind the doors
    const portalGeo = new THREE.PlaneGeometry(5.0, 4.75);
    const portalMat = new THREE.MeshBasicMaterial({ color: 0x10b981, side: THREE.DoubleSide });
    const portalMesh = new THREE.Mesh(portalGeo, portalMat);
    portalMesh.position.set(0, 2.38, -0.35);

    const gateLabelTex = createBadgeTexture('탈출 보안 게이트', '#1e293b', '#f59e0b');
    const gateLabelMat = new THREE.SpriteMaterial({ map: gateLabelTex, transparent: true });
    const gateLabelSprite = new THREE.Sprite(gateLabelMat);
    gateLabelSprite.position.set(0, 6.3, 0.4);
    gateLabelSprite.scale.set(3.4, 0.95, 1);

    disposables.push(framePostGeo, frameTopGeo, beaconGeo, doorPanelGeo, portalGeo, portalMat, gateLabelTex, gateLabelMat);
    gateGroup.add(leftPost, rightPost, topLintel, statusBeacon, leftDoor, rightDoor, portalMesh, gateLabelSprite);
    scene.add(gateGroup);

    // --- Composite Model 3: 3D Choice Verdict Targets [A], [B], [C] ---
    const choiceTargetHitBoxes: THREE.Object3D[] = [];
    const choiceMeshes: THREE.Mesh[] = [];
    const choiceOffsets = [-5.8, 0, 5.8];
    const choiceZOffsets = [-11.8, -13.2, -11.8];
    const choicePedGeo = new THREE.CylinderGeometry(0.65, 0.8, 1.3, 12);
    const choiceBoardGeo = new THREE.BoxGeometry(1.5, 1.5, 0.16);
    disposables.push(choicePedGeo, choiceBoardGeo);

    (['A', 'B', 'C'] as const).forEach((lbl, idx) => {
      const cGroup = new THREE.Group();
      cGroup.position.set(choiceOffsets[idx], 0, choiceZOffsets[idx]);
      const ped = new THREE.Mesh(choicePedGeo, deskMat);
      ped.position.y = 0.65;
      const tex = createChoiceTargetTexture(lbl, '선택지 사격');
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        emissive: 0x0284c7,
        emissiveIntensity: 0.25,
        roughness: 0.25,
        metalness: 0.3,
      });
      const board = new THREE.Mesh(choiceBoardGeo, mat);
      board.position.y = 2.35;
      board.userData = { action: 'choiceTarget', choiceIndex: idx, label: `판결 선택지 [${lbl}]` };
      disposables.push(tex, mat);

      choiceMeshes.push(board);
      choiceTargetHitBoxes.push(board);
      cGroup.add(ped, board);
      scene.add(cGroup);
    });

    // --- Composite Model 4: First-Person Truth Pulse Blaster (Camera Viewmodel) ---
    const blasterGroup = new THREE.Group();
    blasterGroup.position.set(0.32, -0.27, -0.52);

    const gunBodyMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.35, metalness: 0.78 });
    const gunBrassMat = new THREE.MeshStandardMaterial({ color: 0xd4a64a, roughness: 0.22, metalness: 0.9 });
    const gunEnergyMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.8,
      roughness: 0.15,
    });
    const muzzleMat = new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0 });
    disposables.push(gunBodyMat, gunBrassMat, gunEnergyMat, muzzleMat);

    const receiverGeo = new THREE.BoxGeometry(0.11, 0.13, 0.44);
    const barrelGeo = new THREE.CylinderGeometry(0.026, 0.032, 0.36, 10);
    const shroudGeo = new THREE.BoxGeometry(0.07, 0.06, 0.28);
    const sightGeo = new THREE.TorusGeometry(0.028, 0.006, 8, 20);
    const gripGeo = new THREE.BoxGeometry(0.08, 0.16, 0.09);
    const muzzleGeo = new THREE.SphereGeometry(0.07, 8, 8);
    disposables.push(receiverGeo, barrelGeo, shroudGeo, sightGeo, gripGeo, muzzleGeo);

    const receiver = new THREE.Mesh(receiverGeo, gunBodyMat);
    const barrel = new THREE.Mesh(barrelGeo, gunEnergyMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.025, -0.32);
    const shroud = new THREE.Mesh(shroudGeo, gunBrassMat);
    shroud.position.set(0, 0.04, -0.2);
    const sight = new THREE.Mesh(sightGeo, gunEnergyMat);
    sight.position.set(0, 0.105, -0.06);
    const grip = new THREE.Mesh(gripGeo, gunBodyMat);
    grip.position.set(0, -0.11, 0.12);
    grip.rotation.x = 0.28;
    const muzzleFlash = new THREE.Mesh(muzzleGeo, muzzleMat);
    muzzleFlash.position.set(0, 0.025, -0.54);

    blasterGroup.add(receiver, barrel, shroud, sight, grip, muzzleFlash);
    camera.add(blasterGroup);

    // --- Dynamic Drones, Laser Bolts & Particles ---
    const drones: DroneEntity[] = [];
    const droneGroupContainer = new THREE.Group();
    scene.add(droneGroupContainer);

    const bolts: LaserBolt[] = [];
    const boltGeo = new THREE.CylinderGeometry(0.035, 0.035, 0.75, 6);
    boltGeo.rotateX(Math.PI / 2);
    const boltMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8 });
    disposables.push(boltGeo, boltMat);

    const particles: BurstParticle[] = [];
    const partGeo = new THREE.OctahedronGeometry(0.11, 0);
    const partMat = new THREE.MeshBasicMaterial({ color: 0xf59e0b });
    disposables.push(partGeo, partMat);

    let recoilOffset = 0;
    let muzzleFlashTimer = 0;
    let walkPhase = 0;
    let verticalVelocity = 0;
    let isGrounded = true;
    let gateTriggered = false;
    let gateOpenAmount = 0;

    function clearDrones() {
      drones.forEach((d) => {
        droneGroupContainer.remove(d.group);
        d.group.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            const mesh = obj as THREE.Mesh;
            mesh.geometry.dispose();
            if (Array.isArray(mesh.material)) mesh.material.forEach((m) => m.dispose());
            else mesh.material.dispose();
          } else if ((obj as THREE.Sprite).isSprite) {
            const sp = obj as THREE.Sprite;
            sp.material.map?.dispose();
            sp.material.dispose();
          }
        });
      });
      drones.length = 0;
    }

    function buildDronesForStage(scn: EthicsScenario, diff: DifficultyLevel) {
      clearDrones();
      gateTriggered = false;
      gateOpenAmount = 0;
      camera.position.set(0, 1.7, 11.5);
      inputRef.current.yaw = 0;
      inputRef.current.pitch = -0.02;
      verticalVelocity = 0;
      isGrounded = true;

      const count = Math.max(1, Math.min(8, scn.droneCount));
      const hp = diff === 'HARD' ? 3 : diff === 'NORMAL' ? 2 : 1;
      const speedMult = diff === 'HARD' ? 1.45 : diff === 'NORMAL' ? 1.05 : 0.75;

      for (let i = 0; i < count; i++) {
        const dGroup = new THREE.Group();
        const angle = ((i + 0.5) / count) * Math.PI - Math.PI / 2;
        const radius = 5.5 + (i % 2) * 3.0;
        const bx = Math.sin(angle) * radius * 1.45;
        const bz = -1.5 + Math.cos(angle) * 3.2 - (i % 2) * 2.0;
        const by = 2.1 + (i % 3) * 0.65;
        dGroup.position.set(bx, by, bz);

        const coreMat = new THREE.MeshStandardMaterial({
          color: 0xe11d48,
          emissive: 0x9f1239,
          emissiveIntensity: 0.7,
          roughness: 0.25,
          metalness: 0.65,
        });
        const shieldMat = new THREE.MeshStandardMaterial({
          color: 0xf59e0b,
          roughness: 0.2,
          metalness: 0.9,
        });
        const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfef08a });

        const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.55, 0), coreMat);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.82, 0.07, 8, 24), shieldMat);
        ring.rotation.x = Math.PI / 3;
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 10), eyeMat);
        eye.position.z = 0.45;
        const leftFin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.55), shieldMat);
        leftFin.position.set(-0.72, 0, 0);
        const rightFin = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.55), shieldMat);
        rightFin.position.set(0.72, 0, 0);

        const labelTex = createBadgeTexture(scn.droneLabel, '#7f1d1d', '#fb7185');
        const labelMat = new THREE.SpriteMaterial({ map: labelTex, transparent: true });
        const sprite = new THREE.Sprite(labelMat);
        sprite.position.set(0, 1.22, 0);
        sprite.scale.set(2.5, 0.72, 1);

        // Generous invisible hitbox for responsive PC & mobile aiming
        const hitbox = new THREE.Mesh(
          new THREE.SphereGeometry(1.05, 8, 8),
          new THREE.MeshBasicMaterial({ visible: false }),
        );

        const droneId = `drone-${i}`;
        const hitMeshes: THREE.Object3D[] = [core, ring, hitbox];
        hitMeshes.forEach((hm) => {
          hm.userData = { action: 'drone', droneId, label: scn.droneLabel };
        });

        dGroup.add(core, ring, eye, leftFin, rightFin, sprite, hitbox);
        droneGroupContainer.add(dGroup);

        drones.push({
          id: droneId,
          group: dGroup,
          ring,
          core,
          hitMeshes,
          hp,
          maxHp: hp,
          basePos: new THREE.Vector3(bx, by, bz),
          phase: i * 1.4,
          speed: speedMult * (0.9 + (i % 3) * 0.25),
          flashTimer: 0,
          alive: true,
        });
      }
      setDronesLeft(count);
    }

    function spawnExplosion(pos: THREE.Vector3) {
      for (let i = 0; i < 12; i++) {
        const mesh = new THREE.Mesh(partGeo, partMat);
        mesh.position.copy(pos);
        const vel = new THREE.Vector3(
          (Math.random() - 0.5) * 7,
          Math.random() * 5 + 1,
          (Math.random() - 0.5) * 7,
        );
        scene.add(mesh);
        particles.push({ mesh, velocity: vel, life: 0.55 });
      }
    }

    function fireBlaster() {
      const { isModalOpen: modalOpen, isPaused: paused, stageSolved: solved } = propsRef.current;
      if (modalOpen || paused) return;

      soundSynth.playLaserShot();
      recoilOffset = 0.14;
      muzzleFlashTimer = 0.065;

      // Spawn visible laser bolt from muzzle toward crosshair ray
      camera.getWorldDirection(_forward);
      _tmpVec.set(0.28, -0.22, -0.7).applyQuaternion(camera.quaternion).add(camera.position);
      const boltMesh = new THREE.Mesh(boltGeo, boltMat);
      boltMesh.position.copy(_tmpVec);
      boltMesh.quaternion.copy(camera.quaternion);
      scene.add(boltMesh);
      bolts.push({
        mesh: boltMesh,
        velocity: _forward.clone().multiplyScalar(58),
        life: 0.55,
      });

      // Raycast from screen center (crosshair)
      _raycaster.setFromCamera(_centerNdc, camera);
      const activeDroneMeshes: THREE.Object3D[] = [];
      drones.forEach((d) => {
        if (d.alive) activeDroneMeshes.push(...d.hitMeshes);
      });

      const targets: THREE.Object3D[] = [...activeDroneMeshes, judgeHitBox];
      const aliveCount = drones.filter((d) => d.alive).length;
      if (aliveCount === 0 && !solved) {
        targets.push(...choiceTargetHitBoxes);
      }

      const hits = _raycaster.intersectObjects(targets, false);
      if (hits.length > 0) {
        const hitObj = hits[0].object;
        const action = hitObj.userData?.action;
        if (action === 'drone') {
          const targetDrone = drones.find((d) => d.id === hitObj.userData.droneId && d.alive);
          if (targetDrone) {
            targetDrone.hp -= 1;
            targetDrone.flashTimer = 0.12;
            propsRef.current.onShootStats(true);
            if (targetDrone.hp <= 0) {
              targetDrone.alive = false;
              targetDrone.group.visible = false;
              spawnExplosion(targetDrone.group.position);
              soundSynth.playDroneShatter();
              triggerHitMarker('kill');
              const remaining = drones.filter((d) => d.alive).length;
              setDronesLeft(remaining);
              propsRef.current.onDroneDestroyed(remaining);
            } else {
              soundSynth.playDroneHit();
              triggerHitMarker('hit');
            }
            return;
          }
        } else if (action === 'choiceTarget' && aliveCount === 0 && !solved) {
          soundSynth.playDroneHit();
          triggerHitMarker('kill');
          propsRef.current.onShootStats(true);
          propsRef.current.onOpenTrial(hitObj.userData.choiceIndex);
          return;
        } else if (action === 'openTrial') {
          soundSynth.playDroneHit();
          propsRef.current.onOpenTrial();
          return;
        }
      }

      // Soft mobile aim-assist check if direct ray missed on touch mode
      if (touchMode && aliveCount > 0) {
        let bestDrone: DroneEntity | null = null;
        let bestDot = 0.992; // ~7.2 degree cone
        for (const d of drones) {
          if (!d.alive) continue;
          _tmpVec2.copy(d.group.position).sub(camera.position).normalize();
          const dot = _forward.dot(_tmpVec2);
          if (dot > bestDot) {
            bestDot = dot;
            bestDrone = d;
          }
        }
        if (bestDrone) {
          bestDrone.hp -= 1;
          bestDrone.flashTimer = 0.12;
          propsRef.current.onShootStats(true);
          if (bestDrone.hp <= 0) {
            bestDrone.alive = false;
            bestDrone.group.visible = false;
            spawnExplosion(bestDrone.group.position);
            soundSynth.playDroneShatter();
            triggerHitMarker('kill');
            const remaining = drones.filter((d) => d.alive).length;
            setDronesLeft(remaining);
            propsRef.current.onDroneDestroyed(remaining);
          } else {
            soundSynth.playDroneHit();
            triggerHitMarker('hit');
          }
          return;
        }
      }

      propsRef.current.onShootStats(false);
    }

    function requestLock() {
      if (propsRef.current.isModalOpen || propsRef.current.isPaused) return;
      try {
        if (!touchMode && canvas.requestPointerLock) {
          const maybePromise = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
          if (maybePromise && typeof maybePromise.catch === 'function') {
            maybePromise.catch(() => {});
          }
        }
      } catch {
        // Fallback drag look remains active
      }
    }

    stageApiRef.current = {
      rebuildStage: buildDronesForStage,
      fireBlaster,
      requestLock,
    };

    buildDronesForStage(propsRef.current.scenario, propsRef.current.difficulty);

    // Pre-warm shaders on GPU
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // --- Event Listeners (Keyboard, Mouse, PointerLock, Resize) ---
    const onPointerLockChange = () => {
      setPointerLocked(document.pointerLockElement === canvas);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (propsRef.current.isModalOpen || propsRef.current.isPaused) return;
      if (document.pointerLockElement === canvas) {
        inputRef.current.yaw -= e.movementX * 0.0022;
        inputRef.current.pitch = THREE.MathUtils.clamp(
          inputRef.current.pitch - e.movementY * 0.0022,
          -Math.PI / 2.3,
          Math.PI / 2.3,
        );
      } else if (inputRef.current.draggingLook) {
        const dx = e.clientX - inputRef.current.lastPointerX;
        const dy = e.clientY - inputRef.current.lastPointerY;
        inputRef.current.lastPointerX = e.clientX;
        inputRef.current.lastPointerY = e.clientY;
        inputRef.current.yaw -= dx * 0.004;
        inputRef.current.pitch = THREE.MathUtils.clamp(
          inputRef.current.pitch - dy * 0.004,
          -Math.PI / 2.3,
          Math.PI / 2.3,
        );
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (e.target !== canvas) return;
      if (propsRef.current.isModalOpen || propsRef.current.isPaused) return;
      if (document.pointerLockElement === canvas) {
        if (e.button === 0) fireBlaster();
      } else {
        inputRef.current.draggingLook = true;
        inputRef.current.lastPointerX = e.clientX;
        inputRef.current.lastPointerY = e.clientY;
        if (!touchMode) requestLock();
        if (e.button === 0) fireBlaster();
      }
    };

    const onMouseUp = () => {
      inputRef.current.draggingLook = false;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (propsRef.current.isModalOpen || propsRef.current.isPaused) return;
      inputRef.current.keys.add(e.code);
      if (e.code === 'Space') {
        inputRef.current.jumpRequested = true;
      } else if (e.code === 'KeyE') {
        propsRef.current.onOpenTrial();
      } else if (e.code === 'KeyF') {
        fireBlaster();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      inputRef.current.keys.delete(e.code);
    };

    const onResize = () => {
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
    };

    document.addEventListener('pointerlockchange', onPointerLockChange);
    window.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('resize', onResize);
    canvas.addEventListener('webglcontextlost', onContextLost);

    // --- Main Game Loop (with Software-WebGL afterDraw pacing) ---
    const clock = new THREE.Clock();
    let frameId = 0;
    let disposed = false;
    let hoverCheckAccum = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      if (disposed) return;
      const dt = Math.min(clock.getDelta(), 0.08);
      const elapsed = clock.getElapsedTime();
      const { isModalOpen: modalOpen, isPaused: paused, stageSolved: solved } = propsRef.current;

      // Apply camera look
      _euler.set(inputRef.current.pitch, inputRef.current.yaw, 0, 'YXZ');
      camera.quaternion.setFromEuler(_euler);

      // Player movement (WASD + Joystick)
      let isMoving = false;
      if (!modalOpen && !paused) {
        const keys = inputRef.current.keys;
        let forwardInput = 0;
        let strafeInput = 0;
        if (keys.has('KeyW') || keys.has('ArrowUp')) forwardInput += 1;
        if (keys.has('KeyS') || keys.has('ArrowDown')) forwardInput -= 1;
        if (keys.has('KeyD') || keys.has('ArrowRight')) strafeInput += 1;
        if (keys.has('KeyA') || keys.has('ArrowLeft')) strafeInput -= 1;

        forwardInput -= inputRef.current.joyY;
        strafeInput += inputRef.current.joyX;

        if (Math.abs(forwardInput) > 0.05 || Math.abs(strafeInput) > 0.05) {
          isMoving = true;
          _forward.set(0, 0, -1).applyAxisAngle(_up, inputRef.current.yaw);
          _right.set(1, 0, 0).applyAxisAngle(_up, inputRef.current.yaw);
          _move.set(0, 0, 0).addScaledVector(_forward, forwardInput).addScaledVector(_right, strafeInput);
          if (_move.lengthSq() > 1) _move.normalize();
          const moveSpeed = 7.4;
          camera.position.x = THREE.MathUtils.clamp(camera.position.x + _move.x * moveSpeed * dt, -14.5, 14.5);
          camera.position.z = THREE.MathUtils.clamp(camera.position.z + _move.z * moveSpeed * dt, -15.4, 15.2);
        }

        // Jump physics
        if (inputRef.current.jumpRequested && isGrounded) {
          verticalVelocity = 6.2;
          isGrounded = false;
        }
        inputRef.current.jumpRequested = false;

        if (!isGrounded) {
          verticalVelocity -= 18 * dt;
          camera.position.y += verticalVelocity * dt;
          if (camera.position.y <= 1.7) {
            camera.position.y = 1.7;
            verticalVelocity = 0;
            isGrounded = true;
          }
        }

        // Check walking through Escape Gate when unlocked
        if (solved && !gateTriggered && camera.position.z < -13.6 && Math.abs(camera.position.x) < 2.6) {
          gateTriggered = true;
          propsRef.current.onEnterEscapeGate();
        }
      }

      // Animate AI Judge Hologram & Scales
      aiCore.rotation.y += dt * 1.1;
      aiCore.position.y = 3.1 + Math.sin(elapsed * 2.1) * 0.14;
      scaleBeamGroup.rotation.z = Math.sin(elapsed * 1.4) * 0.09;

      // Animate Choice Targets visibility/glow
      const aliveDrones = drones.filter((d) => d.alive).length;
      choiceMeshes.forEach((cm, idx) => {
        cm.position.y = 2.35 + Math.sin(elapsed * 2.2 + idx) * 0.1;
        const mat = cm.material as THREE.MeshStandardMaterial;
        mat.emissiveIntensity = aliveDrones === 0 && !solved ? 0.85 : 0.18;
      });

      // Animate Blast Gate doors
      gateOpenAmount = THREE.MathUtils.damp(gateOpenAmount, solved ? 2.45 : 0, 4.5, dt);
      leftDoor.position.x = -1.28 - gateOpenAmount;
      rightDoor.position.x = 1.28 + gateOpenAmount;
      beaconMat.color.setHex(solved ? 0x10b981 : 0xef4444);
      beaconMat.emissive.setHex(solved ? 0x10b981 : 0xef4444);

      // Animate Hazard Drones
      for (const d of drones) {
        if (!d.alive) continue;
        const t = elapsed * d.speed + d.phase;
        d.group.position.x = d.basePos.x + Math.sin(t) * 1.6;
        d.group.position.y = d.basePos.y + Math.sin(t * 1.7) * 0.35;
        d.group.position.z = d.basePos.z + Math.cos(t * 0.8) * 1.1;
        d.ring.rotation.z += dt * 2.2;
        d.core.rotation.y -= dt * 1.5;

        if (d.flashTimer > 0) {
          d.flashTimer -= dt;
          (d.core.material as THREE.MeshStandardMaterial).emissive.setHex(0xffffff);
        } else {
          (d.core.material as THREE.MeshStandardMaterial).emissive.setHex(0x9f1239);
        }
      }

      // Animate Blaster Viewmodel (walk bob + damped recoil)
      if (isMoving && isGrounded) walkPhase += dt * 10;
      recoilOffset = THREE.MathUtils.damp(recoilOffset, 0, 14, dt);
      blasterGroup.position.x = 0.32 + Math.cos(walkPhase * 0.5) * 0.012;
      blasterGroup.position.y = -0.27 + Math.abs(Math.sin(walkPhase)) * 0.015;
      blasterGroup.position.z = -0.52 + recoilOffset;
      blasterGroup.rotation.x = recoilOffset * 1.2;

      if (muzzleFlashTimer > 0) {
        muzzleFlashTimer -= dt;
        muzzleMat.opacity = 0.9;
      } else {
        muzzleMat.opacity = 0;
      }

      // Update Laser Bolts
      for (let i = bolts.length - 1; i >= 0; i--) {
        const b = bolts[i];
        b.mesh.position.addScaledVector(b.velocity, dt);
        b.life -= dt;
        if (b.life <= 0) {
          scene.remove(b.mesh);
          bolts.splice(i, 1);
        }
      }

      // Update Explosion Particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.velocity.y -= 12 * dt;
        p.mesh.position.addScaledVector(p.velocity, dt);
        p.mesh.rotation.x += dt * 6;
        p.mesh.rotation.y += dt * 6;
        p.life -= dt;
        const s = Math.max(0.01, p.life * 1.8);
        p.mesh.scale.set(s, s, s);
        if (p.life <= 0) {
          scene.remove(p.mesh);
          particles.splice(i, 1);
        }
      }

      // Throttled crosshair target detection label (every 120ms)
      hoverCheckAccum += dt;
      if (hoverCheckAccum > 0.12 && !modalOpen && !paused) {
        hoverCheckAccum = 0;
        _raycaster.setFromCamera(_centerNdc, camera);
        const hoverPool: THREE.Object3D[] = [judgeHitBox];
        drones.forEach((d) => {
          if (d.alive) hoverPool.push(...d.hitMeshes);
        });
        if (aliveDrones === 0 && !solved) hoverPool.push(...choiceTargetHitBoxes);
        const res = _raycaster.intersectObjects(hoverPool, false);
        const lbl = res.length > 0 ? (res[0].object.userData?.label as string | undefined) ?? null : null;
        setCrosshairTargetLabel((prev) => (prev === lbl ? prev : lbl));
      }

      renderer.render(scene, camera);

      if (isSoftwareGl) afterDraw(tick);
      else frameId = requestAnimationFrame(tick);
    }

    if (isSoftwareGl) frameId = window.setTimeout(tick, 16);
    else frameId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      if (document.pointerLockElement === canvas) {
        document.exitPointerLock?.();
      }
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('mousemove', onMouseMove);
      canvas.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('resize', onResize);
      canvas.removeEventListener('webglcontextlost', onContextLost);

      clearDrones();
      bolts.forEach((b) => scene.remove(b.mesh));
      particles.forEach((p) => scene.remove(p.mesh));
      disposables.forEach((d) => d.dispose());
      renderer.dispose();
      if (canvas.parentElement === container) {
        container.removeChild(canvas);
      }
    };
  }, []);

  // --- Touch Control Handlers (Mobile & Tablet) ---
  const handleLookTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (isModalOpen || isPaused) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (inputRef.current.lookTouchId === null) {
        inputRef.current.lookTouchId = t.identifier;
        inputRef.current.lastLookTouchX = t.clientX;
        inputRef.current.lastLookTouchY = t.clientY;
      }
    }
  };

  const handleLookTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (inputRef.current.lookTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === inputRef.current.lookTouchId) {
        const dx = t.clientX - inputRef.current.lastLookTouchX;
        const dy = t.clientY - inputRef.current.lastLookTouchY;
        inputRef.current.lastLookTouchX = t.clientX;
        inputRef.current.lastLookTouchY = t.clientY;
        inputRef.current.yaw -= dx * 0.0055;
        inputRef.current.pitch = THREE.MathUtils.clamp(
          inputRef.current.pitch - dy * 0.0055,
          -Math.PI / 2.3,
          Math.PI / 2.3,
        );
      }
    }
  };

  const handleLookTouchEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === inputRef.current.lookTouchId) {
        inputRef.current.lookTouchId = null;
      }
    }
  };

  const handleJoyStart = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const t = e.changedTouches[0];
    if (!t) return;
    const rect = e.currentTarget.getBoundingClientRect();
    inputRef.current.joyTouchId = t.identifier;
    inputRef.current.joyOriginX = rect.left + rect.width / 2;
    inputRef.current.joyOriginY = rect.top + rect.height / 2;
    updateJoystick(t.clientX, t.clientY);
  };

  const handleJoyMove = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    if (inputRef.current.joyTouchId === null) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === inputRef.current.joyTouchId) {
        updateJoystick(t.clientX, t.clientY);
      }
    }
  };

  const handleJoyEnd = (e: React.TouchEvent<HTMLDivElement>) => {
    e.stopPropagation();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === inputRef.current.joyTouchId) {
        inputRef.current.joyTouchId = null;
        inputRef.current.joyX = 0;
        inputRef.current.joyY = 0;
        setJoystickVisual({ active: false, dx: 0, dy: 0 });
      }
    }
  };

  const updateJoystick = (clientX: number, clientY: number) => {
    const maxR = 40;
    let dx = clientX - inputRef.current.joyOriginX;
    let dy = clientY - inputRef.current.joyOriginY;
    const dist = Math.hypot(dx, dy);
    if (dist > maxR) {
      dx = (dx / dist) * maxR;
      dy = (dy / dist) * maxR;
    }
    inputRef.current.joyX = dx / maxR;
    inputRef.current.joyY = dy / maxR;
    setJoystickVisual({ active: true, dx, dy });
  };

  const toggleMute = () => {
    const next = !muted;
    soundSynth.muted = next;
    setMuted(next);
  };

  if (webglError) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-slate-950 p-6 text-center text-white">
        <div className="max-w-md rounded-2xl border border-slate-800 bg-slate-900 p-6">
          <p className="text-base font-semibold text-rose-400">{webglError}</p>
          <button
            onClick={() => onOpenTrial()}
            className="mt-4 min-h-[44px] rounded-xl bg-sky-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-sky-500"
          >
            재판 브리핑 바로 열기
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950 select-none">
      {/* Isolated WebGL Mount Container */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Mobile Touch Aim Overlay (covers viewport except bottom controls) */}
      {touchMode && !isModalOpen && !isPaused && (
        <div
          className="absolute inset-0 z-10 touch-none"
          onTouchStart={handleLookTouchStart}
          onTouchMove={handleLookTouchMove}
          onTouchEnd={handleLookTouchEnd}
        />
      )}

      {/* Center Crosshair & Hit Marker */}
      {!isModalOpen && !isPaused && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
          <div className="relative flex items-center justify-center">
            <Crosshair
              className={`h-7 w-7 transition-transform duration-100 ${
                hitMarker === 'kill'
                  ? 'scale-125 text-emerald-400'
                  : hitMarker === 'hit'
                    ? 'scale-110 text-amber-400'
                    : crosshairTargetLabel
                      ? 'scale-110 text-sky-400'
                      : 'text-white/75'
              }`}
              strokeWidth={2}
            />
            {crosshairTargetLabel && (
              <div className="absolute top-9 whitespace-nowrap rounded-lg bg-slate-950/90 px-2.5 py-1 text-xs font-semibold text-sky-200 border border-sky-500/40">
                {crosshairTargetLabel}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Top Mission Objective Banner (Compact, never blocks center view) */}
      <div className="pointer-events-none absolute top-14 left-1/2 z-20 -translate-x-1/2 px-3 w-full max-w-xl flex justify-center">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-xl border border-white/15 bg-slate-950/85 px-4 py-2 text-xs sm:text-sm text-slate-100 shadow-lg">
          {stageSolved ? (
            <>
              <DoorOpen className="h-4 w-4 text-emerald-400 shrink-0" />
              <span className="font-semibold text-emerald-300">
                보안 게이트 개방 완료! 정면 탈출구로 걸어가거나 이동 버튼을 누르세요.
              </span>
              <button
                onClick={onEnterEscapeGate}
                className="ml-1 min-h-[36px] rounded-lg bg-emerald-600 px-3 py-1 text-xs font-bold text-white hover:bg-emerald-500 whitespace-nowrap shrink-0"
              >
                {stageIndex + 1 >= totalStages ? '최종 탈출 완료' : '다음 법정 이동'}
              </button>
            </>
          ) : dronesLeft > 0 ? (
            <>
              <span className="font-semibold text-amber-300">
                1단계: 사이버 위협 드론 처치 ({scenario.droneCount - dronesLeft}/{scenario.droneCount})
              </span>
              <span className="text-slate-400" aria-hidden="true">·</span>
              <span className="text-slate-300">클릭 또는 발사 버튼으로 드론을 사격하세요</span>
            </>
          ) : (
            <>
              <Sparkles className="h-4 w-4 text-sky-400 shrink-0" />
              <span className="font-semibold text-sky-300">
                2단계: AI 심판대 또는 A/B/C 타겟을 쏘거나 재판 열기를 눌러 판결하세요!
              </span>
              <button
                onClick={() => onOpenTrial()}
                className="ml-1 min-h-[36px] rounded-lg bg-sky-600 px-3 py-1 text-xs font-bold text-white hover:bg-sky-500 whitespace-nowrap shrink-0"
              >
                재판 시작 (E)
              </button>
            </>
          )}
        </div>
      </div>

      {/* Top-Right Compact Utility Controls (Touch Mode Toggle & Mute) */}
      <div className="absolute top-14 right-3 z-30 flex items-center gap-2">
        <button
          onClick={() => setTouchMode((v) => !v)}
          title={touchMode ? 'PC 마우스/키보드 모드로 전환' : '모바일 터치 패드 켜기'}
          className="flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-slate-950/85 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap"
        >
          {touchMode ? <Smartphone className="h-4 w-4 text-sky-400" /> : <Mouse className="h-4 w-4 text-amber-400" />}
          <span className="hidden sm:inline">{touchMode ? '터치 조작' : 'PC 조작'}</span>
        </button>
        <button
          onClick={toggleMute}
          aria-label={muted ? '소리 켜기' : '음소거'}
          className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg border border-white/15 bg-slate-950/85 text-slate-200 hover:bg-slate-800"
        >
          {muted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4 text-emerald-400" />}
        </button>
      </div>

      {/* PC Pointer Lock Hint */}
      {!touchMode && !pointerLocked && !isModalOpen && !isPaused && (
        <div className="pointer-events-none absolute bottom-5 left-1/2 z-20 -translate-x-1/2">
          <div className="rounded-xl border border-white/15 bg-slate-950/85 px-4 py-2 text-xs text-slate-200 whitespace-nowrap">
            화면을 클릭해 1인칭 조준 고정 · 이동 WASD · 점프 Space · 사격 클릭/F · 재판 열기 E
          </div>
        </div>
      )}

      {/* Mobile / Touch Dual Controls (Bottom Thumb Zones) */}
      {touchMode && !isModalOpen && !isPaused && (
        <>
          {/* Left Virtual Thumbstick */}
          <div
            className="absolute bottom-6 left-5 z-30 flex h-28 w-28 touch-none items-center justify-center rounded-full border-2 border-white/25 bg-slate-900/60"
            onTouchStart={handleJoyStart}
            onTouchMove={handleJoyMove}
            onTouchEnd={handleJoyEnd}
          >
            <div
              className="h-12 w-12 rounded-full border border-sky-300/80 bg-sky-500/75 shadow-lg transition-transform duration-75"
              style={{
                transform: `translate(${joystickVisual.dx}px, ${joystickVisual.dy}px)`,
              }}
            />
          </div>

          {/* Right Action Thumb Cluster */}
          <div className="absolute right-5 bottom-6 z-30 flex items-end gap-3">
            <button
              type="button"
              onClick={() => onOpenTrial()}
              className="flex min-h-[52px] min-w-[52px] flex-col items-center justify-center rounded-2xl border border-sky-400/50 bg-slate-900/85 px-3 py-2 text-xs font-bold text-sky-200 active:scale-95"
            >
              <Gavel className="h-5 w-5 text-sky-400" />
              <span className="mt-0.5">재판</span>
            </button>
            <button
              type="button"
              onTouchStart={(e) => {
                e.stopPropagation();
                e.preventDefault();
                stageApiRef.current?.fireBlaster();
              }}
              onClick={() => stageApiRef.current?.fireBlaster()}
              className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-amber-300/80 bg-amber-500 text-sm font-extrabold text-slate-950 shadow-xl active:scale-90"
            >
              발사
            </button>
          </div>
        </>
      )}
    </div>
  );
};
