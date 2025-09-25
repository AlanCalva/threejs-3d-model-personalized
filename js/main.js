import * as THREE from 'three';
import Stats from 'three/addons/libs/stats.module.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { GUI } from 'three/addons/libs/lil-gui.module.min.js';

const manager = new THREE.LoadingManager();

let camera, scene, renderer, stats, object, loader, guiMorphsFolder;
let mixer, currentAction = null;

const clock = new THREE.Clock();

// === Animaciones (1–7). La 1 es la base ===
const assets = [
  'Kneeling Pointing', // 1 (BASE con skin)
  'Floating',          // 2
  'Boxing',            // 3
  'Flair',             // 4
  'Change Direction',  // 5
  'Run To Stop',       // 6
  'Running'            // 7
];

const BASE_NAME = assets[0];
const params = { asset: BASE_NAME };

// Cache de clips para evitar cargas repetidas y hitches
const clipCache = new Map();  // name -> AnimationClip

init();

function init() {
  const container = document.createElement('div');
  document.body.appendChild(container);

  camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 1, 2000);
  camera.position.set(100, 200, 300);

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa0a0a0);
  scene.fog = new THREE.Fog(0xa0a0a0, 200, 1000);

  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x444444, 5);
  hemiLight.position.set(0, 200, 0);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xffffff, 5);
  dirLight.position.set(0, 200, 100);
  dirLight.castShadow = true;
  dirLight.shadow.camera.top = 180;
  dirLight.shadow.camera.bottom = -100;
  dirLight.shadow.camera.left = -120;
  dirLight.shadow.camera.right = 120;
  scene.add(dirLight);

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(2000, 2000),
    new THREE.MeshPhongMaterial({ color: 0x999999, depthWrite: false })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);

  const grid = new THREE.GridHelper(2000, 20, 0x000000, 0x000000);
  grid.material.opacity = 0.2;
  grid.material.transparent = true;
  scene.add(grid);

  loader = new FBXLoader(manager);
  manager.onError = (url) => console.error('Error cargando:', url);

  // 1) Cargar SOLO una vez la malla base
  loadBaseModel(BASE_NAME);

  renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setAnimationLoop(animate);
  renderer.shadowMap.enabled = true;
  container.appendChild(renderer.domElement);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(0, 100, 0);
  controls.update();

  window.addEventListener('resize', onWindowResize);

  stats = new Stats();
  container.appendChild(stats.dom);

  const gui = new GUI();
  guiMorphsFolder = gui.addFolder('Morphs').hide();

  createKeyHelpOverlay();
  window.addEventListener('keydown', onKeyDown);
}

// Carga la malla base (con skin) una sola vez y guarda su clip
function loadBaseModel(name) {
  const url = `models/fbx/${name}.fbx`;
  loader.load(
    url,
    (group) => {
      // Malla base
      object = group;
      scene.add(object);

      mixer = new THREE.AnimationMixer(object);
      const baseClip = (group.animations && group.animations[0]) ? group.animations[0] : null;
      if (baseClip) {
        clipCache.set(name, baseClip);
        playClip(baseClip, 0.0); // arranque sin crossfade
      } else {
        console.warn(`La base "${name}" no trae animations.`);
      }

      setupMorphsGUI(object);
    },
    undefined,
    (err) => console.error(`No se pudo cargar base "${url}"`, err)
  );
}

// Teclas 1–7: nunca reemplazamos la malla, SOLO cambiamos clips
function onKeyDown(e) {
  const mapDigit = {
    'Digit1': 0, 'Digit2': 1, 'Digit3': 2, 'Digit4': 3, 'Digit5': 4, 'Digit6': 5, 'Digit7': 6,
    'Numpad1': 0, 'Numpad2': 1, 'Numpad3': 2, 'Numpad4': 3, 'Numpad5': 4, 'Numpad6': 5, 'Numpad7': 6
  };
  if (!(e.code in mapDigit)) return;

  const idx = mapDigit[e.code];
  const name = assets[idx];
  if (!name) return;

  switchToClip(name);
  updateOverlayActive(idx);
}

