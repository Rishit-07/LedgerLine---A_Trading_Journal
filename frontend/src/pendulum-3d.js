/* The glossy tile and cord, drawn with Three.js in stage pixels (orthographic camera). */
import { SphereGeometry, WebGLRenderer, Scene, OrthographicCamera, Mesh, MeshPhysicalMaterial, MeshBasicMaterial, PlaneGeometry, Group, CanvasTexture, PMREMGenerator, DirectionalLight, SRGBColorSpace, Color } from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

function logoTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const x = c.getContext('2d');
  x.scale(2.56, 2.56);
  x.strokeStyle = x.fillStyle = '#ffffff';
  x.lineCap = 'round';
  const line = (x1, y1, x2, y2, wd) => { x.lineWidth = wd; x.beginPath(); x.moveTo(x1, y1); x.lineTo(x2, y2); x.stroke(); };
  line(12, 62, 33, 62, 7); line(67, 62, 88, 62, 7); line(50, 11, 50, 23, 5); line(50, 75, 50, 87, 5);
  x.beginPath(); x.roundRect(39, 23, 22, 52, 9); x.fill();
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  return t;
}

export function createTile({ canvas, stage, upright = false, getGeometry }) {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const camera = new OrthographicCamera(-1, 1, 1, -1, -2000, 2000);
  camera.position.z = 600;
  const key = new DirectionalLight(0xffffff, 1.4);
  key.position.set(-200, 300, 500);
  scene.add(key);

  const css = getComputedStyle(document.documentElement);
  const accent = new Color(css.getPropertyValue('--acc').trim() || '#4f5bd5');
  const body = new Mesh(new RoundedBoxGeometry(1, 1, 0.3, 6, 0.2), new MeshPhysicalMaterial({ color: accent, roughness: 0.28, metalness: 0.05, clearcoat: 1, clearcoatRoughness: 0.08 }));
  const face = new Mesh(new PlaneGeometry(0.62, 0.62), new MeshBasicMaterial({ map: logoTexture(), transparent: true }));
  face.position.z = 0.152;
  const tile = new Group();
  tile.add(body, face);
  if (!upright) {
    const eyelet = new Mesh(new SphereGeometry(0.05, 20, 14), new MeshPhysicalMaterial({ color: 0x23252b, roughness: 0.3, metalness: 0.8 }));
    eyelet.position.set(0, 0.5, 0.02);
    tile.add(eyelet);
  }
  const cord = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ color: new Color(css.getPropertyValue('--ink').trim() || '#23252b') }));
  scene.add(cord, tile);

  function paintCord() {
    const ink = getComputedStyle(document.documentElement).getPropertyValue('--ink').trim();
    if (ink) cord.material.color.set(ink);
  }
  new MutationObserver(paintCord).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

  let sized = '';
  function resize() {
    const { w, h } = getGeometry();
    const dpr = Math.min(devicePixelRatio || 1, 2) * (stage.getBoundingClientRect().width / w || 1);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    camera.left = -w / 2; camera.right = w / 2; camera.top = h / 2; camera.bottom = -h / 2;
    camera.updateProjectionMatrix();
    sized = w + 'x' + h;
  }
  function draw(theta, omega) {
    const g = getGeometry();
    if (sized !== g.w + 'x' + g.h) resize();
    const reach = g.rope + g.S / 2;
    const sin = Math.sin(theta), cos = Math.cos(theta);
    const tx = g.pivotX + reach * sin, ty = g.pivotY + reach * cos;
    tile.scale.set(g.S, g.S, g.S);
    tile.position.set(tx - g.w / 2, g.h / 2 - ty, 0);
    if (!upright) {
      tile.rotation.z = theta;
      tile.rotation.y = Math.max(-0.5, Math.min(0.5, omega * 0.12));
      tile.rotation.x = -0.06;
    }
    // Join the upright tile from behind its face at every angle.
    const len = upright ? reach : g.rope;
    const mx = g.pivotX + (len / 2) * sin, my = g.pivotY + (len / 2) * cos;
    cord.scale.set(2.5, len, 1);
    cord.position.set(mx - g.w / 2, g.h / 2 - my, -1);
    cord.rotation.z = theta;
    renderer.render(scene, camera);
  }
  resize();
  draw.resize = resize;
  return draw;
}
