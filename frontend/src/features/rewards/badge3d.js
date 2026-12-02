/* The premium badge: a metal medallion with a raised icon, lit like a coin. three.js draws it, gsap performs the reveal.
   Loaded only when someone opens a share sheet, so the 3D code never weighs on the rest of the app. */
import { gsap } from 'gsap';
import * as THREE from 'three';
import { SVGLoader } from 'three/examples/jsm/loaders/SVGLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { glyphFor, themeFor } from './badge-icons.js';

export const webglAvailable = () => { try { return Boolean(document.createElement('canvas').getContext('webgl2')); } catch { return false; } };

function iconMesh(path, material, depth, bevel) {
  const data = new SVGLoader().parse(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${path}"/></svg>`);
  const shapes = data.paths.flatMap((p) => SVGLoader.createShapes(p));
  const geometry = new THREE.ExtrudeGeometry(shapes, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3, curveSegments: 18 });
  geometry.translate(-12, -12, 0);
  geometry.scale(1, -1, 1); // the SVG grid points down, the scene points up
  geometry.computeVertexNormals();
  material.side = THREE.DoubleSide; // flipping the grid reverses the faces
  const mesh = new THREE.Mesh(geometry, material);
  mesh.scale.setScalar(0.068);
  return mesh;
}

function build(category) {
  const theme = themeFor(category), glyph = glyphFor(category);
  const group = new THREE.Group();
  const rimMaterial = new THREE.MeshPhysicalMaterial({ color: theme.rim, metalness: 1, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.2 });
  const faceMaterial = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(theme.bottom).multiplyScalar(0.78), metalness: 0.1, roughness: 0.42, clearcoat: 1, clearcoatRoughness: 0.15 });
  const glyphMaterial = new THREE.MeshPhysicalMaterial({ color: '#ffffff', metalness: 0.15, roughness: 0.28, clearcoat: 1, emissive: theme.glow, emissiveIntensity: 0.16 });
  const inlayMaterial = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(theme.bottom).multiplyScalar(0.78), metalness: 0.3, roughness: 0.35, clearcoat: 1 });
  const disc = (radius, height, material) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, height, 96), material); m.rotation.x = Math.PI / 2; return m; };
  const body = disc(1, 0.26, rimMaterial);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.97, 0.07, 28, 120), rimMaterial); ring.position.z = 0.13;
  const face = disc(0.86, 0.3, faceMaterial); face.position.z = 0.02;
  const icon = iconMesh(glyph.path, glyphMaterial, 0.14, 0.035); icon.position.z = 0.17;
  group.add(body, ring, face, icon);
  if (glyph.inlay) { const inlay = iconMesh(glyph.inlay, inlayMaterial, 0.05, 0.01); inlay.position.z = 0.33; group.add(inlay); }
  return group;
}

function scene(canvas, category, { alpha = true } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const stage = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  stage.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; stage.environmentIntensity = 0.75;
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50); camera.position.set(0, 0, 6.2);
  const sweep = new THREE.PointLight('#ffffff', 0, 12); sweep.position.set(-3, 2, 3);
  const key = new THREE.DirectionalLight('#ffffff', 1.1); key.position.set(2, 3, 5);
  const medal = build(category); stage.add(medal, sweep, key);
  const resize = (px) => { renderer.setSize(px, px, false); };
  const dispose = () => { renderer.dispose(); pmrem.dispose(); stage.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); }); };
  return { renderer, stage, camera, medal, sweep, resize, dispose, render: () => renderer.render(stage, camera) };
}

/** The medallion, face on, as a flat canvas for the saved picture. Resolves to null if the device has no WebGL. */
export function medalImage(category, px = 800) {
  if (!webglAvailable()) return null;
  const canvas = document.createElement('canvas');
  const s = scene(canvas, category);
  s.resize(px); s.medal.rotation.set(-0.08, 0.16, 0); s.render();
  const out = document.createElement('canvas'); out.width = canvas.width; out.height = canvas.height;
  out.getContext('2d').drawImage(canvas, 0, 0);
  s.dispose();
  return out;
}

/** Put a live medallion in `host` and play the reveal: it spins in, a light sweeps across it and a ring of sparks leaves it.
    Returns { done, stop }. With reduced motion it simply appears. */
export function revealMedal(host, category, { size = 300 } = {}) {
  if (!webglAvailable()) return null;
  const canvas = document.createElement('canvas'); canvas.className = 'badge3d'; canvas.style.width = size + 'px'; canvas.style.height = size + 'px';
  host.append(canvas);
  const s = scene(canvas, category); s.resize(size);
  // sparks
  const count = 70, positions = new Float32Array(count * 3), speeds = Array.from({ length: count }, (_, i) => ({ a: i * 2.39996, v: 0.6 + (i % 7) * 0.18 }));
  const sparks = new THREE.Points(new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(positions, 3)),
    new THREE.PointsMaterial({ color: themeFor(category).glow, size: 0.07, transparent: true, opacity: 0, depthWrite: false }));
  s.stage.add(sparks);
  const state = { burst: 0, tilt: 0 };
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const paint = () => {
    for (let i = 0; i < count; i++) { const { a, v } = speeds[i], r = 1 + state.burst * 1.6 * v; positions[i * 3] = Math.cos(a) * r; positions[i * 3 + 1] = Math.sin(a) * r; positions[i * 3 + 2] = 0.3; }
    sparks.geometry.attributes.position.needsUpdate = true;
    sparks.material.opacity = Math.max(0, 1 - state.burst) * (state.burst > 0 ? 1 : 0);
    s.medal.position.y = Math.sin(performance.now() / 900) * 0.04 * state.tilt;
    s.render();
  };
  gsap.ticker.add(paint);
  const medal = s.medal;
  medal.scale.setScalar(reduce ? 1 : 0.05); medal.rotation.set(-0.08, reduce ? 0.16 : -Math.PI * 4, 0);
  const line = gsap.timeline();
  if (reduce) state.tilt = 1;
  else line
    .to(medal.scale, { x: 1, y: 1, z: 1, duration: 1.1, ease: 'back.out(1.5)' }, 0)
    .to(medal.rotation, { y: 0.16, duration: 1.7, ease: 'power3.out' }, 0)
    .to(s.sweep, { intensity: 40, duration: 0.5, ease: 'power1.in' }, 0.9)
    .to(s.sweep.position, { x: 3, duration: 1, ease: 'power2.inOut' }, 0.9)
    .to(s.sweep, { intensity: 0, duration: 0.5 }, 1.5)
    .to(state, { burst: 1, duration: 1.2, ease: 'power2.out' }, 1)
    .to(state, { tilt: 1, duration: 0.6 }, 1.6);
  const done = new Promise((resolve) => line.eventCallback('onComplete', resolve));
  if (reduce) Promise.resolve().then(() => {});
  return {
    done: reduce ? Promise.resolve() : done,
    stop() { line.kill(); gsap.ticker.remove(paint); s.dispose(); canvas.remove(); },
  };
}