// Obtiene (o carga) el clip y hace crossfade
function switchToClip(name) {
  if (clipCache.has(name)) {
    playClip(clipCache.get(name), 0.25);
    return;
  }

  const url = `models/fbx/${name}.fbx`;
  loader.load(
    url,
    (group) => {
      // NO reemplazamos la malla aunque el archivo la traiga.
      if (group.animations && group.animations.length) {
        const clip = group.animations[0];
        clipCache.set(name, clip);
        playClip(clip, 0.25);
      } else {
        console.warn(`"${name}" cargó pero no trae animations.`);
      }
      // liberar memoria de lo cargado (si trajo malla la descartamos)
      disposeObject(group);
    },
    undefined,
    (err) => console.error(`No se pudo cargar "${url}"`, err)
  );
}

function playClip(clip, fadeSeconds = 0.25) {
  if (!mixer) mixer = new THREE.AnimationMixer(object);
  const next = mixer.clipAction(clip);
  next.reset().setLoop(THREE.LoopRepeat, Infinity);

  if (currentAction && currentAction !== next) {
    currentAction.crossFadeTo(next, fadeSeconds, false);
  } else {
    next.fadeIn(fadeSeconds);
  }
  next.play();
  currentAction = next;
}

function setupMorphsGUI(root) {
  guiMorphsFolder.children.forEach((child) => child.destroy());
  guiMorphsFolder.hide();

  root.traverse((child) => {
    if (child.isMesh) {
      child.castShadow = true;
      child.receiveShadow = true;

      if (child.morphTargetDictionary) {
        guiMorphsFolder.show();
        const meshFolder = guiMorphsFolder.addFolder(child.name || child.uuid);
        Object.keys(child.morphTargetDictionary).forEach((key) => {
          meshFolder
            .add(child.morphTargetInfluences, child.morphTargetDictionary[key], 0, 1, 0.01)
            .name(key);
        });
      }
    }
  });
}

function disposeObject(obj) {
  if (!obj) return;
  obj.traverse((child) => {
    if (child.isSkinnedMesh) child.skeleton?.dispose?.();
    if (child.material) {
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      mats.forEach((m) => {
        if (m.map) m.map.dispose();
        m.dispose();
      });
    }
    if (child.geometry) child.geometry.dispose();
  });
}

function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate() {
  const delta = clock.getDelta();
  if (mixer) mixer.update(delta);
  renderer.render(scene, camera);
  stats.update();
}

/* ===================== Overlay de ayuda ===================== */
function createKeyHelpOverlay() {
  const overlay = document.createElement('div');
  overlay.id = 'key-help';
  overlay.style.position = 'fixed';
  overlay.style.top = '12px';
  overlay.style.right = '12px';
  overlay.style.padding = '10px 12px';
  overlay.style.background = 'rgba(0,0,0,0.55)';
  overlay.style.color = '#fff';
  overlay.style.fontFamily = 'system-ui,-apple-system,Segoe UI,Roboto,sans-serif';
  overlay.style.fontSize = '12px';
  overlay.style.lineHeight = '1.4';
  overlay.style.borderRadius = '10px';
  overlay.style.backdropFilter = 'blur(6px)';
  overlay.style.zIndex = '9999';
  overlay.style.userSelect = 'none';
  overlay.style.pointerEvents = 'none';

  const title = document.createElement('div');
  title.textContent = 'Animaciones (teclas 1–7)';
  title.style.fontWeight = '700';
  title.style.marginBottom = '6px';
  overlay.appendChild(title);

  const list = document.createElement('ol');
  list.id = 'key-help-list';
  list.style.margin = '0';
  list.style.paddingLeft = '18px';

  assets.forEach((name, i) => {
    const li = document.createElement('li');
    li.textContent = `${i + 1}: ${name}`;
    li.dataset.index = String(i);
    if (i === 0) li.style.textDecoration = 'underline';
    list.appendChild(li);
  });

  overlay.appendChild(list);
  document.body.appendChild(overlay);
}

function updateOverlayActive(activeIndex) {
  const list = document.getElementById('key-help-list');
  if (!list) return;
  [...list.children].forEach((li, i) => {
    li.style.textDecoration = (i === activeIndex) ? 'underline' : 'none';
  });
}
