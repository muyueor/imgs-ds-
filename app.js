import * as THREE from "./assets/vendor/three.module.min.js";

(() => {
  "use strict";

  const memories = Array.isArray(window.CHRISTMAS_MEMORIES) ? window.CHRISTMAS_MEMORIES : [];
  const total = memories.length;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const stage = document.getElementById("treeStage");
  const sceneWrap = document.getElementById("treeSceneWrap");
  const canvas = document.getElementById("giftScene");
  const fallbackTree = document.querySelector(".tree-fallback");
  const constellation = document.getElementById("giftConstellation");
  const starButton = document.getElementById("starButton");
  const statusText = document.getElementById("statusText");
  const hangingCount = document.getElementById("hangingCount");
  const treeCaption = document.getElementById("treeCaption");
  const replayOrbs = document.getElementById("replayOrbs");
  const backToTree = document.getElementById("backToTree");
  const journeySteps = [...document.querySelectorAll(".journey-step")];

  const viewer = document.getElementById("viewer");
  const viewerClose = viewer.querySelector(".viewer-close");
  const openedGift = document.getElementById("openedGift");
  const photoFrame = document.getElementById("photoFrame");
  const photoImage = document.getElementById("photoImage");
  const photoTitle = document.getElementById("photoTitle");
  const photoCaption = document.getElementById("photoCaption");
  const photoIndex = document.getElementById("photoIndex");
  const viewerCurrent = document.getElementById("viewerCurrent");
  const viewerTotal = document.getElementById("viewerTotal");
  const prevButton = document.getElementById("prevPhoto");
  const nextButton = document.getElementById("nextPhoto");

  const timers = new Set();
  let currentIndex = -1;
  let viewerOpen = false;
  let giftsReady = false;
  let lastTrigger = null;
  let imageLoadToken = 0;

  if (treeCaption) treeCaption.querySelector("strong").textContent = total + " 段时光 · 等你拆开";
  hangingCount.textContent = total + " 份礼物";
  viewerTotal.textContent = String(total).padStart(2, "0");

  const later = (fn, delay) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, delay);
    timers.add(id);
    return id;
  };
  const clearTimers = () => {
    timers.forEach((id) => window.clearTimeout(id));
    timers.clear();
  };
  const clamp = (value, min = 0, max = 1) => Math.min(max, Math.max(min, value));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const smoothstep = (a, b, value) => smooth(clamp((value - a) / (b - a)));

  const seeded = (seed) => {
    let value = seed % 2147483647;
    if (value <= 0) value += 2147483646;
    return () => {
      value = (value * 16807) % 2147483647;
      return (value - 1) / 2147483646;
    };
  };
  const random = seeded(12252026);

  function resizeScene() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    let scale;
    if (width > 1120) {
      const widthScale = (width - 575) / 720;
      const heightScale = (Math.max(height, 800) - 118) / 760;
      scale = Math.max(0.68, Math.min(1.05, widthScale, heightScale));
    } else {
      scale = Math.min(1, (width - 20) / 700);
    }
    scale = Math.max(0.42, scale);
    document.documentElement.style.setProperty("--scene-scale", scale.toFixed(4));
    sceneWrap.style.height = Math.round(760 * scale) + "px";
  }
  resizeScene();
  window.addEventListener("resize", resizeScene, { passive: true });

  function setJourney(activeName) {
    const order = ["orbs", "star", "gifts"];
    const activeIndex = order.indexOf(activeName);
    journeySteps.forEach((step, index) => {
      step.classList.toggle("is-active", index === activeIndex);
      step.classList.toggle("is-done", index < activeIndex);
    });
  }

  const palettes = [
    ["#b63746", "#d25360", "#f4d18b", 0], ["#1d654e", "#2e8268", "#f2bd68", 1],
    ["#173c5c", "#285f84", "#ef7e80", 2], ["#e8d6af", "#fff0cf", "#b83845", 3],
    ["#6d3f66", "#905b88", "#f3c66d", 4], ["#75432e", "#9a5d40", "#f2d49b", 5],
    ["#317078", "#4e9ba0", "#fff0bd", 6], ["#d46a4d", "#ef8d6c", "#1e6652", 7],
    ["#d6a936", "#f0cb6a", "#a8323f", 8], ["#29334d", "#435273", "#f4c86f", 9],
    ["#ead8b7", "#fff0d4", "#2d725c", 10], ["#8f2f46", "#b6475e", "#f7d57f", 11]
  ];
  const giftWidths = [0.34, 0.39, 0.31, 0.37, 0.42, 0.32, 0.36, 0.4, 0.3, 0.38, 0.35, 0.37];
  const giftHeights = [0.33, 0.38, 0.29, 0.35, 0.4, 0.31, 0.34, 0.37, 0.28, 0.36, 0.32, 0.35];
  const tierSettings = [
    { y: -1.36, count: 7 }, { y: -0.94, count: 7 }, { y: -0.55, count: 6 },
    { y: -0.17, count: 5 }, { y: 0.2, count: 4 }, { y: 0.56, count: 3 },
    { y: 0.9, count: 2 }, { y: 1.2, count: 2 }
  ];

  const TREE_SPIN = 0.235;
  const ORB_DURATION = 5550;
  const GIFT_STAGGER = 58;
  const GIFT_FLIGHT = 1380;
  const TRAIL_POINTS = 26;

  let webglReady = false;
  let renderer;
  let scene;
  let camera;
  let treeMaterial;
  let treeGlow = 0.62;
  let treeReveal = 0;
  let particleField;
  let particleEnergy = 0;
  const particleData = [];
  const garlandPearls = [];
  const garlandHalos = [];
  const orbBodies = [];
  const orbTrails = [];
  const giftViews = [];
  const pickMeshes = [];
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const qTree = new THREE.Quaternion();
  const qLocal = new THREE.Quaternion();
  const qArc = new THREE.Quaternion();
  const identityQuat = new THREE.Quaternion();
  const tempEuler = new THREE.Euler(0, 0, 0, "YXZ");
  const tempVecA = new THREE.Vector3();
  const tempVecB = new THREE.Vector3();
  const tempVecC = new THREE.Vector3();
  const tempVecD = new THREE.Vector3();
  const tempTarget = new THREE.Vector3();
  const tempQuat = new THREE.Quaternion();
  const tempMatrix = new THREE.Matrix4();
  const tempScale = new THREE.Vector3();
  let hoverIndex = -1;
  let pointerDownIndex = -1;
  let lastFrame = performance.now();

  const showState = { mode: "orbs", orbStart: performance.now(), hangStart: 0 };

  function radiusAt(y) {
    const progress = clamp((2.08 - y) / 4.12);
    return Math.pow(progress, 1.04) * 1.64;
  }

  function pilePosition(index) {
    let row;
    let position;
    let count;
    if (index < 11) {
      row = 0; position = index; count = 11;
    } else if (index < 20) {
      row = 1; position = index - 11; count = 9;
    } else if (index < 27) {
      row = 2; position = index - 20; count = 7;
    } else if (index < 32) {
      row = 3; position = index - 27; count = 5;
    } else {
      row = 4; position = index - 32; count = 4;
    }
    const halfWidth = [1.68, 1.43, 1.12, 0.76, 0.46][row];
    const x = -halfWidth + (position / Math.max(1, count - 1)) * halfWidth * 2 + (random() - 0.5) * 0.095;
    const y = [-2.47, -2.25, -2.02, -1.8, -1.59][row] + (random() - 0.5) * 0.07;
    const z = [0.7, 0.9, 1.06, 1.2, 1.32][row] + (random() - 0.5) * 0.24;
    return new THREE.Vector3(x, y, z);
  }

  function makeTarget(index) {
    let cursor = 0;
    for (let tierIndex = 0; tierIndex < tierSettings.length; tierIndex += 1) {
      const tier = tierSettings[tierIndex];
      if (index < cursor + tier.count) {
        const position = index - cursor;
        const spread = tier.count === 1 ? 0.6 : 0.22;
        const angle = (position / tier.count) * Math.PI * 2 + tierIndex * 0.68 + (random() - 0.5) * spread;
        const radius = radiusAt(tier.y) + 0.015 + (random() - 0.5) * 0.035;
        return {
          position: new THREE.Vector3(Math.sin(angle) * radius, tier.y + (random() - 0.5) * 0.055, Math.cos(angle) * radius),
          angle,
          rx: (random() - 0.5) * 0.12 + 0.03,
          rz: (random() - 0.5) * 0.2
        };
      }
      cursor += tier.count;
    }
    return { position: new THREE.Vector3(0, 1.45, 0.2), angle: 0, rx: 0, rz: 0 };
  }

  function makeEnvironment() {
    const envCanvas = document.createElement("canvas");
    envCanvas.width = 1024;
    envCanvas.height = 512;
    const ctx = envCanvas.getContext("2d");
    const gradient = ctx.createLinearGradient(0, 0, 0, 512);
    gradient.addColorStop(0, "#173b35");
    gradient.addColorStop(0.42, "#6d5637");
    gradient.addColorStop(0.58, "#164137");
    gradient.addColorStop(1, "#061a18");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 1024, 512);
    const glow = (x, y, radius, color, alpha) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, radius);
      g.addColorStop(0, color);
      g.addColorStop(1, "transparent");
      ctx.globalAlpha = alpha;
      ctx.fillStyle = g;
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      ctx.globalAlpha = 1;
    };
    glow(260, 175, 210, "#fff1c3", 0.96);
    glow(742, 205, 190, "#78d6cc", 0.65);
    glow(500, 74, 150, "#ffd384", 0.58);
    glow(880, 330, 230, "#bf5e46", 0.46);
    const texture = new THREE.CanvasTexture(envCanvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.mapping = THREE.EquirectangularReflectionMapping;
    return texture;
  }

  function makePatternTexture(base, pattern) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    ctx.lineCap = "round";
    const light = "rgba(255,244,211,.26)";
    const dark = "rgba(20,29,26,.19)";
    if (pattern === 0) {
      ctx.strokeStyle = light; ctx.lineWidth = 7;
      for (let x = -120; x < 380; x += 42) { ctx.beginPath(); ctx.moveTo(x, 256); ctx.lineTo(x + 150, 0); ctx.stroke(); }
    } else if (pattern === 1) {
      ctx.fillStyle = light;
      for (let y = 20; y < 256; y += 42) for (let x = 20 + ((y / 42) % 2) * 21; x < 256; x += 42) { ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill(); }
    } else if (pattern === 2) {
      ctx.fillStyle = dark;
      for (let x = 12; x < 256; x += 34) ctx.fillRect(x, 0, 5, 256);
      ctx.fillStyle = light;
      for (let x = 28; x < 256; x += 34) ctx.fillRect(x, 0, 2, 256);
    } else if (pattern === 3) {
      ctx.fillStyle = "rgba(165,45,57,.22)";
      for (let y = 20; y < 256; y += 40) for (let x = 20; x < 256; x += 40) { ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.fill(); }
    } else if (pattern === 4) {
      ctx.strokeStyle = light; ctx.lineWidth = 4;
      for (let k = -256; k < 512; k += 48) { ctx.beginPath(); ctx.moveTo(k, 256); ctx.lineTo(k + 256, 0); ctx.stroke(); }
      for (let k = 0; k < 512; k += 48) { ctx.beginPath(); ctx.moveTo(k, 0); ctx.lineTo(k - 256, 256); ctx.stroke(); }
    } else if (pattern === 5 || pattern === 10) {
      ctx.fillStyle = pattern === 10 ? "rgba(183,52,68,.22)" : light;
      for (let x = 12; x < 256; x += 38) ctx.fillRect(x, 0, 7, 256);
      for (let y = 12; y < 256; y += 38) ctx.fillRect(0, y, 256, 7);
    } else if (pattern === 6) {
      ctx.strokeStyle = light; ctx.lineWidth = 6;
      for (let x = -20; x < 300; x += 48) { ctx.beginPath(); ctx.arc(x, 70, 41, 0, Math.PI); ctx.stroke(); }
      for (let x = 4; x < 320; x += 48) { ctx.beginPath(); ctx.arc(x, 198, 41, 0, Math.PI); ctx.stroke(); }
    } else if (pattern === 7) {
      ctx.strokeStyle = light; ctx.lineWidth = 14;
      for (let x = -160; x < 420; x += 54) { ctx.beginPath(); ctx.moveTo(x, 256); ctx.lineTo(x + 160, 0); ctx.stroke(); }
    } else if (pattern === 8) {
      ctx.fillStyle = "rgba(255,238,178,.44)";
      for (let y = 12; y < 256; y += 26) for (let x = 10 + ((y / 26) % 2) * 13; x < 256; x += 26) { ctx.beginPath(); ctx.arc(x, y, 2.3, 0, Math.PI * 2); ctx.fill(); }
    } else {
      ctx.strokeStyle = "rgba(255,238,205,.29)"; ctx.lineWidth = 5;
      for (let y = 18; y < 256; y += 38) for (let x = 18; x < 256; x += 38) {
        ctx.beginPath(); ctx.moveTo(x, y - 8); ctx.lineTo(x, y + 8); ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y); ctx.stroke();
      }
    }
    const gradient = ctx.createLinearGradient(0, 0, 0, 256);
    gradient.addColorStop(0, "rgba(255,255,255,.11)");
    gradient.addColorStop(0.48, "rgba(255,255,255,0)");
    gradient.addColorStop(1, "rgba(0,0,0,.14)");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 256, 256);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return texture;
  }

  function makeTagTexture(index) {
    const c = document.createElement("canvas");
    c.width = 160; c.height = 72;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff0ce"; ctx.fillRect(0, 0, 160, 72);
    ctx.strokeStyle = "rgba(119,75,38,.35)"; ctx.lineWidth = 4; ctx.strokeRect(4, 4, 152, 64);
    ctx.fillStyle = "#263c33"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "700 29px Georgia";
    ctx.fillText("No. " + String(index + 1).padStart(2, "0"), 80, 38);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return texture;
  }

  function makeRadialTexture() {
    const c = document.createElement("canvas");
    c.width = 128; c.height = 128;
    const ctx = c.getContext("2d");
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.18, "rgba(255,255,255,.94)");
    g.addColorStop(0.45, "rgba(255,255,255,.38)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    const texture = new THREE.CanvasTexture(c);
    texture.colorSpace = THREE.SRGBColorSpace;
    return texture;
  }

  function roundedBoxGeometry(width, height, depth, radius = 0.035) {
    const shape = new THREE.Shape();
    const x = -width / 2;
    const y = -height / 2;
    const r = Math.min(radius, width * 0.17, height * 0.17);
    shape.moveTo(x + r, y);
    shape.lineTo(x + width - r, y);
    shape.quadraticCurveTo(x + width, y, x + width, y + r);
    shape.lineTo(x + width, y + height - r);
    shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
    shape.lineTo(x + r, y + height);
    shape.quadraticCurveTo(x, y + height, x, y + height - r);
    shape.lineTo(x, y + r);
    shape.quadraticCurveTo(x, y, x + r, y);
    const geometry = new THREE.ExtrudeGeometry(shape, {
      depth, steps: 1, bevelEnabled: true, bevelSegments: 2,
      bevelSize: r * 0.34, bevelThickness: r * 0.34, curveSegments: 2
    });
    geometry.center();
    geometry.computeVertexNormals();
    return geometry;
  }

  function addBar(group, material, sx, sy, sz, x, y, z) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), material);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  }

  function buildGift(index, theme) {
    const width = giftWidths[index % giftWidths.length] * (index % 9 === 4 ? 1.12 : 1);
    const height = giftHeights[index % giftHeights.length] * (index % 9 === 7 ? 1.16 : index % 9 === 4 ? 0.83 : 1);
    const depth = 0.17 + (index % 4) * 0.022;
    const [base, lid, ribbon, pattern] = palettes[theme];
    const bodyMaterial = new THREE.MeshPhysicalMaterial({
      map: makePatternTexture(base, pattern), roughness: 0.47, clearcoat: 0.25,
      clearcoatRoughness: 0.46, sheen: 0.22, sheenColor: new THREE.Color(lid)
    });
    const lidMaterial = new THREE.MeshPhysicalMaterial({ color: lid, roughness: 0.38, clearcoat: 0.42, clearcoatRoughness: 0.3 });
    const ribbonMaterial = new THREE.MeshPhysicalMaterial({ color: ribbon, roughness: 0.27, clearcoat: 0.72, clearcoatRoughness: 0.24, sheen: 0.8 });
    const cordMaterial = new THREE.MeshStandardMaterial({ color: 0xf4d18b, metalness: 0.58, roughness: 0.28, transparent: true, opacity: 0.72 });

    const group = new THREE.Group();
    group.name = "memory-gift-" + (index + 1);
    const body = new THREE.Mesh(roundedBoxGeometry(width, height, depth), bodyMaterial);
    body.castShadow = true; body.receiveShadow = true; body.userData.giftIndex = index;
    group.add(body); pickMeshes.push(body);

    const lidHeight = clamp(height * 0.2, 0.05, 0.085);
    const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(width * 1.075, lidHeight, depth * 1.075), lidMaterial);
    lidMesh.position.y = height / 2 + lidHeight * 0.06;
    lidMesh.castShadow = true; lidMesh.receiveShadow = true; lidMesh.userData.giftIndex = index;
    group.add(lidMesh); pickMeshes.push(lidMesh);

    const ribbonWidth = clamp(width * 0.12, 0.034, 0.052);
    const wrap = 0.016;
    const frontZ = depth / 2 + 0.026;
    const topY = height / 2 + lidHeight * 0.56 + 0.02;
    const frontVert = addBar(group, ribbonMaterial, ribbonWidth, topY + height / 2, wrap, 0, (topY - height / 2) / 2, frontZ);
    const frontHoriz = addBar(group, ribbonMaterial, width * 1.02, ribbonWidth, wrap, 0, height * 0.04, frontZ + 0.006);
    addBar(group, ribbonMaterial, ribbonWidth, topY + height / 2, wrap, 0, (topY - height / 2) / 2, -frontZ);
    addBar(group, ribbonMaterial, width * 1.02, ribbonWidth, wrap, 0, height * 0.04, -frontZ - 0.006);
    addBar(group, ribbonMaterial, ribbonWidth, wrap, depth * 1.04, 0, topY, 0);
    [frontVert, frontHoriz].forEach((mesh) => { mesh.userData.giftIndex = index; pickMeshes.push(mesh); });

    const bowGeometry = new THREE.TorusGeometry(Math.max(0.07, width * 0.105), 0.026, 7, 22);
    const bowLeft = new THREE.Mesh(bowGeometry, ribbonMaterial);
    bowLeft.scale.set(1.15, 0.63, 1);
    bowLeft.position.set(-width * 0.105, topY + 0.055, frontZ + 0.03);
    bowLeft.rotation.z = 0.38;
    bowLeft.castShadow = true;
    group.add(bowLeft);
    const bowRight = bowLeft.clone();
    bowRight.position.x = width * 0.105;
    bowRight.rotation.z = -0.38;
    group.add(bowRight);
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.048, 14, 10), ribbonMaterial);
    knot.scale.set(1, 0.72, 0.75);
    knot.position.set(0, topY + 0.048, frontZ + 0.055);
    knot.castShadow = true;
    group.add(knot);

    const cordCurve = new THREE.QuadraticBezierCurve3(
      new THREE.Vector3(0, topY + 0.085, frontZ + 0.02),
      new THREE.Vector3(width * 0.04, topY + 0.25, 0.01),
      new THREE.Vector3(0, topY + 0.42, -depth * 0.52)
    );
    const cord = new THREE.Mesh(new THREE.TubeGeometry(cordCurve, 10, 0.0055, 5, false), cordMaterial);
    cord.visible = false;
    group.add(cord);

    const tagMaterial = new THREE.MeshBasicMaterial({ map: makeTagTexture(index), transparent: true, depthWrite: false, toneMapped: false });
    const tag = new THREE.Mesh(new THREE.PlaneGeometry(0.145, 0.066), tagMaterial);
    tag.position.set(width * 0.22, -height * 0.2, frontZ + 0.018);
    tag.rotation.z = -0.1;
    tag.renderOrder = 3;
    group.add(tag);

    const pile = pilePosition(index);
    const target = makeTarget(index);
    const pileQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(
      (random() - 0.5) * 0.16, (random() - 0.5) * 0.52, (random() - 0.5) * 0.32, "YXZ"
    ));
    const view = {
      index, group, cord, pilePosition: pile, pileQuat,
      targetPosition: target.position, targetAngle: target.angle,
      targetRx: target.rx, targetRz: target.rz,
      state: "pile", hangAt: 0,
      pileScale: 0.84 * (1 + ((index % 5) - 2) * 0.012),
      targetScale: 0.72 * (1 + ((index % 5) - 2) * 0.014),
      phase: random() * Math.PI * 2, pulseStart: -10000
    };
    group.traverse((child) => { if (child.isMesh) child.userData.giftIndex = index; });
    scene.add(group);
    return view;
  }

  function buildAccessibleGifts() {
    constellation.textContent = "";
    giftViews.forEach((view) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "gift-a11y";
      button.dataset.index = String(view.index);
      button.tabIndex = -1;
      button.disabled = true;
      button.textContent = "打开第 " + (view.index + 1) + " 份礼物：" + (memories[view.index]?.title || "一段回忆");
      button.addEventListener("focus", () => { if (giftsReady) hoverIndex = view.index; });
      button.addEventListener("blur", () => { if (hoverIndex === view.index) hoverIndex = -1; });
      button.addEventListener("click", () => {
        if (!giftsReady) return;
        view.pulseStart = performance.now();
        lastTrigger = button;
        openViewer(view.index);
      });
      constellation.appendChild(button);
      view.button = button;
    });
  }

  function createTree() {
    const treeTexture = new THREE.TextureLoader().load(window.CHRISTMAS_TREE_DATA || "renders/christmas-tree-web.png");
    treeTexture.colorSpace = THREE.SRGBColorSpace;
    treeTexture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    treeTexture.minFilter = THREE.LinearMipmapLinearFilter;
    treeTexture.magFilter = THREE.LinearFilter;
    treeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: treeTexture },
        uGlow: { value: treeGlow },
        uReveal: { value: 0 }
      },
      vertexShader: `
        varying vec2 vUv;
        varying float vHeight;
        void main() {
          vUv = uv;
          vHeight = position.y;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D uMap;
        uniform float uGlow;
        uniform float uReveal;
        varying vec2 vUv;
        varying float vHeight;
        void main() {
          vec4 texel = texture2D(uMap, vUv);
          float edgeY = mix(-2.16, 2.22, uReveal);
          float visible = 1.0 - smoothstep(edgeY - 0.045, edgeY + 0.035, vHeight);
          if (texel.a < 0.028 || visible < 0.012) discard;
          vec3 color = texel.rgb * uGlow;
          float formingEdge = smoothstep(edgeY - 0.28, edgeY, vHeight) * visible;
          color += vec3(0.82, 1.28, 0.96) * formingEdge * (1.0 - smoothstep(0.97, 1.0, uReveal)) * 0.9;
          gl_FragColor = vec4(color, texel.a * visible);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
      transparent: true,
      depthWrite: true,
      depthTest: true,
      side: THREE.DoubleSide,
      toneMapped: false
    });
    const treeMesh = new THREE.Mesh(new THREE.PlaneGeometry(3.36, 4.2), treeMaterial);
    treeMesh.position.set(0, 0.045, 0);
    treeMesh.renderOrder = 8;
    scene.add(treeMesh);
  }

  function createGarland() {
    const count = 260;
    const geometry = new THREE.SphereGeometry(0.026, 7, 5);
    const pearlMaterial = new THREE.MeshBasicMaterial({ color: 0xffefb6, toneMapped: false });
    const haloMaterial = new THREE.MeshBasicMaterial({
      color: 0xffd77c, transparent: true, opacity: 0.2, depthWrite: false,
      depthTest: true, toneMapped: false
    });
    const pearls = new THREE.InstancedMesh(geometry, pearlMaterial, count);
    const halos = new THREE.InstancedMesh(geometry, haloMaterial, count);
    pearls.count = 0; halos.count = 0;
    pearls.frustumCulled = false; halos.frustumCulled = false;
    pearls.renderOrder = 10; halos.renderOrder = 11;

    for (let index = 0; index < count; index += 1) {
      const progress = index / (count - 1);
      const y = lerp(-1.72, 1.64, progress) + Math.sin(progress * Math.PI * 7) * 0.022;
      const angle = 0.35 + progress * Math.PI * 2 * 4.38 + Math.sin(progress * Math.PI * 4) * 0.06;
      const radius = radiusAt(y) + 0.068 + Math.sin(progress * Math.PI * 12) * 0.018;
      tempVecA.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius);
      const size = 0.68 + (0.5 + 0.5 * Math.sin(index * 2.13)) * 0.54;
      tempScale.setScalar(size);
      tempMatrix.compose(tempVecA, identityQuat, tempScale);
      pearls.setMatrixAt(index, tempMatrix);
      tempScale.setScalar(size * 2.55);
      tempMatrix.compose(tempVecA, identityQuat, tempScale);
      halos.setMatrixAt(index, tempMatrix);
    }
    pearls.instanceMatrix.needsUpdate = true;
    halos.instanceMatrix.needsUpdate = true;
    scene.add(pearls, halos);
    garlandPearls.push(pearls);
    garlandHalos.push(halos);
  }

  function createParticleField() {
    const count = 240;
    const geometry = new THREE.SphereGeometry(1, 6, 4);
    const material = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, opacity: 0.92, depthWrite: false,
      depthTest: true, toneMapped: false
    });
    particleField = new THREE.InstancedMesh(geometry, material, count);
    particleField.frustumCulled = false;
    particleField.renderOrder = 14;
    const palette = [
      new THREE.Color("#ffe6a5"), new THREE.Color("#fff8df"), new THREE.Color("#ffc85d"),
      new THREE.Color("#7ee9df"), new THREE.Color("#ef6b70"), new THREE.Color("#52c98a")
    ];
    for (let index = 0; index < count; index += 1) {
      particleData.push({
        angle: random() * Math.PI * 2,
        speed: 0.48 + random() * 1.18,
        radius: 0.42 + random() * 1.03,
        height: random(),
        phase: random() * Math.PI * 2,
        size: 0.018 + Math.pow(random(), 1.8) * 0.038,
        floorRadius: 0.18 + Math.pow(random(), 0.72) * 1.72,
        floorDepth: 0.34 + random() * 0.75,
        floorHeight: random() * 0.34
      });
      const color = palette[index % palette.length];
      particleField.setColorAt(index, color);
    }
    particleField.instanceColor.needsUpdate = true;
    scene.add(particleField);
  }

  function createOrbs() {
    const glowTexture = makeRadialTexture();
    const orbOptions = [
      { halo: "#ff9d2f", core: "#fff1b6" },
      { halo: "#36d8e0", core: "#ddffff" }
    ];
    orbOptions.forEach((option) => {
      const coreMaterial = new THREE.MeshBasicMaterial({ color: option.core, transparent: true, depthWrite: false, depthTest: true, toneMapped: false });
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.052, 22, 16), coreMaterial);
      core.renderOrder = 32;
      const haloMaterial = new THREE.SpriteMaterial({ map: glowTexture, color: option.halo, transparent: true, opacity: 0.88, depthWrite: false, depthTest: true, toneMapped: false });
      const halo = new THREE.Sprite(haloMaterial);
      halo.scale.set(0.62, 0.62, 1); halo.renderOrder = 31;
      const outerMaterial = new THREE.SpriteMaterial({ map: glowTexture, color: option.halo, transparent: true, opacity: 0.26, depthWrite: false, depthTest: true, toneMapped: false });
      const outer = new THREE.Sprite(outerMaterial);
      outer.scale.set(1.25, 1.25, 1); outer.renderOrder = 30;
      scene.add(core, halo, outer);
      orbBodies.push({ core, halo, outer, coreMaterial, haloMaterial, outerMaterial });
    });
    orbOptions.forEach((option, orbIndex) => {
      const trail = [];
      for (let trailIndex = 0; trailIndex < TRAIL_POINTS; trailIndex += 1) {
        const material = new THREE.SpriteMaterial({
          map: glowTexture, color: option.halo, transparent: true, opacity: 0,
          depthWrite: false, depthTest: true, toneMapped: false
        });
        const sprite = new THREE.Sprite(material);
        sprite.visible = false;
        sprite.renderOrder = 26 + orbIndex;
        scene.add(sprite);
        trail.push({ sprite, material });
      }
      orbTrails.push(trail);
    });
  }

  function initWebGL() {
    try {
      renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: "high-performance" });
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
      renderer.setSize(700, 760, false);
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setClearColor(0x000000, 0);

      scene = new THREE.Scene();
      scene.environment = makeEnvironment();
      scene.environmentIntensity = 0.85;
      camera = new THREE.PerspectiveCamera(34, 700 / 760, 0.1, 30);
      camera.position.set(0, 0.12, 9.5);
      camera.lookAt(0, 0.02, 0);

      scene.add(new THREE.HemisphereLight(0xfff1d2, 0x08251f, 1.55));
      const keyLight = new THREE.DirectionalLight(0xffe2ad, 3.6);
      keyLight.position.set(-3.8, 4.8, 5.8);
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(2048, 2048);
      keyLight.shadow.camera.left = -4; keyLight.shadow.camera.right = 4;
      keyLight.shadow.camera.top = 4.5; keyLight.shadow.camera.bottom = -4.5;
      keyLight.shadow.camera.near = 0.5; keyLight.shadow.camera.far = 16;
      keyLight.shadow.bias = -0.0005;
      scene.add(keyLight);
      const coolLight = new THREE.DirectionalLight(0x69d7d0, 1.7);
      coolLight.position.set(4.2, 1.8, 3.2);
      scene.add(coolLight);
      const amberPool = new THREE.PointLight(0xffb447, 42, 8, 2);
      amberPool.position.set(-2.4, -1.55, 3.4);
      scene.add(amberPool);
      const tealPool = new THREE.PointLight(0x45bcb4, 22, 7, 2);
      tealPool.position.set(2.5, -0.7, 2.8);
      scene.add(tealPool);

      createTree();
      createGarland();
      createParticleField();
      createOrbs();
      memories.forEach((_, index) => giftViews.push(buildGift(index, index % palettes.length)));
      buildAccessibleGifts();
      bindCanvasEvents();
      resetGiftsToPile();
      webglReady = true;
      window.requestAnimationFrame(animateShowcase);
    } catch (error) {
      console.warn("WebGL showcase could not start; using the static tree fallback.", error);
      webglReady = false;
      if (fallbackTree) fallbackTree.classList.add("is-fallback");
      buildFallbackAccess();
    }
  }

  function buildFallbackAccess() {
    constellation.textContent = "";
    memories.forEach((memory, index) => {
      const button = document.createElement("button");
      button.type = "button"; button.className = "gift-a11y"; button.tabIndex = -1;
      button.textContent = "打开第 " + (index + 1) + " 份礼物：" + memory.title;
      button.addEventListener("click", () => { if (giftsReady) openViewer(index); });
      constellation.appendChild(button);
    });
  }

  function resetGiftsToPile() {
    hoverIndex = -1;
    canvas.style.cursor = "default";
    giftViews.forEach((view) => {
      view.state = "pile";
      view.cord.visible = false;
      view.group.position.copy(view.pilePosition);
      view.group.quaternion.copy(view.pileQuat);
      view.group.scale.setScalar(view.pileScale);
    });
  }

  function updateGiftAccess(enabled) {
    giftViews.forEach((view) => {
      if (!view.button) return;
      view.button.tabIndex = enabled ? 0 : -1;
      view.button.disabled = !enabled;
    });
  }

  function restartOrbShow() {
    clearTimers();
    giftsReady = false;
    updateGiftAccess(false);
    stage.classList.remove("star-ready", "gifts-hanging", "orbs-done");
    starButton.disabled = true;
    hangingCount.textContent = total + " 份礼物";
    statusText.textContent = reducedMotion ? "星芒已为你点亮，点击即可让礼物上树。" : "两束光球正在沿树身盘旋上升…";
    setJourney("orbs");
    showState.mode = "orbs";
    showState.orbStart = performance.now();
    showState.hangStart = 0;
    treeReveal = 0;
    particleEnergy = 0;
    if (treeMaterial) {
      treeMaterial.uniforms.uReveal.value = 0;
      treeMaterial.uniforms.uGlow.value = 0.62;
    }
    resetGiftsToPile();
    later(() => makeStarReady(), reducedMotion ? 80 : ORB_DURATION + 170);
  }

  function makeStarReady() {
    if (stage.classList.contains("gifts-hanging")) return;
    showState.mode = "star";
    if (reducedMotion) {
      treeReveal = 1;
      treeMaterial.uniforms.uReveal.value = 1;
      garlandPearls.forEach((pearls) => { pearls.count = 260; });
      garlandHalos.forEach((halos) => { halos.count = 260; });
    }
    stage.classList.add("star-ready", "orbs-done");
    starButton.disabled = false;
    setJourney("star");
    statusText.textContent = "两束光已汇成星芒，点击树顶的星星。";
  }

  function beginHanging() {
    if (!stage.classList.contains("star-ready") || stage.classList.contains("gifts-hanging")) return;
    clearTimers();
    stage.classList.remove("star-ready");
    stage.classList.add("gifts-hanging");
    starButton.disabled = true;
    setJourney("gifts");
    statusText.textContent = "礼物正沿弧线逐份挂上旋转的圣诞树…";
    treeCaption.querySelector("strong").textContent = "礼物正在挂上枝头…";
    showState.mode = "hanging";
    showState.hangStart = performance.now();
    hoverIndex = -1;
    canvas.style.cursor = "default";

    giftViews.forEach((view, index) => {
      view.state = "waiting";
      view.hangAt = showState.hangStart + (reducedMotion ? 0 : index * GIFT_STAGGER);
    });

    const stagger = reducedMotion ? 0 : GIFT_STAGGER;
    giftViews.forEach((_, index) => {
      later(() => { hangingCount.textContent = (index + 1) + " / " + total + " 已上树"; }, index * stagger + 170);
    });
    later(() => {
      showState.mode = "hung";
      giftsReady = true;
      updateGiftAccess(true);
      hangingCount.textContent = total + " 份回忆已点亮";
      statusText.textContent = "树已点亮，轻点任意礼物盒，拆开一段回忆。";
      treeCaption.querySelector("strong").textContent = total + " 段时光 · 正在旋转";
    }, reducedMotion ? 90 : (total - 1) * GIFT_STAGGER + GIFT_FLIGHT + 120);
  }

  function treeAngleAt(time) {
    if (showState.mode === "hanging" || showState.mode === "hung") {
      return -0.1 + ((time - showState.hangStart) / 1000) * TREE_SPIN;
    }
    return -0.1;
  }

  function orbPoint(index, t, target) {
    const u = clamp(t);
    const motion = u * 0.27 + smooth(u) * 0.73;
    const converge = smoothstep(0.77, 1, u);
    const basePhase = 0.34;
    const phase = index === 0 ? basePhase : basePhase + Math.PI * (1 - converge);
    const angle = phase + motion * Math.PI * 2 * 1.58 + Math.sin(u * Math.PI * 5 + index * 1.7) * 0.065 * (1 - converge);
    const y = lerp(-1.78, 1.67, motion) + Math.sin(u * Math.PI * 7 + index * 2.1) * 0.06 * (1 - converge);
    let radius = lerp(1.48, 0.14, smoothstep(0, 0.9, motion));
    radius += Math.sin(u * Math.PI * 13 + index * 2.3) * 0.055 * (1 - converge);
    radius *= 1 - smoothstep(0.82, 1, u) * 0.95;
    target.set(Math.sin(angle) * radius, y, Math.cos(angle) * radius * 1.05);
    return target;
  }

  function updateOrbs(time) {
    const active = showState.mode === "orbs" && !reducedMotion;
    const progress = active ? clamp((time - showState.orbStart) / ORB_DURATION) : 1;
    const overall = active ? smoothstep(0, 0.055, progress) * (1 - smoothstep(0.955, 1, progress)) : 0;
    orbBodies.forEach((body, index) => {
      orbPoint(index, progress, tempVecA);
      body.core.position.copy(tempVecA);
      body.halo.position.copy(tempVecA);
      body.outer.position.copy(tempVecA);
      const visible = active && overall > 0.005;
      body.core.visible = visible; body.halo.visible = visible; body.outer.visible = visible;
      const pulse = 1 + Math.sin(time * 0.014 + index * 2) * 0.12;
      body.halo.scale.setScalar(0.59 * pulse);
      body.outer.scale.setScalar(1.18 + Math.sin(time * 0.008 + index) * 0.08);
      body.coreMaterial.opacity = overall;
      body.haloMaterial.opacity = 0.88 * overall;
      body.outerMaterial.opacity = 0.24 * overall;
    });
    for (let orbIndex = 0; orbIndex < 2; orbIndex += 1) {
      for (let trailIndex = 0; trailIndex < TRAIL_POINTS; trailIndex += 1) {
        const item = orbTrails[orbIndex][trailIndex];
        const trailT = progress - trailIndex * 0.0125;
        orbPoint(orbIndex, trailT, tempVecA);
        item.sprite.position.copy(tempVecA);
        const tail = 1 - trailIndex / (TRAIL_POINTS - 1);
        const fade = Math.pow(tail, 1.6) * overall * smoothstep(0, 0.04, trailT);
        item.material.opacity = fade * 0.78;
        const size = 0.12 + tail * 0.22;
        item.sprite.scale.set(size, size, 1);
        item.sprite.visible = active && fade > 0.006;
      }
    }
  }

  function updateGifts(time, delta, elapsedSeconds) {
    qTree.setFromAxisAngle(yAxis, treeAngleAt(time));
    giftViews.forEach((view, index) => {
      if (view.state === "pile") return;
      if (view.state === "waiting" && time < view.hangAt) return;
      if (view.state === "waiting") view.state = "flying";
      const rawProgress = view.state === "hung" || reducedMotion ? 1 : clamp((time - view.hangAt) / GIFT_FLIGHT);
      if (rawProgress >= 1) view.state = "hung";
      const flight = view.state === "hung" ? 1 : smooth(rawProgress);

      const bob = view.state === "hung" ? Math.sin(elapsedSeconds * 1.15 + view.phase) * 0.012 : 0;
      tempTarget.copy(view.targetPosition);
      tempTarget.y += bob;
      tempTarget.applyQuaternion(qTree);

      tempEuler.set(view.targetRx, view.targetAngle, view.targetRz, "YXZ");
      qLocal.setFromEuler(tempEuler);
      tempQuat.copy(qTree).multiply(qLocal);

      let currentScale = view.targetScale;
      if (flight < 1) {
        const inv = 1 - flight;
        const p0 = view.pilePosition;
        tempVecC.set(tempTarget.x, 0, tempTarget.z).normalize();
        tempVecC.multiplyScalar(0.4);
        tempVecC.x += tempTarget.x; tempVecC.z += tempTarget.z; tempVecC.y = tempTarget.y + 0.38;
        tempVecD.copy(p0); tempVecD.y += 0.68; tempVecD.z += 0.28;
        const a = inv * inv * inv;
        const b = 3 * inv * inv * flight;
        const c = 3 * inv * flight * flight;
        const d = flight * flight * flight;
        view.group.position.set(
          p0.x * a + tempVecD.x * b + tempVecC.x * c + tempTarget.x * d,
          p0.y * a + tempVecD.y * b + tempVecC.y * c + tempTarget.y * d,
          p0.z * a + tempVecD.z * b + tempVecC.z * c + tempTarget.z * d
        );
        view.group.quaternion.slerpQuaternions(view.pileQuat, tempQuat, flight);
        qArc.setFromAxisAngle(yAxis, Math.sin(Math.PI * rawProgress) * 0.55 * (index % 2 ? 1 : -1));
        view.group.quaternion.premultiply(qArc);
        currentScale = lerp(view.pileScale, view.targetScale, flight) + Math.sin(Math.PI * rawProgress) * 0.045;
        view.cord.visible = rawProgress > 0.26;
      } else {
        view.group.position.copy(tempTarget);
        view.group.quaternion.copy(tempQuat);
        view.cord.visible = true;
      }

      const hovered = giftsReady && hoverIndex === index;
      const pulseAge = time - view.pulseStart;
      const pressed = pulseAge >= 0 && pulseAge < 420 ? Math.sin((pulseAge / 420) * Math.PI) * 0.16 : 0;
      const desiredScale = currentScale * (hovered ? 1.15 : 1) + pressed;
      const blend = 1 - Math.exp(-delta * 15);
      view.group.scale.setScalar(lerp(view.group.scale.x, desiredScale, blend));
    });
  }

  function updateTreeFormation(time, delta) {
    let targetReveal = 1;
    let targetGlow = 1.035;
    let targetEnergy = 0.45;
    const orbProgress = clamp((time - showState.orbStart) / ORB_DURATION);

    if (showState.mode === "orbs") {
      targetReveal = reducedMotion ? 1 : smoothstep(0.035, 0.89, orbProgress);
      targetGlow = 0.64 + smoothstep(0.2, 0.9, orbProgress) * 0.34;
      targetEnergy = 0.025 + smoothstep(0.48, 0.94, orbProgress) * 0.075;
    } else if (showState.mode === "star") {
      targetEnergy = 0.24;
    } else if (showState.mode === "hanging") {
      const burst = smoothstep(0, 0.72, clamp((time - showState.hangStart) / 1850));
      targetEnergy = 0.28 + burst * 0.72;
    }

    const blendTree = 1 - Math.exp(-delta * 6.5);
    const blendEnergy = 1 - Math.exp(-delta * 2.8);
    treeReveal = lerp(treeReveal, targetReveal, blendTree);
    treeGlow = lerp(treeGlow, targetGlow, 1 - Math.exp(-delta * 4.2));
    particleEnergy = lerp(particleEnergy, targetEnergy, blendEnergy);
    treeMaterial.uniforms.uReveal.value = treeReveal;
    treeMaterial.uniforms.uGlow.value = treeGlow;

    const visiblePearls = Math.max(0, Math.floor(260 * treeReveal));
    garlandPearls.forEach((pearls) => { pearls.count = visiblePearls; });
    garlandHalos.forEach((halos) => { halos.count = visiblePearls; });
  }

  function updateParticleField(time) {
    if (!particleField) return;
    const energy = particleEnergy;
    const galaxyMix = smoothstep(0.04, 0.82, energy);
    const seconds = time * 0.001;
    particleField.material.opacity = 0.58 + energy * 0.36;

    for (let index = 0; index < particleData.length; index += 1) {
      const data = particleData[index];
      const floorAngle = data.angle + seconds * data.speed * 0.11;
      const floorX = Math.cos(floorAngle) * data.floorRadius;
      const floorY = -2.43 - data.floorHeight + Math.sin(seconds * 1.5 + data.phase) * 0.035;
      const floorZ = 0.74 + Math.sin(floorAngle) * data.floorDepth * 0.6;

      const angle = data.angle + seconds * data.speed * (0.38 + energy * 1.42);
      const radius = data.radius * (0.38 + energy * 0.92) + Math.sin(seconds * 1.2 + data.phase) * 0.065;
      const galaxyX = Math.cos(angle) * radius * 1.02;
      const galaxyZ = Math.sin(angle) * radius * 0.72 + 0.08;
      const galaxyY = lerp(-1.72, 1.7, data.height) + Math.sin(angle * 2 + seconds * 0.8 + data.phase) * (0.07 + energy * 0.17);

      tempVecA.set(
        lerp(floorX, galaxyX, galaxyMix),
        lerp(floorY, galaxyY, galaxyMix),
        lerp(floorZ, galaxyZ, galaxyMix)
      );
      const twinkle = 0.74 + Math.sin(seconds * (2.5 + data.speed * 1.8) + data.phase) * 0.26;
      const size = data.size * (0.68 + energy * 0.64) * twinkle;
      tempScale.setScalar(size);
      tempMatrix.compose(tempVecA, identityQuat, tempScale);
      particleField.setMatrixAt(index, tempMatrix);
    }
    particleField.instanceMatrix.needsUpdate = true;
  }

  function animateShowcase(time) {
    if (!webglReady) return;
    const delta = Math.min(0.05, (time - lastFrame) / 1000);
    lastFrame = time;
    updateTreeFormation(time, delta);
    updateParticleField(time);
    updateOrbs(time);
    updateGifts(time, delta, time * 0.001);
    renderer.render(scene, camera);
    window.requestAnimationFrame(animateShowcase);
  }

  function pickGiftAt(event) {
    if (!webglReady || !giftsReady) return -1;
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const intersections = raycaster.intersectObjects(pickMeshes, false);
    for (const hit of intersections) {
      const index = hit.object.userData.giftIndex;
      const view = giftViews[index];
      if (!view || view.state !== "hung" || hit.point.z < 0.025) continue;
      return index;
    }
    return -1;
  }

  function bindCanvasEvents() {
    canvas.addEventListener("pointermove", (event) => {
      const next = pickGiftAt(event);
      hoverIndex = next;
      canvas.style.cursor = next >= 0 ? "pointer" : "default";
    });
    canvas.addEventListener("pointerleave", () => {
      hoverIndex = -1;
      canvas.style.cursor = "default";
    });
    canvas.addEventListener("pointerdown", (event) => { pointerDownIndex = pickGiftAt(event); });
    canvas.addEventListener("click", (event) => {
      const picked = pickGiftAt(event);
      if (picked < 0 || picked !== pointerDownIndex) return;
      const view = giftViews[picked];
      view.pulseStart = performance.now();
      lastTrigger = view.button || canvas;
      openViewer(picked);
    });
  }

  starButton.addEventListener("click", beginHanging);
  replayOrbs.addEventListener("click", () => {
    if (viewerOpen) closeViewer();
    window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" });
    window.setTimeout(restartOrbShow, reducedMotion ? 0 : 450);
  });
  backToTree.addEventListener("click", () => {
    document.getElementById("tree").scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
  });

  function updatePhotoMeta(index) {
    const memory = memories[index];
    currentIndex = index;
    photoTitle.textContent = memory.title;
    photoCaption.textContent = memory.caption;
    photoImage.alt = memory.alt || memory.title;
    photoIndex.textContent = "GIFT " + String(index + 1).padStart(2, "0");
    viewerCurrent.textContent = String(index + 1).padStart(2, "0");
    openedGift.className = "opened-gift theme-" + (index % 12);
  }

  function loadPhoto(index) {
    const memory = memories[index];
    const token = ++imageLoadToken;
    const thumb = "assets/thumbs/gift-" + String(index + 1).padStart(2, "0") + ".jpg";
    const photoWrap = photoFrame.querySelector(".photo-image-wrap");
    photoWrap.style.backgroundImage = "url(\"" + thumb + "\")";
    photoImage.classList.remove("is-loaded");
    photoFrame.classList.add("is-loading");
    const preview = new Image();
    preview.onload = () => {
      if (token !== imageLoadToken) return;
      const ratio = clamp(preview.naturalWidth / preview.naturalHeight, 0.45, 2.15);
      photoFrame.style.setProperty("--ratio", ratio.toFixed(4));
    };
    preview.src = thumb;
    const highResolution = new Image();
    highResolution.onload = () => {
      if (token !== imageLoadToken) return;
      const ratio = clamp(highResolution.naturalWidth / highResolution.naturalHeight, 0.45, 2.15);
      photoFrame.style.setProperty("--ratio", ratio.toFixed(4));
      photoImage.onload = () => {
        if (token !== imageLoadToken) return;
        photoImage.classList.add("is-loaded");
        photoFrame.classList.remove("is-loading");
      };
      photoImage.src = memory.file;
      if (photoImage.complete && photoImage.naturalWidth) {
        photoImage.classList.add("is-loaded");
        photoFrame.classList.remove("is-loading");
      }
    };
    highResolution.onerror = () => {
      if (token !== imageLoadToken) return;
      photoFrame.style.setProperty("--ratio", "1.5");
      photoFrame.classList.remove("is-loading");
    };
    highResolution.src = memory.file;
  }

  function openViewer(index) {
    if (!total || viewerOpen) return;
    viewerOpen = true;
    currentIndex = index;
    updatePhotoMeta(index);
    loadPhoto(index);
    viewer.setAttribute("aria-hidden", "false");
    viewer.classList.add("is-visible");
    document.body.classList.add("viewer-open");
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => viewer.classList.add("is-open")));
    later(() => viewerClose.focus({ preventScroll: true }), 520);
  }

  function closeViewer() {
    if (!viewerOpen) return;
    viewerOpen = false;
    viewer.classList.remove("is-open");
    later(() => {
      viewer.classList.remove("is-visible");
      viewer.setAttribute("aria-hidden", "true");
      document.body.classList.remove("viewer-open");
      photoImage.classList.remove("is-loaded");
      imageLoadToken += 1;
      if (lastTrigger && document.contains(lastTrigger)) lastTrigger.focus({ preventScroll: true });
    }, 380);
  }

  function movePhoto(direction) {
    if (!viewerOpen || total < 2) return;
    const next = (currentIndex + direction + total) % total;
    lastTrigger = giftViews[next]?.button || lastTrigger;
    currentIndex = next;
    photoFrame.classList.add("is-switching");
    const tokenAtStart = ++imageLoadToken;
    later(() => {
      if (!viewerOpen || tokenAtStart !== imageLoadToken) return;
      updatePhotoMeta(currentIndex);
      loadPhoto(currentIndex);
      photoFrame.classList.remove("is-switching");
    }, reducedMotion ? 0 : 170);
  }

  viewer.querySelectorAll("[data-close-viewer]").forEach((element) => element.addEventListener("click", closeViewer));
  viewerClose.addEventListener("click", closeViewer);
  prevButton.addEventListener("click", () => movePhoto(-1));
  nextButton.addEventListener("click", () => movePhoto(1));

  document.addEventListener("keydown", (event) => {
    if (!viewerOpen) return;
    if (event.key === "Escape") {
      event.preventDefault(); closeViewer();
    } else if (event.key === "ArrowLeft") {
      event.preventDefault(); movePhoto(-1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault(); movePhoto(1);
    } else if (event.key === "Tab") {
      const focusable = [viewerClose, prevButton, nextButton];
      const current = focusable.indexOf(document.activeElement);
      if (event.shiftKey && current <= 0) {
        event.preventDefault(); focusable[focusable.length - 1].focus();
      } else if (!event.shiftKey && current === focusable.length - 1) {
        event.preventDefault(); focusable[0].focus();
      }
    }
  });

  function startSnowfall() {
    if (reducedMotion) return;
    const snowCanvas = document.getElementById("snowfall");
    const context = snowCanvas.getContext("2d");
    const flakes = [];
    let width = 0, height = 0, pixelRatio = 1;
    const resetFlake = (flake, initial = false) => {
      flake.x = Math.random() * width;
      flake.y = initial ? Math.random() * height : -12;
      flake.radius = 0.8 + Math.random() * 2.1;
      flake.speed = 0.25 + Math.random() * 0.72;
      flake.drift = (Math.random() - 0.5) * 0.28;
      flake.phase = Math.random() * Math.PI * 2;
      flake.alpha = 0.25 + Math.random() * 0.5;
    };
    const resizeCanvas = () => {
      width = window.innerWidth; height = window.innerHeight;
      pixelRatio = Math.min(2, window.devicePixelRatio || 1);
      snowCanvas.width = Math.round(width * pixelRatio);
      snowCanvas.height = Math.round(height * pixelRatio);
      context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
      const desired = Math.max(24, Math.min(64, Math.round(width / 24)));
      while (flakes.length < desired) { const flake = {}; resetFlake(flake, true); flakes.push(flake); }
      if (flakes.length > desired) flakes.length = desired;
    };
    let lastTime = performance.now();
    const frame = (time) => {
      const delta = Math.min(2.2, (time - lastTime) / 16.67);
      lastTime = time;
      context.clearRect(0, 0, width, height);
      for (const flake of flakes) {
        flake.y += flake.speed * delta;
        flake.x += (flake.drift + Math.sin(time * 0.00045 + flake.phase) * 0.13) * delta;
        if (flake.y > height + 8) resetFlake(flake);
        if (flake.x < -10) flake.x = width + 10;
        if (flake.x > width + 10) flake.x = -10;
        context.beginPath();
        context.fillStyle = "rgba(255, 248, 228, " + flake.alpha + ")";
        context.arc(flake.x, flake.y, flake.radius, 0, Math.PI * 2);
        context.fill();
      }
      window.requestAnimationFrame(frame);
    };
    resizeCanvas();
    window.addEventListener("resize", resizeCanvas, { passive: true });
    window.requestAnimationFrame(frame);
  }

  initWebGL();
  startSnowfall();
  restartOrbShow();
})();
