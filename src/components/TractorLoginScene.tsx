"use client";

import React, { useEffect, useRef, useState } from "react";
import * as THREE from "three";

export type LoginScenePhase = "entering" | "stage1" | "stage2" | "driving_out";

interface TractorLoginSceneProps {
  phase: LoginScenePhase;
  onParked?: () => void;
  onExitComplete?: () => void;
  className?: string;
}

/** Generate high-res procedural PBR textures for damp furrowed soil */
function createSoilTextures() {
  const size = 1024;
  const diffCanvas = document.createElement("canvas");
  diffCanvas.width = size;
  diffCanvas.height = size;
  const dCtx = diffCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext("2d")!;

  const roughCanvas = document.createElement("canvas");
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext("2d")!;

  // Base dark rich loam soil
  dCtx.fillStyle = "#141210";
  dCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = "#808080";
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = "#cfcfcf";
  rCtx.fillRect(0, 0, size, size);

  // Subtle longitudinal tire/furrow tracks
  for (let y = 0; y < size; y += 2) {
    const wave = Math.sin((y / size) * Math.PI * 22);
    const wave2 = Math.sin((y / size) * Math.PI * 6 + 1.4) * 0.4;
    const h = (wave * 0.65 + wave2 * 0.35);
    const dVal = Math.floor(20 + h * 9);
    dCtx.fillStyle = `rgb(${dVal + 5}, ${dVal + 2}, ${dVal - 1})`;
    dCtx.fillRect(0, y, size, 2);

    const bVal = Math.floor(128 + h * 55);
    bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
    bCtx.fillRect(0, y, size, 2);

    // Troughs are slightly damper (shinier under headlights)
    const rVal = Math.floor(205 - h * 42);
    rCtx.fillStyle = `rgb(${rVal}, ${rVal}, ${rVal})`;
    rCtx.fillRect(0, y, size, 2);
  }

  // Organic pebbles & grit noise
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 6500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.8 + rand() * 3.0;
    const shade = Math.floor(14 + rand() * 28);
    dCtx.fillStyle = `rgba(${shade + 8}, ${shade + 4}, ${shade}, ${0.25 + rand() * 0.35})`;
    dCtx.beginPath();
    dCtx.arc(x, y, r, 0, Math.PI * 2);
    dCtx.fill();

    const bv = Math.floor(90 + rand() * 140);
    bCtx.fillStyle = `rgba(${bv},${bv},${bv},0.28)`;
    bCtx.beginPath();
    bCtx.arc(x, y, r, 0, Math.PI * 2);
    bCtx.fill();

    // Occasional damp mineral glint
    if (rand() > 0.92) {
      rCtx.fillStyle = "rgba(70,70,70,0.45)";
      rCtx.beginPath();
      rCtx.arc(x, y, r * 1.4, 0, Math.PI * 2);
      rCtx.fill();
    }
  }

  const wrap = (c: HTMLCanvasElement, isColor = false) => {
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(9, 6);
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    return tex;
  };

  return {
    map: wrap(diffCanvas, true),
    bumpMap: wrap(bumpCanvas),
    roughnessMap: wrap(roughCanvas),
  };
}

/** Perforated radiator grille texture */
function createGrilleTexture() {
  const w = 256;
  const h = 256;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = "#181d1a";
  ctx.fillRect(0, 0, w, h);

  // Horizontal brushed slats + vertical mesh ribs
  for (let y = 14; y < h - 10; y += 16) {
    ctx.fillStyle = "#080b09";
    ctx.fillRect(10, y, w - 20, 9);
    ctx.fillStyle = "#3a453e";
    ctx.fillRect(10, y - 2, w - 20, 2);
  }
  ctx.fillStyle = "#2b332e";
  for (let x = 28; x < w - 20; x += 40) {
    ctx.fillRect(x, 8, 5, h - 16);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft radial smoke / dust sprite texture */
function createSoftParticleTexture() {
  const size = 128;
  const c = document.createElement("canvas");
  c.width = size;
  c.height = size;
  const ctx = c.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "rgba(255,255,255,0.95)");
  grad.addColorStop(0.35, "rgba(235,230,220,0.5)");
  grad.addColorStop(0.75, "rgba(200,200,195,0.12)");
  grad.addColorStop(1, "rgba(200,200,195,0.0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Create procedural environment map using PMREMGenerator for crisp clearcoat & chrome reflections */
function createStudioEnv(renderer: THREE.WebGLRenderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color("#07120e");

  const skyGeo = new THREE.SphereGeometry(20, 32, 16);
  const skyMat = new THREE.MeshBasicMaterial({
    color: "#112a21",
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(skyGeo, skyMat));

  // Cool moonlight softbox
  const moonBox = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 6),
    new THREE.MeshBasicMaterial({ color: "#8fb8b5", side: THREE.DoubleSide })
  );
  moonBox.position.set(-6, 12, 8);
  moonBox.lookAt(0, 0, 0);
  envScene.add(moonBox);

  // Subtle warm pre-dawn horizon strip
  const warmStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(24, 5),
    new THREE.MeshBasicMaterial({ color: "#f5c26b", side: THREE.DoubleSide })
  );
  warmStrip.position.set(14, 2.5, 2);
  warmStrip.lookAt(0, 0, 0);
  envScene.add(warmStrip);

  // Soft limeaccent rim reflector
  const rimStrip = new THREE.Mesh(
    new THREE.PlaneGeometry(12, 3),
    new THREE.MeshBasicMaterial({ color: "#7cc966", side: THREE.DoubleSide })
  );
  rimStrip.position.set(-2, 4, -10);
  rimStrip.lookAt(0, 0, 0);
  envScene.add(rimStrip);

  const envRT = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  return envRT.texture;
}

/** Custom GLSL volumetric headlight cone material */
function createVolumetricBeamMaterial(tintHex: string) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.FrontSide,
    uniforms: {
      uColor: { value: new THREE.Color(tintHex) },
      uIntensity: { value: 0.0 },
      uTime: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPosition.xyz;
        gl_Position = projectionMatrix * mvPosition;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uIntensity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      void main() {
        // vUv.y = 1.0 near bulb tip, 0.0 at wide far end
        float along = smoothstep(0.0, 0.72, vUv.y) * (1.0 - smoothstep(0.92, 1.0, vUv.y));
        float tipBoost = pow(smoothstep(0.15, 0.98, vUv.y), 2.1);

        // Soft fresnel edge fade so cone never looks hard-edged
        vec3 viewDir = normalize(vViewPos);
        float edge = pow(abs(dot(normalize(vNormal), viewDir)), 1.75);

        // Subtle swirling atmospheric mist inside beam
        float shimmer = 0.88 + 0.12 * sin(vUv.y * 18.0 - uTime * 2.2 + vUv.x * 12.0);
        float dust = 0.92 + 0.08 * hash(floor(vUv * 40.0 + uTime * 0.4));

        float alpha = (along * 0.36 + tipBoost * 0.28) * edge * shimmer * dust * uIntensity;
        vec3 finalCol = mix(uColor, vec3(1.0, 0.98, 0.92), tipBoost * 0.55);
        gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.65));
      }
    `,
  });
}

/** Build a detailed agricultural lugged tire + deep-dish steel rim */
function buildWheel(radius: number, width: number, lugCount: number, isRear: boolean) {
  const group = new THREE.Group();

  const rubberMat = new THREE.MeshStandardMaterial({
    color: "#232627",
    roughness: 0.82,
    metalness: 0.08,
  });
  const dustyMat = new THREE.MeshStandardMaterial({
    color: "#36322b",
    roughness: 0.88,
    metalness: 0.06,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: "#e8cb7a",
    roughness: 0.25,
    metalness: 0.72,
  });
  const hubMat = new THREE.MeshStandardMaterial({
    color: "#2c3431",
    roughness: 0.42,
    metalness: 0.78,
  });

  // Main tire carcass
  const carcass = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.93, radius * 0.93, width, 36),
    rubberMat
  );
  carcass.rotation.x = Math.PI / 2;
  carcass.castShadow = true;
  carcass.receiveShadow = true;
  group.add(carcass);

  // Sidewall torus shoulders for realistic rounded profile
  const shoulderGeo = new THREE.TorusGeometry(radius * 0.79, radius * 0.145, 14, 36);
  for (const dir of [-1, 1]) {
    const sh = new THREE.Mesh(shoulderGeo, rubberMat);
    sh.position.z = dir * (width * 0.33);
    sh.castShadow = true;
    group.add(sh);
  }

  // Sculpted angled herringbone tread lugs around circumference
  const lugW = radius * (isRear ? 0.095 : 0.11);
  const lugH = radius * 0.09;
  const lugL = width * 0.46;
  const lugGeo = new THREE.BoxGeometry(lugW, lugH, lugL);

  for (let i = 0; i < lugCount; i++) {
    const angle = (i / lugCount) * Math.PI * 2;
    const lugPair = new THREE.Group();
    lugPair.rotation.z = angle;

    const side = i % 2 === 0 ? 1 : -1;
    const lug = new THREE.Mesh(lugGeo, dustyMat);
    lug.position.set(0, radius * 0.945, side * width * 0.21);
    lug.rotation.y = side * 0.46;
    lug.castShadow = true;
    lugPair.add(lug);
    group.add(lugPair);
  }

  // Deep-dish heavy steel wheel rim — exposed proud on both outer faces so gold gleams clearly!
  const rimOuter = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.56, radius * 0.56, width * 1.02, 28),
    rimMat
  );
  rimOuter.rotation.x = Math.PI / 2;
  rimOuter.castShadow = true;
  group.add(rimOuter);

  const rimLip = new THREE.Mesh(
    new THREE.TorusGeometry(radius * 0.55, radius * 0.048, 12, 28),
    rimMat
  );
  rimLip.position.z = width * 0.50;
  group.add(rimLip);
  const rimLipBack = rimLip.clone();
  rimLipBack.position.z = -width * 0.50;
  group.add(rimLipBack);

  // Inner disk plate on both sides
  for (const dir of [-1, 1]) {
    const disk = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.48, radius * 0.48, width * 0.14, 24),
      rimMat
    );
    disk.rotation.x = Math.PI / 2;
    disk.position.z = dir * width * 0.45;
    group.add(disk);
  }

  // Hub & lug bolts visible on outer side
  const hub = new THREE.Mesh(
    new THREE.CylinderGeometry(radius * 0.16, radius * 0.19, width * 1.12, 16),
    hubMat
  );
  hub.rotation.x = Math.PI / 2;
  group.add(hub);

  const boltGeo = new THREE.CylinderGeometry(radius * 0.032, radius * 0.032, width * 0.12, 6);
  const boltCount = isRear ? 8 : 6;
  for (const dir of [-1, 1]) {
    for (let b = 0; b < boltCount; b++) {
      const ba = (b / boltCount) * Math.PI * 2;
      const bolt = new THREE.Mesh(boltGeo, hubMat);
      bolt.rotation.x = Math.PI / 2;
      bolt.position.set(
        Math.cos(ba) * radius * 0.29,
        Math.sin(ba) * radius * 0.29,
        dir * width * 0.52
      );
      group.add(bolt);
    }
  }

  return group;
}

/** Build the complete original DHARTI heavy-duty 3D agricultural tractor facing +X */
function buildDhartiTractor(grilleTex: THREE.Texture) {
  const tractor = new THREE.Group();
  const bodyBounce = new THREE.Group(); // Chassis & hood bounce/pitch separately from rolling wheels
  tractor.add(bodyBounce);

  // Signature metallic clearcoat DHARTI emerald-forest paint
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: "#1b7d48",
    metalness: 0.36,
    roughness: 0.2,
    clearcoat: 0.95,
    clearcoatRoughness: 0.1,
  });
  const goldTrimMat = new THREE.MeshStandardMaterial({
    color: "#f5cf64",
    metalness: 0.78,
    roughness: 0.22,
  });
  const castIronMat = new THREE.MeshStandardMaterial({
    color: "#363f46",
    metalness: 0.58,
    roughness: 0.52,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: "#d6dee0",
    metalness: 0.95,
    roughness: 0.16,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: "#98c4bf",
    metalness: 0.08,
    roughness: 0.08,
    transparent: true,
    opacity: 0.32,
    clearcoat: 1.0,
  });
  const darkSeatMat = new THREE.MeshStandardMaterial({
    color: "#1a1816",
    roughness: 0.85,
    metalness: 0.05,
  });

  // Heavy lower chassis & transmission block
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.44, 0.92), castIronMat);
  chassis.position.set(0.25, 0.82, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;
  bodyBounce.add(chassis);

  // Engine side blocks & ribbed cylinder texture feel
  const engineBlock = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.62, 0.88), castIronMat);
  engineBlock.position.set(0.75, 1.16, 0);
  engineBlock.castShadow = true;
  bodyBounce.add(engineBlock);

  // Sculpted tapered engine hood (extruded side profile with beveled edges)
  const hoodShape = new THREE.Shape();
  hoodShape.moveTo(-0.35, 1.12);
  hoodShape.lineTo(1.75, 1.12);
  hoodShape.quadraticCurveTo(1.88, 1.15, 1.88, 1.32);
  hoodShape.lineTo(1.80, 1.72);
  hoodShape.quadraticCurveTo(1.76, 1.84, 1.56, 1.86);
  hoodShape.lineTo(-0.30, 1.98);
  hoodShape.quadraticCurveTo(-0.42, 1.98, -0.44, 1.84);
  hoodShape.lineTo(-0.44, 1.18);
  hoodShape.closePath();

  const hoodGeo = new THREE.ExtrudeGeometry(hoodShape, {
    depth: 0.86,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 4,
  });
  hoodGeo.translate(0, 0, -0.43);
  const hood = new THREE.Mesh(hoodGeo, paintMat);
  hood.castShadow = true;
  hood.receiveShadow = true;
  bodyBounce.add(hood);

  // Signature DHARTI gold side pinstripe along both sides of the hood
  for (const dir of [-1, 1]) {
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.055, 0.025), goldTrimMat);
    stripe.position.set(0.72, 1.56, dir * 0.488);
    stripe.rotation.z = -0.055;
    bodyBounce.add(stripe);

    // Recessed louvered side cooling vents
    const ventFrame = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.24, 0.03), castIronMat);
    ventFrame.position.set(0.66, 1.34, dir * 0.482);
    bodyBounce.add(ventFrame);
  }

  // Front radiator grille with chrome bezel
  const grilleBezel = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.66, 0.78), chromeMat);
  grilleBezel.position.set(1.88, 1.48, 0);
  bodyBounce.add(grilleBezel);

  const grilleFace = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.56, 0.68),
    new THREE.MeshStandardMaterial({
      map: grilleTex,
      roughness: 0.55,
      metalness: 0.6,
    })
  );
  grilleFace.position.set(1.915, 1.48, 0);
  bodyBounce.add(grilleFace);

  // Glowing lime emblem badge on center grille
  const badge = new THREE.Mesh(
    new THREE.CylinderGeometry(0.068, 0.068, 0.03, 20),
    new THREE.MeshStandardMaterial({
      color: "#a8e05f",
      emissive: "#65a30d",
      emissiveIntensity: 0.45,
      metalness: 0.7,
      roughness: 0.2,
    })
  );
  badge.rotation.z = Math.PI / 2;
  badge.position.set(1.94, 1.56, 0);
  bodyBounce.add(badge);

  // Heavy front cast-iron counterweight plates (authentic Indian utility tractor look)
  const weightBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.26, 0.86), castIronMat);
  weightBase.position.set(2.02, 0.82, 0);
  weightBase.castShadow = true;
  bodyBounce.add(weightBase);

  for (let i = -2; i <= 2; i++) {
    const plate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.36, 0.095), castIronMat);
    plate.position.set(2.14, 0.84, i * 0.135);
    plate.castShadow = true;
    bodyBounce.add(plate);
  }

  // Front axle beam
  const frontAxle = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 1.76), castIronMat);
  frontAxle.position.set(1.56, 0.52, 0);
  frontAxle.castShadow = true;
  bodyBounce.add(frontAxle);

  // Rear axle housing
  const rearAxle = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 2.02, 16), castIronMat);
  rearAxle.rotation.x = Math.PI / 2;
  rearAxle.position.set(-0.96, 0.94, 0);
  rearAxle.castShadow = true;
  bodyBounce.add(rearAxle);

  // Rear curved mudguards / fenders over giant drive wheels
  for (const dir of [-1, 1]) {
    const fenderGeo = new THREE.CylinderGeometry(1.08, 1.08, 0.56, 26, 1, true, 0.18, Math.PI * 0.64);
    const fenderMat = paintMat.clone();
    fenderMat.side = THREE.DoubleSide;
    const fender = new THREE.Mesh(fenderGeo, fenderMat);
    fender.rotation.x = Math.PI / 2;
    fender.rotation.z = -0.02;
    fender.position.set(-0.96, 0.96, dir * 1.03);
    fender.castShadow = true;
    bodyBounce.add(fender);

    // Side boarding steps
    const stepFrame = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.42, 0.05), castIronMat);
    stepFrame.position.set(0.05, 0.86, dir * 0.66);
    bodyBounce.add(stepFrame);
    for (const sy of [0.64, 0.92]) {
      const tread = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.04, 0.18), chromeMat);
      tread.position.set(0.05, sy, dir * 0.72);
      bodyBounce.add(tread);
    }

    // Amber side marker lamps on front edge of fenders
    const marker = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.06, 0.08),
      new THREE.MeshStandardMaterial({
        color: "#f59e0b",
        emissive: "#d97706",
        emissiveIntensity: 0.7,
      })
    );
    marker.position.set(-0.18, 1.66, dir * 1.18);
    bodyBounce.add(marker);
  }

  // Red taillights on back edge of fenders
  const taillightMat = new THREE.MeshStandardMaterial({
    color: "#dc2626",
    emissive: "#991b1b",
    emissiveIntensity: 0.9,
  });
  for (const dir of [-1, 1]) {
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.10, 0.18), taillightMat);
    tail.position.set(-1.90, 1.50, dir * 1.05);
    bodyBounce.add(tail);
  }

  // Operator platform, seat, steering column & ROPS cab frame
  const floorDeck = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.10, 1.38), castIronMat);
  floorDeck.position.set(-0.52, 1.24, 0);
  bodyBounce.add(floorDeck);

  // Contoured operator seat
  const seatBase = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.46), darkSeatMat);
  seatBase.position.set(-0.86, 1.56, 0);
  bodyBounce.add(seatBase);
  const seatBack = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.46, 0.44), darkSeatMat);
  seatBack.position.set(-1.08, 1.80, 0);
  seatBack.rotation.z = 0.18;
  bodyBounce.add(seatBack);

  // Steering column & wheel
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 0.68, 12), castIronMat);
  col.position.set(-0.28, 1.72, 0);
  col.rotation.z = 0.42;
  bodyBounce.add(col);
  const sWheel = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.025, 10, 22), darkSeatMat);
  sWheel.position.set(-0.44, 2.02, 0);
  sWheel.rotation.y = Math.PI / 2;
  sWheel.rotation.x = 0.42;
  bodyBounce.add(sWheel);

  // 4-post ROPS canopy cab structure
  const pillarGeo = new THREE.CylinderGeometry(0.04, 0.045, 1.48, 10);
  const pillarCoords: [number, number, number][] = [
    [-0.22, 2.28, -0.58],
    [-0.22, 2.28, 0.58],
    [-1.24, 2.28, -0.58],
    [-1.24, 2.28, 0.58],
  ];
  for (const [px, py, pz] of pillarCoords) {
    const p = new THREE.Mesh(pillarGeo, castIronMat);
    p.position.set(px, py, pz);
    if (px > -0.5) p.rotation.z = 0.09;
    p.castShadow = true;
    bodyBounce.add(p);
  }

  // Front tinted curved glass windshield
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.12, 1.14), glassMat);
  windshield.position.set(-0.18, 2.38, 0);
  windshield.rotation.z = 0.09;
  bodyBounce.add(windshield);

  // Molded emerald canopy roof
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.14, 1.42), paintMat);
  roof.position.set(-0.74, 3.04, 0);
  roof.castShadow = true;
  bodyBounce.add(roof);
  const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(1.50, 0.035, 1.44), goldTrimMat);
  roofTrim.position.set(-0.74, 2.98, 0);
  bodyBounce.add(roofTrim);

  // Amber flashing safety beacon on roof
  const beaconBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.08, 14), castIronMat);
  beaconBase.position.set(-1.12, 3.15, -0.45);
  bodyBounce.add(beaconBase);
  const beaconMat = new THREE.MeshStandardMaterial({
    color: "#fbbf24",
    emissive: "#f59e0b",
    emissiveIntensity: 1.6,
    roughness: 0.2,
    transparent: true,
    opacity: 0.92,
  });
  const beaconDome = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.12, 14), beaconMat);
  beaconDome.position.set(-1.12, 3.24, -0.45);
  bodyBounce.add(beaconDome);

  // Chrome vertical exhaust stack with perforated shield & hinged flapper cap
  const exhaustPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.065, 1.18, 16), chromeMat);
  exhaustPipe.position.set(1.12, 2.28, -0.42);
  exhaustPipe.castShadow = true;
  bodyBounce.add(exhaustPipe);
  const exhaustTip = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.058, 0.18, 16), chromeMat);
  exhaustTip.position.set(1.06, 2.90, -0.42);
  exhaustTip.rotation.z = 0.35;
  bodyBounce.add(exhaustTip);
  const heatShield = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.082, 0.56, 16), castIronMat);
  heatShield.position.set(1.12, 2.08, -0.42);
  bodyBounce.add(heatShield);
  const exhaustCap = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.015, 0.14), chromeMat);
  exhaustCap.position.set(1.02, 2.99, -0.42);
  exhaustCap.rotation.z = 0.45;
  bodyBounce.add(exhaustCap);

  // Rear 3-point hitch linkage
  for (const dir of [-1, 1]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.09, 0.07), castIronMat);
    arm.position.set(-1.68, 0.68, dir * 0.42);
    arm.rotation.z = 0.16;
    bodyBounce.add(arm);
  }
  const topLink = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.66, 10), chromeMat);
  topLink.rotation.z = Math.PI / 2 - 0.12;
  topLink.position.set(-1.66, 1.12, 0);
  bodyBounce.add(topLink);

  // === DUAL INDEPENDENT HEADLIGHTS (Left = z -0.44, Right = z +0.44) ===
  const createHeadlightUnit = (zPos: number) => {
    const holder = new THREE.Group();
    holder.position.set(1.88, 1.54, zPos);

    const pod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.09, 0.18, 20), castIronMat);
    pod.rotation.z = Math.PI / 2;
    holder.add(pod);

    const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.018, 10, 22), chromeMat);
    bezel.rotation.y = Math.PI / 2;
    bezel.position.x = 0.085;
    holder.add(bezel);

    const lensMat = new THREE.MeshStandardMaterial({
      color: "#fff8e1",
      emissive: "#ffe49e",
      emissiveIntensity: 0.0,
      roughness: 0.12,
      metalness: 0.1,
    });
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.112, 22), lensMat);
    lens.rotation.y = Math.PI / 2;
    lens.position.x = 0.092;
    holder.add(lens);

    // Volumetric light beam cone aimed straight onto the right-side Email / Password spotlight boxes
    const isLeftBeam = zPos < 0;
    const coneLen = 11.2;
    const coneGeo = new THREE.ConeGeometry(isLeftBeam ? 2.1 : 2.35, coneLen, 36, 1, true);
    // Point tip at origin, flare out along +X
    coneGeo.translate(0, -coneLen / 2, 0);
    coneGeo.rotateZ(Math.PI / 2);
    const beamMat = createVolumetricBeamMaterial(isLeftBeam ? "#fff1bf" : "#e8ffd4");
    const beam = new THREE.Mesh(coneGeo, beamMat);
    beam.position.set(0.10, 0.0, 0);
    // Left beam targets upper Email or Mobile box; Right beam targets Password box beneath it
    beam.rotation.z = isLeftBeam ? 0.055 : -0.018;
    holder.add(beam);

    // Real dynamic SpotLight aligned with the exact same beam angles
    const spot = new THREE.SpotLight(
      isLeftBeam ? "#ffe7a3" : "#e8ffd1",
      0,
      20,
      0.48,
      0.72,
      1.35
    );
    spot.position.set(0.14, 0, 0);
    spot.castShadow = true;
    spot.shadow.mapSize.set(512, 512);
    const target = new THREE.Object3D();
    target.position.set(8.5, isLeftBeam ? 0.42 : -0.18, isLeftBeam ? -0.1 : 0.15);
    holder.add(target);
    spot.target = target;
    holder.add(spot);

    // Close lens flare glow sprite (tiny bloom halo)
    const flareMat = new THREE.SpriteMaterial({
      map: createSoftParticleTexture(),
      color: zPos < 0 ? "#fff2c2" : "#e7ffd2",
      blending: THREE.AdditiveBlending,
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
    });
    const flare = new THREE.Sprite(flareMat);
    flare.scale.set(0.95, 0.95, 1);
    flare.position.set(0.14, 0, 0);
    holder.add(flare);

    bodyBounce.add(holder);
    return { lensMat, beamMat, spot, flareMat };
  };

  const leftHeadlight = createHeadlightUnit(-0.44);
  const rightHeadlight = createHeadlightUnit(0.44);

  // Wheels attached directly to tractor root so they stay grounded while body vibrates/pitches
  const wheels: { mesh: THREE.Group; radius: number }[] = [];

  const rearL = buildWheel(0.95, 0.48, 18, true);
  rearL.position.set(-0.96, 0.95, -1.04);
  tractor.add(rearL);
  wheels.push({ mesh: rearL, radius: 0.95 });

  const rearR = buildWheel(0.95, 0.48, 18, true);
  rearR.position.set(-0.96, 0.95, 1.04);
  tractor.add(rearR);
  wheels.push({ mesh: rearR, radius: 0.95 });

  const frontL = buildWheel(0.50, 0.28, 14, false);
  frontL.position.set(1.56, 0.50, -0.88);
  tractor.add(frontL);
  wheels.push({ mesh: frontL, radius: 0.50 });

  const frontR = buildWheel(0.50, 0.28, 14, false);
  frontR.position.set(1.56, 0.50, 0.88);
  tractor.add(frontR);
  wheels.push({ mesh: frontR, radius: 0.50 });

  return {
    tractor,
    bodyBounce,
    wheels,
    leftHeadlight,
    rightHeadlight,
    beaconMat,
    taillightMat,
    exhaustCap,
  };
}

export default function TractorLoginScene({
  phase,
  onParked,
  onExitComplete,
  className = "",
}: TractorLoginSceneProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const phaseRef = useRef<LoginScenePhase>(phase);
  const onParkedRef = useRef(onParked);
  const onExitCompleteRef = useRef(onExitComplete);
  const [webglFailed, setWebglFailed] = useState(false);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);
  useEffect(() => {
    onParkedRef.current = onParked;
  }, [onParked]);
  useEffect(() => {
    onExitCompleteRef.current = onExitComplete;
  }, [onExitComplete]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        powerPreference: "high-performance",
        alpha: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.42;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = "";
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color("#06110e");
    scene.fog = new THREE.FogExp2("#071410", 0.025);
    scene.environment = createStudioEnv(renderer);

    // Hero 3/4 low-angle camera framing the entire tractor unobstructed on the left-center
    const camera = new THREE.PerspectiveCamera(
      38,
      container.clientWidth / Math.max(container.clientHeight, 1),
      0.1,
      90
    );
    const baseCamPos = new THREE.Vector3(1.5, 2.28, 10.9);
    const baseCamLook = new THREE.Vector3(0.65, 1.62, 0);
    camera.position.copy(baseCamPos);
    camera.lookAt(baseCamLook);

    // Atmospheric pre-dawn gradient sky dome
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color("#030807") },
        uMid: { value: new THREE.Color("#0b1f18") },
        uHorizon: { value: new THREE.Color("#1f3a29") },
        uDawn: { value: new THREE.Color("#454a24") },
      },
      vertexShader: /* glsl */ `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTop;
        uniform vec3 uMid;
        uniform vec3 uHorizon;
        uniform vec3 uDawn;
        varying vec3 vWorldPos;
        void main() {
          vec3 dir = normalize(vWorldPos);
          float h = clamp(dir.y * 0.5 + 0.5, 0.0, 1.0);
          vec3 col = mix(uHorizon, uMid, smoothstep(0.48, 0.66, h));
          col = mix(col, uTop, smoothstep(0.62, 0.92, h));
          float dawnGlow = smoothstep(-0.2, 0.9, dir.x) * (1.0 - smoothstep(0.0, 0.34, abs(dir.y)));
          col = mix(col, uDawn, dawnGlow * 0.5);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    scene.add(new THREE.Mesh(new THREE.SphereGeometry(55, 24, 16), skyMat));

    // Distant rolling ridge silhouettes
    const hillMat = new THREE.MeshStandardMaterial({
      color: "#081410",
      roughness: 1.0,
      metalness: 0.0,
    });
    const hill1 = new THREE.Mesh(new THREE.SphereGeometry(20, 28, 12), hillMat);
    hill1.scale.set(2.2, 0.24, 0.8);
    hill1.position.set(-14, -1.6, -24);
    scene.add(hill1);
    const hill2 = new THREE.Mesh(new THREE.SphereGeometry(22, 28, 12), hillMat);
    hill2.scale.set(2.4, 0.28, 0.9);
    hill2.position.set(16, -1.8, -28);
    scene.add(hill2);

    // Dynamic night lighting — lightly visible dark silhouette during entrance, blooms bright as headlights switch ON!
    const hemi = new THREE.HemisphereLight("#9ed6cb", "#2b332b", 0.42);
    scene.add(hemi);

    const moonLight = new THREE.DirectionalLight("#c9f0e9", 0.68);
    moonLight.position.set(-7, 11, 4);
    moonLight.castShadow = true;
    moonLight.shadow.mapSize.set(1024, 1024);
    moonLight.shadow.camera.left = -14;
    moonLight.shadow.camera.right = 14;
    moonLight.shadow.camera.top = 10;
    moonLight.shadow.camera.bottom = -10;
    scene.add(moonLight);

    // Crisp 3/4 front key-fill ramps up when headlights ignite so emerald paint & gold rims gleam
    const fillLight = new THREE.DirectionalLight("#d0ebe4", 0.42);
    fillLight.position.set(2.5, 5.2, 12);
    scene.add(fillLight);

    // Warm golden pre-dawn rim highlight outlining rear fender, cab roof & exhaust stack
    const warmRim = new THREE.DirectionalLight("#ffdc96", 0.72);
    warmRim.position.set(-6.5, 4.6, -5.5);
    scene.add(warmRim);

    // Localized soft bounce highlighting the gold wheel rims & chassis side when beams are active
    const underGlow = new THREE.PointLight("#d7f5a6", 0.45, 10, 1.5);
    underGlow.position.set(-1.5, 1.35, 3.6);
    scene.add(underGlow);

    // Rich furrowed dark soil ground plane
    const soilTex = createSoilTextures();
    const groundMat = new THREE.MeshStandardMaterial({
      map: soilTex.map,
      bumpMap: soilTex.bumpMap,
      bumpScale: 0.14,
      roughnessMap: soilTex.roughnessMap,
      roughness: 0.88,
      metalness: 0.08,
    });
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(72, 42), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);

    // Build original DHARTI 3D Tractor
    const grilleTex = createGrilleTexture();
    const rig = buildDhartiTractor(grilleTex);
    const startX = prefersReducedMotion ? -1.85 : -11.8;
    const parkX = -1.85;
    rig.tractor.position.set(startX, 0, 0.25);
    rig.tractor.rotation.y = -0.14; // Subtle hero angle toward viewer & right-side card
    scene.add(rig.tractor);

    // Atmospheric drifting dust motes illuminated by headlights
    const moteCount = 180;
    const motePositions = new Float32Array(moteCount * 3);
    const moteSpeeds = new Float32Array(moteCount);
    for (let i = 0; i < moteCount; i++) {
      motePositions[i * 3] = (Math.random() - 0.5) * 20;
      motePositions[i * 3 + 1] = 0.2 + Math.random() * 4.5;
      motePositions[i * 3 + 2] = (Math.random() - 0.5) * 10;
      moteSpeeds[i] = 0.15 + Math.random() * 0.35;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePositions, 3));
    const moteMat = new THREE.PointsMaterial({
      color: "#d9f0c5",
      size: 0.055,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const motes = new THREE.Points(moteGeo, moteMat);
    scene.add(motes);

    // Diesel exhaust puff sprites from vertical chrome stack
    const smokeTex = createSoftParticleTexture();
    interface SmokePuff {
      sprite: THREE.Sprite;
      life: number;
      maxLife: number;
      vx: number;
      vy: number;
      vz: number;
    }
    const puffs: SmokePuff[] = [];
    let puffTimer = 0;
    const spawnPuff = (x: number, y: number, z: number, dense: boolean) => {
      const mat = new THREE.SpriteMaterial({
        map: smokeTex,
        color: dense ? "#636b64" : "#8e968f",
        transparent: true,
        opacity: dense ? 0.42 : 0.22,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      sp.position.set(x, y, z);
      sp.scale.setScalar(dense ? 0.34 : 0.22);
      scene.add(sp);
      puffs.push({
        sprite: sp,
        life: 0,
        maxLife: dense ? 1.4 : 1.15,
        vx: -0.55 - Math.random() * 0.5,
        vy: 0.95 + Math.random() * 0.55,
        vz: (Math.random() - 0.5) * 0.25,
      });
    };

    // Mouse parallax tracking
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    const handlePointerMove = (e: PointerEvent) => {
      mouse.tx = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 2;
      mouse.ty = (e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 2;
    };
    window.addEventListener("pointermove", handlePointerMove, { passive: true });

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = Math.max(container.clientHeight, 1);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener("resize", handleResize);

    // Animation state machine
    let rafId = 0;
    let lastTime = performance.now();
    let elapsed = 0;
    let tractorX = startX;
    let velocityX = 0;
    let enterProgress = prefersReducedMotion ? 1 : 0;
    let parkedFired = prefersReducedMotion;
    let exitElapsed = 0;
    let exitFired = false;
    let leftBeamPower = 0;
    let rightBeamPower = 0;
    let prevPhase: LoginScenePhase = phaseRef.current;

    const animate = (now: number) => {
      rafId = requestAnimationFrame(animate);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;
      elapsed += dt;

      const curPhase = phaseRef.current;

      // Reset cleanly if user hits "Replay Entrance"
      if (curPhase === "entering" && prevPhase !== "entering") {
        enterProgress = 0;
        tractorX = -11.8;
        velocityX = 0;
        parkedFired = false;
        exitElapsed = 0;
        exitFired = false;
        leftBeamPower = 0;
        rightBeamPower = 0;
      }
      prevPhase = curPhase;

      let pitchTarget = 0;
      let rumbleAmp = 0.008;

      if (curPhase === "entering") {
        // Drive in fast from dark left & brake smoothly to parkX
        const duration = 1.15;
        enterProgress = Math.min(enterProgress + dt / duration, 1);
        const eased = 1 - Math.pow(1 - enterProgress, 3.2);
        const nextX = -11.8 + (parkX - -11.8) * eased;
        velocityX = dt > 0 ? (nextX - tractorX) / dt : 0;
        tractorX = nextX;

        // Slight nose dip during final braking window
        if (enterProgress > 0.62 && enterProgress < 0.96) {
          const brakeWindow = Math.sin(((enterProgress - 0.62) / 0.34) * Math.PI);
          pitchTarget = -0.048 * brakeWindow;
        }
        rumbleAmp = 0.016;

        if (enterProgress >= 1 && !parkedFired) {
          parkedFired = true;
          onParkedRef.current?.();
        }
      } else if (curPhase === "stage1" || curPhase === "stage2") {
        // Smoothly settle parked position
        tractorX += (parkX - tractorX) * Math.min(dt * 8, 1);
        velocityX = 0;
        rumbleAmp = curPhase === "stage2" ? 0.012 : 0.008;
      } else if (curPhase === "driving_out") {
        // Stage 3: Rev engine briefly, then roar forward inches in front of the camera into the dashboard!
        exitElapsed += dt;
        if (exitElapsed < 0.5) {
          // Hard rev in place with subtle squat & intense rumble
          rumbleAmp = 0.04;
          pitchTarget = 0.032 * Math.sin((exitElapsed / 0.5) * Math.PI);
          velocityX = 0;
        } else {
          const driveT = exitElapsed - 0.5;
          velocityX = Math.min(3.4 + driveT * 15.5, 22);
          tractorX += velocityX * dt;
          pitchTarget = 0.038; // Heavy torque squat!
          rumbleAmp = 0.028;
        }
        if (exitElapsed >= 1.85 && !exitFired) {
          exitFired = true;
          onExitCompleteRef.current?.();
        }
      }

      rig.tractor.position.x = tractorX;

      // Engine idle rumble + suspension bounce + exhaust flapper flutter
      const bounce =
        Math.sin(elapsed * 26) * rumbleAmp * 0.65 +
        Math.sin(elapsed * 43) * rumbleAmp * 0.35;
      rig.bodyBounce.position.y = bounce;
      rig.bodyBounce.rotation.z += (pitchTarget - rig.bodyBounce.rotation.z) * Math.min(dt * 8, 1);
      rig.exhaustCap.rotation.z =
        0.35 + Math.abs(Math.sin(elapsed * (curPhase === "driving_out" ? 32 : 12))) * (curPhase === "driving_out" ? 0.45 : 0.14);

      // Couple wheel rotation strictly to linear velocity
      if (Math.abs(velocityX) > 0.01) {
        for (const w of rig.wheels) {
          w.mesh.rotation.z -= (velocityX / w.radius) * dt;
        }
      }

      // Independent Left & Right Headlight choreography
      const wantLeft = curPhase === "stage1" || curPhase === "stage2" || curPhase === "driving_out";
      const wantRight = curPhase === "stage2" || curPhase === "driving_out";
      const revFlare = curPhase === "driving_out" ? 1.28 : 1.0;

      // Slight natural halogen warm-up flicker when switching on
      leftBeamPower += ((wantLeft ? revFlare : 0.04) - leftBeamPower) * Math.min(dt * 5.2, 1);
      rightBeamPower += ((wantRight ? revFlare : 0.0) - rightBeamPower) * Math.min(dt * 5.2, 1);

      rig.leftHeadlight.beamMat.uniforms.uIntensity.value = leftBeamPower;
      rig.leftHeadlight.beamMat.uniforms.uTime.value = elapsed;
      rig.leftHeadlight.spot.intensity = leftBeamPower * 44;
      rig.leftHeadlight.lensMat.emissiveIntensity = leftBeamPower * 4.2;
      rig.leftHeadlight.flareMat.opacity = Math.min(leftBeamPower * 0.72, 0.85);

      rig.rightHeadlight.beamMat.uniforms.uIntensity.value = rightBeamPower;
      rig.rightHeadlight.beamMat.uniforms.uTime.value = elapsed;
      rig.rightHeadlight.spot.intensity = rightBeamPower * 44;
      rig.rightHeadlight.lensMat.emissiveIntensity = rightBeamPower * 4.2;
      rig.rightHeadlight.flareMat.opacity = Math.min(rightBeamPower * 0.72, 0.85);

      // Keep tractor side moody & dimmed even with headlights ON so beams pop dramatically across the dark
      const litFactor = Math.min((leftBeamPower * 0.62 + rightBeamPower * 0.45), 1.0);
      hemi.intensity = 0.36 + litFactor * 0.42;
      moonLight.intensity = 0.58 + litFactor * 0.45;
      fillLight.intensity = 0.34 + litFactor * 0.52;
      warmRim.intensity = 0.62 + litFactor * 0.65;
      underGlow.intensity = 0.32 + litFactor * 0.95;
      renderer.toneMappingExposure = 0.98 + litFactor * 0.16;

      // Roof amber beacon & taillight subtle pulses
      const beaconPulse = 0.35 + Math.pow(Math.max(0, Math.sin(elapsed * 5.2)), 4) * 2.2;
      rig.beaconMat.emissiveIntensity = beaconPulse;
      rig.taillightMat.emissiveIntensity =
        curPhase === "entering" && enterProgress > 0.6 ? 2.4 : 0.85;

      // Spawn exhaust puffs from vertical stack
      puffTimer += dt;
      const puffInterval = curPhase === "driving_out" ? 0.07 : curPhase === "entering" ? 0.14 : 0.34;
      if (puffTimer >= puffInterval && puffs.length < 36) {
        puffTimer = 0;
        spawnPuff(
          tractorX + 1.02,
          3.06,
          0.25 - 0.42,
          curPhase === "driving_out" || curPhase === "entering"
        );
      }
      for (let i = puffs.length - 1; i >= 0; i--) {
        const p = puffs[i];
        p.life += dt;
        const t = p.life / p.maxLife;
        if (t >= 1) {
          scene.remove(p.sprite);
          p.sprite.material.dispose();
          puffs.splice(i, 1);
          continue;
        }
        p.sprite.position.x += p.vx * dt;
        p.sprite.position.y += p.vy * dt;
        p.sprite.position.z += p.vz * dt;
        p.sprite.scale.setScalar(0.24 + t * 0.92);
        p.sprite.material.opacity = (1 - t) * 0.32;
      }

      // Drift atmospheric dust motes
      const mPos = moteGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < moteCount; i++) {
        let mx = mPos.getX(i) + moteSpeeds[i] * dt * 0.45;
        if (mx > 10) mx = -10;
        mPos.setX(i, mx);
      }
      mPos.needsUpdate = true;

      // Subtle mouse parallax + dramatic low close-up swoop on Sign In so tractor rushes right past the lens!
      mouse.x += (mouse.tx - mouse.x) * Math.min(dt * 3, 1);
      mouse.y += (mouse.ty - mouse.y) * Math.min(dt * 3, 1);
      const exitLerp = curPhase === "driving_out" ? Math.min(exitElapsed / 0.85, 1) : 0;
      const exitEased = 1 - Math.pow(1 - exitLerp, 3);
      camera.position.set(
        baseCamPos.x + mouse.x * 0.48 * (1 - exitEased) + exitEased * -1.05,
        baseCamPos.y - mouse.y * 0.22 * (1 - exitEased) + exitEased * -0.98,
        baseCamPos.z + exitEased * -6.55
      );
      camera.lookAt(
        baseCamLook.x + mouse.x * 0.18 * (1 - exitEased) + exitEased * Math.min(tractorX + 1.6, 4.2) * 0.42,
        baseCamLook.y + exitEased * -0.22,
        baseCamLook.z + exitEased * 0.2
      );

      renderer.render(scene, camera);
    };

    rafId = requestAnimationFrame(animate);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("resize", handleResize);
      puffs.forEach((p) => p.sprite.material.dispose());
      soilTex.map.dispose();
      soilTex.bumpMap.dispose();
      soilTex.roughnessMap.dispose();
      grilleTex.dispose();
      smokeTex.dispose();
      renderer.dispose();
    };
  }, []);

  if (webglFailed) {
    return (
      <img
        src="/images/login-hero-farmer.jpg"
        alt="Indian farmer with tractor at sunrise"
        className={`absolute inset-0 h-full w-full object-cover object-center ${className}`}
      />
    );
  }

  return (
    <div
      ref={containerRef}
      className={`absolute inset-0 h-full w-full ${className}`}
      aria-hidden="true"
    />
  );
}
