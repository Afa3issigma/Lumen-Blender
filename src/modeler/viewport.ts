import {environment as loadStudioSky} from "./environment";
import { defaults as studioDefaults } from "./studioCore";
import {setGroups,slotIds} from "./finishes";
import { initialBevel, previewBevel } from "./edgeBevel";
import { createInfiniteGrid } from "./infiniteGrid";
import {dimensionOverlay} from "./guides";
import {motionView} from "./motionView";
import {assignWeight} from "./skin";
import {refine} from "./detail";
import {laplacianSmooth} from "./mesh";
import {ancestors} from "./hierarchy";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { TransformControls } from "three/examples/jsm/controls/TransformControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { BokehPass } from "three/examples/jsm/postprocessing/BokehPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { sampleObject } from "./anim";
import { evaluateMesh, posedBones } from "./evaluate";
import { bakeMaterial } from "./materials";
import {
  edgeKey,
  buildRenderArrays,
  cloneMesh,
  extrudeFaces,
  faceCentroid,
  insetFaces,
  proportionalWeights,
  symmetryPartners,
  topologyInfo,
  type PolyMesh,
  type Vec3,
} from "./mesh";
import { useLumen, type LumenState } from "./store";
import type { MaterialAsset, SceneObject } from "./types";

export type Stats = { ms:string; mb:string;fps: number; triangles: number; calls: number };

type Entry = {
  group: THREE.Group;
  mesh: THREE.Mesh;
  edges: THREE.LineSegments;
  pickRev: string;
  bevel?: PolyMesh;
  evalKey?: string;
  evalPoly?: PolyMesh;
  helper?: THREE.Object3D;
};

const clay = new THREE.MeshStandardMaterial({ color: "#c9bfb4", roughness: 0.82, metalness: 0.02 });
const ghostMat = new THREE.MeshBasicMaterial({ color: "#d7d2c8", transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
const selMat = new THREE.MeshBasicMaterial({
  color: "#e87d0d",
  transparent: true,
  opacity: 0.48,
  depthWrite: false,
  side: THREE.DoubleSide,
  polygonOffset: true,
  polygonOffsetFactor: -1,
});
const wireInvisible = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });

export function createViewport(canvas: HTMLCanvasElement, onStats: (s: Stats) => void) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, preserveDrawingBuffer: false, powerPreference: "high-performance" });
  RectAreaLightUniformsLib.init();
  renderer.info.autoReset=false;
  renderer.setClearColor(0x2b2b2b, 1);
  renderer.shadowMap.enabled = false;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  const persp = new THREE.PerspectiveCamera(42, 1, 0.05, 400);
  persp.position.set(5.6, 3.8, 6.8);
  const ortho = new THREE.OrthographicCamera(-6, 6, 4, -4, 0.05, 400);
  ortho.position.copy(persp.position);
  let camera: THREE.PerspectiveCamera | THREE.OrthographicCamera = persp;

  const orbit = new OrbitControls(camera, canvas);
  orbit.target.set(0, 0.4, 0);
  orbit.zoomSpeed = 1.35;
  orbit.rotateSpeed = 1;
  orbit.panSpeed = 1;
  orbit.enableDamping = true;
  orbit.dampingFactor = 0.08;
  orbit.mouseButtons.LEFT = -1 as unknown as THREE.MOUSE;
  orbit.mouseButtons.MIDDLE = THREE.MOUSE.ROTATE;
  orbit.mouseButtons.RIGHT = THREE.MOUSE.PAN;
  orbit.touches.ONE = -1 as unknown as THREE.TOUCH;
  orbit.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;

  const pmrem = new THREE.PMREMGenerator(renderer);
  const environments = new Map<string, THREE.WebGLRenderTarget>();
  function previewEnvironment(preset: LumenState["previewLight"]) {
    const cached = environments.get(preset);
    if (cached) return cached.texture;
    const room = new RoomEnvironment();
    if (preset !== "studio") {
      const warm = preset === "warm";
      room.traverse(light => {
        const tint = warm ? 0xffca91 : 0xb9dcff;
        if (light instanceof THREE.PointLight) light.color.setHex(tint);
        if (light instanceof THREE.Mesh && light.material instanceof THREE.MeshLambertMaterial) {
          light.material.emissive.setHex(tint);
          if (warm && light.position.x < 0) light.material.emissiveIntensity *= 0.12;
        }
      });
    }
    const target = pmrem.fromScene(room, preset === "cool" ? 0.16 : 0.04);
    room.dispose();
    environments.set(preset, target);
    return target.texture;
  }
  let skyMap:THREE.DataTexture|undefined;
  let skyKey="";
  const env = previewEnvironment("studio");
  scene.environment = env;

  const hemi = new THREE.HemisphereLight(0xe7e2d6, 0x2c2a26, 0.85);
  scene.add(hemi);
  const workKey = new THREE.DirectionalLight(0xfff6ea, 1.05);
  workKey.position.set(4, 8, 5);
  scene.add(workKey);

  const grid = createInfiniteGrid();
  scene.add(grid);
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(80, 80),
    new THREE.ShadowMaterial({ opacity: 0.28 }),
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.y = -0.001;
  ground.receiveShadow = true;
  scene.add(ground);

  const content = new THREE.Group();
  scene.add(content);
  const guides=motionView(scene);
  const dimensions=dimensionOverlay(canvas,scene);
  const overlay = new THREE.Group();
  scene.add(overlay);

  const cursor = new THREE.AxesHelper(0.45);
  scene.add(cursor);

  const gizmoProxy = new THREE.Object3D();
  scene.add(gizmoProxy);
  const transform = new TransformControls(camera, canvas);
  transform.setMode("translate");
  scene.add(transform.getHelper());

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.28, 0.45, 0.86);
  const bokeh = new BokehPass(scene, camera, { focus: 8, aperture: 0.00015, maxblur: 0.008 });
  const output = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloom);
  composer.addPass(bokeh);
  composer.addPass(output);
  bokeh.enabled = false;

  const entries = new Map<string, Entry>();
  const materials = new Map<string, THREE.MeshPhysicalMaterial>();
  const maskedClay=new THREE.MeshStandardMaterial({color:"#c9bfb4",vertexColors:true});
  const textures = new Map<string, THREE.Texture>();
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let dirty = true;
  let frames = 0;
  let activeMs = 0;
  let fps = 60, frameMs=1000/60;
  let gizmoDrag = false;
  let stroke: null | {
    kind: "extrude" | "inset" | "sculpt" | "grab";
    base: PolyMesh;
    startY: number;
    faces: number[];
    hitLocal?: THREE.Vector3;
    normal?: THREE.Vector3;
    last?: THREE.Vector3;
  } = null;
  let knifePoint: Vec3 | null = null;
  let viewObjectId: string | null = null;
  let disposed = false;
  let liveRatio = Math.min(window.devicePixelRatio || 1, 1.25);
  renderer.setPixelRatio(liveRatio);
  let orthoOn = false;

  function fitOrtho() {
    const aspect = persp.aspect || 1;
    const dist = Math.max(0.8, ortho.position.distanceTo(orbit.target));
    const hh = dist * Math.tan(THREE.MathUtils.degToRad(persp.fov) / 2);
    const hw = hh * aspect;
    ortho.left = -hw;
    ortho.right = hw;
    ortho.top = hh;
    ortho.bottom = -hh;
    ortho.updateProjectionMatrix();
  }

  function bindCamera(next: THREE.PerspectiveCamera | THREE.OrthographicCamera) {
    camera = next;
    (orbit as unknown as { object: THREE.Camera }).object = next;
    renderPass.camera = next;
    (bokeh as unknown as { camera: THREE.Camera }).camera = next;
    (transform as unknown as { camera: THREE.Camera }).camera = next;
  }

  function applyCameraMode(want: boolean) {
    if (want === orthoOn) return;
    const prev = camera;
    const next = want ? ortho : persp;
    next.position.copy(prev.position);
    next.quaternion.copy(prev.quaternion);
    next.up.copy(prev.up);
    if (want) ortho.zoom = 1;
    bindCamera(next);
    orthoOn = want;
    if (want) fitOrtho();
    else persp.updateProjectionMatrix();
    dirty = true;
  }

  const resize = () => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(1, rect.width);
    const h = Math.max(1, rect.height);
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloom.setSize(w, h);
    persp.aspect = w / h;
    persp.updateProjectionMatrix();
    fitOrtho();
    dirty = true;
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  function ndc(ev: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
  }

  function pick(ev: PointerEvent): THREE.Intersection | null {
    ndc(ev);
    const meshes = [...entries.values()].map((e) => e.mesh).filter(m => m.visible && m.parent?.visible);
    const hits = raycaster.intersectObjects(meshes, false);
    return hits[0] ?? null;
  }

  function faceOf(hit: THREE.Intersection): number {
    const map = hit.object.userData.triFace as Uint32Array | undefined;
    if (!map || hit.faceIndex == null) return -1;
    return map[hit.faceIndex] ?? -1;
  }

  function releaseHelper(helper?:THREE.Object3D) {
    helper?.traverse(child=>{
      if(child instanceof THREE.Mesh||child instanceof THREE.Line){
        child.geometry.dispose();
        for(const mat of Array.isArray(child.material)?child.material:[child.material])mat.dispose();
      }
      if(child instanceof THREE.PointLight||child instanceof THREE.SpotLight||child instanceof THREE.DirectionalLight)child.shadow.dispose();
    });
    helper?.removeFromParent();
  }
  function disposeEntry(entry: Entry) {
    entry.mesh.geometry.dispose();
    entry.edges.geometry.dispose();
    (entry.edges.material as THREE.Material).dispose();
    releaseHelper(entry.helper);
    entry.group.userData.lightTarget?.removeFromParent();
    entry.group.removeFromParent();
  }
  function estimatedMemory(){
    let bytes=0;
    for(const {mesh,edges} of entries.values())for(const g of [mesh.geometry,edges.geometry]){
      for(const attr of Object.values(g.attributes))bytes+=attr.array.byteLength;
      bytes+=g.index?.array.byteLength??0;
    }
    for(const tex of new Set([...textures.values(),...Array.from(materials.values(),m=>m.map)])){
      const img=tex?.image as {width:number;height:number}|undefined;
      if(img?.width&&img?.height)bytes+=img.width*img.height*4*(tex?.generateMipmaps?4/3:1);
    }
    return (bytes/1048576).toFixed(1);
  }

  function textureFrom(url: string, color = false): THREE.Texture {
    const key = `${color ? "c" : "d"}:${url}`;
    const found = textures.get(key);
    if (found) return found;
    const tex = new THREE.TextureLoader().load(url, () => {
      dirty = true;
    });
    tex.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    textures.set(key, tex);
    return tex;
  }

  const sigs=new Map<string,unknown[]>();
  function surface(asset: MaterialAsset | undefined, state: LumenState) {
    // Compare image URLs directly to avoid serializing large data URLs on every interaction.
    const sig = [state.shading, asset?.id, asset?.color, asset?.roughness, asset?.metalness,
      asset?.opacity, asset?.transmission, asset?.emission, asset?.emissionIntensity, asset?.ior,
      asset?.clearcoatRoughness, asset?.thickness, asset?.clearcoat, asset?.iridescence, asset?.mapUrl, asset?.normalUrl, asset?.roughnessUrl,
      asset?.metalnessUrl, asset?.emissionUrl, asset?.useNodes && JSON.stringify([asset.nodes, asset.links])];

    if (state.shading === "wire") {
      return wireInvisible;
    }
    if (state.shading === "solid") {
      return clay;
    }
    if (!asset) {
      return clay;
    }
    const previous=sigs.get(asset.id)
    let mat = materials.get(asset.id);
    if(mat && previous && sig.every((v,i)=>v===previous[i]))return mat
    sigs.set(asset.id,sig)
    if (!mat) {
      mat = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide });
      materials.set(asset.id, mat);
    }
    const baked = bakeMaterial(asset);
    mat.color.set(baked.color);
    mat.roughness = THREE.MathUtils.clamp(baked.roughness, 0, 1);
    mat.metalness = THREE.MathUtils.clamp(baked.metalness, 0, 1);
    mat.opacity = THREE.MathUtils.clamp(baked.opacity, 0.02, 1);
    mat.transmission = THREE.MathUtils.clamp(baked.transmission, 0, 1);
    mat.emissive.set(baked.emission || "#000000");
    mat.emissiveIntensity = baked.emissionIntensity;
    mat.transparent = mat.opacity < 0.999 || mat.transmission > 0.01;
    mat.thickness = mat.transmission > 0 ? asset.thickness??0.5 : 0;
    mat.ior=asset.ior??1.45;
    mat.clearcoat=asset.clearcoat??0;
    mat.clearcoatRoughness=asset.clearcoatRoughness??0;
    mat.iridescence=asset.iridescence??0;
    mat.roughnessMap=asset.roughnessUrl?textureFrom(asset.roughnessUrl):null;
    mat.metalnessMap=asset.metalnessUrl?textureFrom(asset.metalnessUrl):null;
    mat.emissiveMap=asset.emissionUrl?textureFrom(asset.emissionUrl,true):null;
    if(mat.map instanceof THREE.CanvasTexture)mat.map.dispose();
    if (baked.mapCanvas) {
      const tex = new THREE.CanvasTexture(baked.mapCanvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      mat.map = tex;
    } else if (asset.mapUrl) {
      mat.map = textureFrom(asset.mapUrl, true);
    } else mat.map = null;
    mat.normalMap = asset.normalUrl ? textureFrom(asset.normalUrl, false) : null;
    mat.needsUpdate = true;
    return mat;
  }

  function fillGeometry(geometry: THREE.BufferGeometry, poly: PolyMesh, smooth: boolean, ao: boolean) {
    const arrays = buildRenderArrays(poly, smooth, ao);
    geometry.setAttribute("position", new THREE.BufferAttribute(arrays.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(arrays.normals, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(arrays.uvs, 2));
    if (ao||poly.mask) geometry.setAttribute("color", new THREE.BufferAttribute(arrays.colors, 3));
    geometry.userData.triFace = arrays.triFace;
    geometry.computeBoundingSphere();
  }

  function edgeGeometry(poly: PolyMesh, colorFaces?: Set<number>): THREE.BufferGeometry {
    const positions: number[] = [];
    const seen = new Set<string>();
    poly.faces.forEach((f, fi) => {
      if (colorFaces && !colorFaces.has(fi)) return;
      for (let i = 0; i < f.length; i++) {
        const a = f[i];
        const b = f[(i + 1) % f.length];
        const key = a < b ? `${a}:${b}` : `${b}:${a}`;
        if (seen.has(key)) continue;
        seen.add(key);
        positions.push(poly.pos[a * 3], poly.pos[a * 3 + 1], poly.pos[a * 3 + 2], poly.pos[b * 3], poly.pos[b * 3 + 1], poly.pos[b * 3 + 2]);
      }
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    return geo;
  }

  function sync() {
    if (disposed) return;
    const state = useLumen.getState();
    applyCameraMode(state.ortho);
    cursor.position.set(...state.doc.cursor);
    grid.material.uniforms.spacing.value = state.gridSize;
    grid.visible = state.showGrid;
    renderer.toneMappingExposure = state.exposure;
    cursor.visible = true;
    hemi.visible = state.shading === "solid" || state.shading === "wire";
    workKey.visible = hemi.visible;
    scene.environment = state.shading === "material" ? previewEnvironment(state.previewLight)
      : state.shading === "rendered" ? skyMap??env : null;
    const rendered=state.shading==="rendered";
    const studio={...studioDefaults,...state.doc.settings.studio};
    const skyId=studio.quality+"/"+studio.preset+"/"+studio.environment;
    if(rendered && skyId!==skyKey){
      skyKey=skyId;
      loadStudioSky(studio).then(tex=>{
        if(disposed||skyKey!==skyId){tex.dispose();return;}
        skyMap?.dispose();skyMap=tex;sync();dirty=true;
      }).catch(err=>{
        if(!disposed && skyKey===skyId){skyMap?.dispose();skyMap=undefined;dirty=true;useLumen.getState().setError(String(err));}
      });
    }
    scene.environmentIntensity=rendered?studio.power:1;
    scene.environmentRotation.y=scene.backgroundRotation.y=rendered?studio.angle*Math.PI/180:0;
    scene.backgroundIntensity=studio.power;
    scene.background=rendered&&studio.sky&&!studio.transparent?skyMap??null:null;
    renderer.shadowMap.enabled = state.shading === "rendered";
    bloom.enabled = state.shading === "rendered";
    const camObj = state.doc.objects.find((o) => o.kind === "camera");
    bokeh.enabled = state.shading === "rendered" && !!camObj && (camObj.aperture ?? 0) > 0.001;
    if (camObj && bokeh.enabled) {
      const uniforms = (bokeh as unknown as { materialBokeh?: { uniforms: Record<string, { value: number }> } }).materialBokeh?.uniforms
        ?? (bokeh as unknown as { uniforms?: Record<string, { value: number }> }).uniforms;
      if (uniforms?.focus) uniforms.focus.value = camObj.focus ?? 8;
      if (uniforms?.aperture) uniforms.aperture.value = (camObj.aperture ?? 0.02) * 0.01;
    }

    if(materials.size){
      const live=new Set(state.doc.materials.map(m=>m.id));
      for(const [id,m] of materials)if(!live.has(id)){
        if(m.map instanceof THREE.CanvasTexture)m.map.dispose();
        m.dispose();materials.delete(id);sigs.delete(id);
      }
    }
    if(textures.size>0){
      const used=new Set<string>();
      for(const m of state.doc.materials)for(const url of [m.mapUrl,m.normalUrl,m.roughnessUrl,m.metalnessUrl,m.emissionUrl])if(url)used.add(url);
      for(const [key,tex] of textures)if(!used.has(key.slice(2))){tex.dispose();textures.delete(key)}
    }
    const hierarchy = new Map(state.doc.objects.map(o=>[o.id,o]));
    const solo = state.workspace === "generator" && state.soloRecipe !== false &&
      hierarchy.get(state.activeId ?? "")?.modifiers.some(m => m.enabled && m.recipe);
    const seenIds = new Set<string>();
    for (const obj of state.doc.objects) {
      seenIds.add(obj.id);
      let entry = entries.get(obj.id);
      if (!entry) {
        const group = new THREE.Group();
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), clay);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const edges = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0x1a1a22 }));
        group.add(mesh, edges);
        content.add(group);
        entry = { group, mesh, edges, pickRev: "" };
        entries.set(obj.id, entry);
      }
      entry.group.visible = obj.visible && !ancestors(obj,hierarchy).some(p=>!p.visible);
      const inView = solo ? obj.id === state.activeId : !state.isolated || state.isolated.includes(obj.id);
      const pose = (state.playing||state.preview) ? sampleObject(obj, state.frame, state.doc.settings.interp) : null;
      if (!gizmoDrag || obj.id !== state.activeId) {
        const p = pose?.position ?? obj.position;
        const r = pose?.rotation ?? obj.rotation;
        const sc = pose?.scale ?? obj.scale;
        entry.group.position.set(p[0], p[1], p[2]);
        entry.group.rotation.set(r[0], r[1], r[2]);
        entry.group.scale.set(sc[0], sc[1], sc[2]);
      }
      if (obj.kind !== "mesh" || !obj.geometryId) {
        entry.mesh.visible = false;
        entry.edges.visible = false;
        syncHelper(entry, obj, state);
        continue;
      }
      const asset = state.doc.geometries[obj.geometryId];
      if (!asset) continue;
      const useEval = state.mode === "object" || state.mode === "material" || (state.mode === "edit" && state.previewMods && !stroke);
      let poly = asset.mesh;
      const arm = obj.armatureId ? hierarchy.get(obj.armatureId) : undefined;
      const bonePose = arm && (state.playing||state.preview) ? sampleObject(arm,state.frame,state.doc.settings.interp) : undefined;
      const posed = arm?.bones?.map(b=>({...b,offset:bonePose?.boneOffset?.[b.id]??b.offset,rotation:bonePose?.boneRot[b.id] ?? b.rotation}));
      const evalKey = JSON.stringify([obj.geometryId,asset.rev,obj.normalWeight,useEval,obj.modifiers,obj.modifiers.some(m=>m.targetId)?state.revision:0,posed,obj.skin||obj.jointBinding||obj.cache||obj.shapes?.length ? [state.revision,(state.playing||state.preview)?state.frame:null] : null]);
      if (useEval && (obj.modifiers.length || posed || obj.jointBinding || obj.cache || obj.shapes?.length)) {
        if (entry.evalKey !== evalKey) {
          entry.evalKey=evalKey;
          try {
            entry.evalPoly = evaluateMesh(obj, state.doc,{posed,frame:(state.playing||state.preview)?state.frame:undefined});
          } catch (err) {
            entry.evalPoly = asset.mesh;
            state.setError(err instanceof Error ? err.message : "Modifier failed");
          }
          entry.evalKey = evalKey;
        }
        poly = entry.evalPoly ?? asset.mesh;
      }
      const bevel = obj.id===state.activeId ? previewBevel(state)?.mesh : undefined;
      if (bevel) poly=bevel;
      const ao = state.shading === "rendered";
      const rev = `${JSON.stringify(obj.faceMaterials)}|${obj.materialId}|${state.mode}|${evalKey}|${obj.smooth}|${state.shading}|${state.showTopology}`;
      if (entry.pickRev !== rev || entry.bevel !== bevel) {
        entry.bevel=bevel;
        fillGeometry(entry.mesh.geometry, {...poly,normalWeight:obj.normalWeight}, obj.smooth || state.shading !== "solid", ao);
        setGroups(entry.mesh.geometry,poly,obj);
        entry.mesh.userData.triFace = entry.mesh.geometry.userData.triFace;
        entry.edges.geometry.dispose();
        entry.edges.geometry = edgeGeometry(poly);
        entry.pickRev = rev;
      }
      entry.mesh.visible = inView;
      const slots=slotIds(obj).map(id=>surface(state.doc.materials.find(m=>m.id===id),state))
      for(const standard of slots)standard.vertexColors=ao
      entry.mesh.material=state.mode==="sculpt"&&poly.mask?maskedClay:slots.length===1?slots[0]:slots
      entry.edges.visible = inView && (state.shading === "wire" || state.shading === "solid" || state.mode === "edit" || state.showTopology);
      (entry.edges.material as THREE.LineBasicMaterial).color.set(state.shading === "wire" ? 0xd7d2ea : 0x24222c);
      syncHelper(entry, obj, state);
    }
    for (const [id, entry] of entries) {
      if (!seenIds.has(id)) {
        disposeEntry(entry);
        entries.delete(id);
      }
    }
    for (const obj of state.doc.objects) {
      const entry = entries.get(obj.id)!;
      const parent = (obj.parentId && entries.get(obj.parentId)?.group) || content;
      if (entry.group.parent !== parent) parent.add(entry.group);
      if (entry.helper) {
        if (obj.kind === "light") {
          for (const child of entry.helper.children) if (!(child instanceof THREE.Light)) child.visible = !solo;
        } else entry.helper.visible = !solo && (obj.kind !== "empty" || !state.isolated || state.isolated.includes(obj.id));
      }
    }
    content.updateMatrixWorld(true);
    guides.sync(state,entries.get(state.activeId??"")?.mesh);
    syncOverlay(state);
    syncGizmo(state);
    dirty = true;
  }

  function syncHelper(entry: Entry, obj: SceneObject, state: LumenState) {
    if (obj.kind === "mesh") {
      entry.helper?.removeFromParent();
      entry.helper = undefined;
      return;
    }
    const pose = (state.playing||state.preview) ? sampleObject(obj, state.frame, state.doc.settings.interp) : null;
    const boneKey = obj.bones?.map((b) => {
      const r = pose?.boneRot[b.id] ?? b.rotation;
      return `${b.id}:${r.join(",")}:${b.head.join(",")}:${b.tail.join(",")}`;
    }).join("|") ?? "";
    const key = `${obj.kind}|${obj.light}|${obj.lightColor}|${obj.lightIntensity}|${obj.lightDistance}|${obj.lightAngle}|${obj.fov}|${state.shading}|${JSON.stringify(pose?.boneOffset)}|${boneKey}|${state.selectedIds.includes(obj.id)}`;
    if (entry.group.userData.helperKey === key && entry.helper) return;
    entry.group.userData.helperKey = key;
    const oldTarget = entry.group.userData.lightTarget as THREE.Object3D | undefined;
    if (oldTarget) scene.remove(oldTarget);
    entry.group.userData.lightTarget = undefined;
    releaseHelper(entry.helper);
    const g = new THREE.Group();
    entry.group.add(g);
    entry.helper = g;
    const selected = state.selectedIds.includes(obj.id) || state.activeId === obj.id;
    if (obj.kind === "light") {
      const color = new THREE.Color(obj.lightColor || "#fff");
      if (obj.light === "ambient") {
        g.add(new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 8), new THREE.MeshBasicMaterial({ color })));
        const amb = new THREE.AmbientLight(color, obj.lightIntensity ?? 0.4);
        g.add(amb);
      } else if (obj.light === "point") {
        const light = new THREE.PointLight(color, obj.lightIntensity ?? 4, obj.lightDistance ?? 12, obj.lightDecay ?? 2);
        light.castShadow = state.shading === "rendered";
        g.add(light);
        g.add(new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), new THREE.MeshBasicMaterial({ color })));
      } else if (obj.light === "spot") {
        const light = new THREE.SpotLight(color, obj.lightIntensity ?? 6, obj.lightDistance ?? 16, obj.lightAngle ?? Math.PI / 7, 0.4, obj.lightDecay ?? 2);
        light.castShadow = state.shading === "rendered";
        light.target.position.set(0, -1, 0);
        g.add(light, light.target);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.28, 10), new THREE.MeshBasicMaterial({ color }));
        cone.rotation.x = Math.PI;
        g.add(cone);
      } else if (obj.light === "area") {
        const light = new THREE.RectAreaLight(color, obj.lightIntensity ?? 8, 1.6, 1.6);
        g.add(light);
        g.add(new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.35 })));
      } else {
        const light = new THREE.DirectionalLight(color, obj.lightIntensity ?? 3);
        light.castShadow = state.shading === "rendered";
        light.shadow.mapSize.set(512, 512);
        light.shadow.camera.near = 0.5;
        light.shadow.camera.far = 40;
        light.shadow.camera.left = -8;
        light.shadow.camera.right = 8;
        light.shadow.camera.top = 8;
        light.shadow.camera.bottom = -8;
        light.target.position.set(0, 0, 0);
        scene.add(light.target);
        entry.group.userData.lightTarget = light.target;
        g.add(light);
        g.add(new THREE.DirectionalLightHelper(light, 0.4, color));
      }
    }
    if (obj.kind === "camera") {
      const cam = new THREE.PerspectiveCamera(obj.fov ?? 45, 1.6, 0.1, 3);
      g.add(new THREE.CameraHelper(cam));
    }
    if (obj.kind === "armature" && obj.bones) {
      const bones = obj.bones.map((b) => ({ ...b, offset:pose?.boneOffset?.[b.id]??b.offset,rotation: pose?.boneRot[b.id] ?? b.rotation }));
      const posed = posedBones(bones);
      const positions: number[] = [];
      for (const b of bones) {
        const p = posed.get(b.id);
        if (!p) continue;
        positions.push(p.head[0], p.head[1], p.head[2], p.tail[0], p.tail[1], p.tail[2]);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
      g.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: selected ? 0xf4f1ea : 0xc9bfb4 })));
      for (const b of bones) {
        const p = posed.get(b.id);
        if (!p) continue;
        const joint = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshBasicMaterial({ color: 0xe7c9a4 }));
        joint.position.set(p.head[0], p.head[1], p.head[2]);
        g.add(joint);
      }
    }
    if (obj.kind === "empty") g.add(new THREE.AxesHelper(0.35));
  }

  let overlaySig = "";
  function syncOverlay(state: LumenState) {
    const sig = `${!!previewBevel(state)?.mesh}|${state.isolated?.join(",")}|${state.mode}|${state.showTopology}|${state.elem}|${state.activeId}|${state.revision}|${state.selFaces.join(".")}|${state.selVerts.join(".")}|${state.selEdges.join(";")}`;
    if (sig === overlaySig) return;
    overlaySig = sig;
    while (overlay.children.length) {
      const child = overlay.children[0] as THREE.Mesh;
      overlay.remove(child);
      if (child instanceof THREE.LineSegments || child instanceof THREE.Points) child.material.dispose();
      child.geometry?.dispose?.();
    }
    if (previewBevel(state)?.mesh || (state.mode !== "edit" && !state.showTopology)) return;
    const obj = state.doc.objects.find((o) => o.id === state.activeId && o.kind === "mesh");
    if (!obj?.geometryId) return;
    const poly = state.doc.geometries[obj.geometryId]?.mesh;
    if (!poly) return;
    const entry = entries.get(obj.id);
    if (!entry?.mesh.visible || !entry.group.visible) return;
    if (state.mode === "edit" && state.elem === "edge") {
      const drawEdges = (edges: number[][], color: number, order: number) => {
        const positions: number[] = [];
        for (const [a, b] of edges) {
          if (![a,b].every(i => Number.isInteger(i) && i >= 0 && i*3 < poly.pos.length)) continue;
          for (const i of [a,b]) positions.push(poly.pos[i*3], poly.pos[i*3+1], poly.pos[i*3+2]);
        }
        if (!positions.length) return;
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        const lines = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({
          color, depthTest: false, depthWrite: false, transparent: true,
        }));
        lines.matrixAutoUpdate = false;
        lines.matrix.copy(entry.group.matrixWorld);
        lines.renderOrder = order;
        overlay.add(lines);
      };
      drawEdges((poly.seams ?? []).map(key => key.split(":").map(Number)), 0xff3653, 3);
      drawEdges(state.selEdges, 0xffae27, 4);
    }
    if (state.selFaces.length) {
      const sub: PolyMesh = { pos: poly.pos, faces: state.selFaces.map((i) => poly.faces[i]).filter(Boolean) };
      const geo = new THREE.BufferGeometry();
      fillGeometry(geo, sub, false, false);
      const mesh = new THREE.Mesh(geo, selMat);
      mesh.matrixAutoUpdate=false; mesh.matrix.copy(entry.group.matrixWorld);
      overlay.add(mesh);
    }
    if (state.elem === "vert" || state.selVerts.length) {
      const positions: number[] = [];
      const ids = state.selVerts.length ? state.selVerts : [];
      for (const i of ids) positions.push(poly.pos[i * 3], poly.pos[i * 3 + 1], poly.pos[i * 3 + 2]);
      if (positions.length) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
        const points = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xe87d0d, size: 0.07 }));
        points.matrixAutoUpdate=false; points.matrix.copy(entry.group.matrixWorld);
        overlay.add(points);
      }
    }
    if (state.showTopology) {
      const info = topologyInfo(poly);
      const set = new Set(info.ngonFaces);
      if (set.size) {
        const lines = new THREE.LineSegments(edgeGeometry(poly, set), new THREE.LineBasicMaterial({ color: 0xe0b44a }));
        lines.matrixAutoUpdate=false; lines.matrix.copy(entry.group.matrixWorld);
        overlay.add(lines);
      }
    }
  }

  function editPivot(state: LumenState, obj: SceneObject, entry: Entry): THREE.Vector3 {
    if (state.pivot === "cursor") return new THREE.Vector3(...state.doc.cursor);
    const poly = obj.geometryId ? state.doc.geometries[obj.geometryId]?.mesh : null;
    const ids = state.selVerts;
    if (!poly || ids.length === 0) return entry.group.getWorldPosition(new THREE.Vector3());
    const worldOf = (i: number) => new THREE.Vector3(poly.pos[i * 3], poly.pos[i * 3 + 1], poly.pos[i * 3 + 2]).applyMatrix4(entry.group.matrixWorld);
    if (state.pivot === "individual" && ids.length === 1) return worldOf(ids[0]);
    if (state.pivot === "bbox") {
      const box = new THREE.Box3();
      for (const i of ids) box.expandByPoint(worldOf(i));
      return box.getCenter(new THREE.Vector3());
    }
    const c = new THREE.Vector3();
    for (const i of ids) c.add(worldOf(i));
    return c.multiplyScalar(1 / ids.length);
  }

  function objectPivot(state: LumenState, obj: SceneObject): THREE.Vector3 {
    if (state.pivot === "cursor") return new THREE.Vector3(...state.doc.cursor);
    const ids = state.selectedIds.length ? state.selectedIds : [obj.id];
    if (state.pivot === "individual" || (state.pivot === "median" && ids.length <= 1)) {
      return entries.get(obj.id)?.group.position.clone() ?? new THREE.Vector3();
    }
    if (state.pivot === "bbox") {
      const box = new THREE.Box3();
      for (const id of ids) {
        const entry = entries.get(id);
        if (entry) box.expandByObject(entry.mesh);
      }
      if (!box.isEmpty()) return box.getCenter(new THREE.Vector3());
    }
    const c = new THREE.Vector3();
    let n = 0;
    for (const id of ids) {
      const entry = entries.get(id);
      if (!entry) continue;
      c.add(entry.group.getWorldPosition(new THREE.Vector3()));
      n += 1;
    }
    return n ? c.multiplyScalar(1 / n) : new THREE.Vector3();
  }

  let pivotObjects = false;
  const objectStarts = new Map<string, THREE.Matrix4>();

  function syncGizmo(state: LumenState) {
    const tool = state.tool;
    const show = !state.playing && !state.preview && !state.weightBrush && (tool === "move" || tool === "rotate" || tool === "scale") && (state.mode === "object" || (state.mode === "edit" && state.selVerts.length > 0));
    const obj = state.doc.objects.find((o) => o.id === state.activeId);
    if (!show || !obj || obj.locked) {
      transform.detach();
      pivotObjects = false;
      return;
    }
    if (gizmoDrag) return;
    const entry = entries.get(obj.id);
    const ids = state.selectedIds.length ? state.selectedIds : [obj.id];
    const simpleObject = state.mode === "object" && (state.pivot === "individual" || (state.pivot === "median" && ids.length <= 1));
    pivotObjects = state.mode === "object" && !simpleObject;
    if (simpleObject && entry) transform.attach(entry.group);
    else if (state.mode === "object") {
      gizmoProxy.position.copy(objectPivot(state, obj));
      gizmoProxy.rotation.set(0, 0, 0);
      gizmoProxy.scale.set(1, 1, 1);
      gizmoProxy.updateMatrixWorld(true);
      transform.attach(gizmoProxy);
    } else if (obj.geometryId && entry) {
      gizmoProxy.position.copy(editPivot(state, obj, entry));
      gizmoProxy.rotation.set(0, 0, 0);
      gizmoProxy.scale.set(1, 1, 1);
      transform.attach(gizmoProxy);
    }
    transform.setMode(tool === "rotate" ? "rotate" : tool === "scale" ? "scale" : "translate");
    transform.translationSnap = state.snapGrid ? state.gridSize : null;
    transform.rotationSnap = state.snapGrid ? Math.PI / 12 : null;
    transform.setSize(state.beginner ? 1.05 : 0.85);
  }

  let dragStart = new THREE.Matrix4();
  let vertStart: number[] | null = null;

  transform.addEventListener("mouseDown", () => {
    const state = useLumen.getState();
    gizmoDrag = true;
    orbit.enabled = false;
    state.beginChange();
    dragStart.copy(transform.object?.matrixWorld ?? new THREE.Matrix4());
    objectStarts.clear();
    if (pivotObjects) {
      const ids = state.selectedIds.length ? state.selectedIds : state.activeId ? [state.activeId] : [];
      for (const id of ids) {
        const entry = entries.get(id);
        const byId=new Map(state.doc.objects.map(o=>[o.id,o]));
        const obj=byId.get(id);
        if (entry && obj && !ancestors(obj,byId).some(p=>ids.includes(p.id))) objectStarts.set(id, entry.group.matrixWorld.clone());
      }
    }
    if (state.mode === "edit") {
      const obj = state.doc.objects.find((o) => o.id === state.activeId);
      const mesh = obj?.geometryId ? state.doc.geometries[obj.geometryId].mesh : null;
      vertStart = mesh ? mesh.pos.slice() : null;
    }
  });
  transform.addEventListener("objectChange", () => {
    const state = useLumen.getState();
    dirty = true;
    if (pivotObjects && transform.object) {
      const current = transform.object.matrixWorld.clone();
      const delta = new THREE.Matrix4().copy(dragStart).invert().premultiply(current);
      for (const [id, start] of objectStarts) {
        const entry = entries.get(id);
        if (!entry) continue;
        entry.group.parent!.matrixWorld.clone().invert().multiply(delta).multiply(start).decompose(entry.group.position, entry.group.quaternion, entry.group.scale);
      }
      return;
    }
    if (state.mode !== "edit" || !vertStart || !transform.object) return;
    const obj = state.doc.objects.find((o) => o.id === state.activeId);
    const entry = obj ? entries.get(obj.id) : undefined;
    if (!obj?.geometryId || !entry) return;
    const current = transform.object.matrixWorld.clone();
    const delta = new THREE.Matrix4().copy(dragStart).invert().premultiply(current);
    const base = state.doc.geometries[obj.geometryId].mesh;
    const pos = vertStart.slice();
    const weights = state.proportional ? proportionalWeights({ ...base, pos: vertStart }, state.selVerts, state.propRadius,state.propFalloff) : null;
    const partners = state.symmetryX ? symmetryPartners({ ...base, pos: vertStart }, 0, 0.02) : null;
    const v = new THREE.Vector3();
    const applyIndex = (i: number, w: number, mirror: boolean) => {
      v.set(vertStart![i * 3], vertStart![i * 3 + 1], vertStart![i * 3 + 2]);
      v.applyMatrix4(entry.group.matrixWorld);
      const moved = v.clone().applyMatrix4(delta);
      const blended = v.clone().lerp(moved, w);
      if (mirror) {
        const dx = blended.x - v.x;
        blended.x = v.x - dx;
      }
      blended.applyMatrix4(entry.group.matrixWorld.clone().invert());
      pos[i * 3] = blended.x;
      pos[i * 3 + 1] = blended.y;
      pos[i * 3 + 2] = blended.z;
    };
    const indices = weights ? [...weights.keys()] : state.selVerts;
    for (const i of indices) applyIndex(i, weights?.get(i) ?? 1, false);
    if (partners) {
      for (const i of state.selVerts) {
        const p = partners[i];
        if (p >= 0 && p !== i) applyIndex(p, 1, true);
      }
    }
    state.writeMesh({ pos, faces: base.faces.map((f) => f.slice()), uvs: base.uvs });
  });
  transform.addEventListener("mouseUp", () => {
    const state = useLumen.getState();
    gizmoDrag = false;
    orbit.enabled = true;
    if (state.mode === "object") {
      const ids = objectStarts.size ? [...objectStarts.keys()] : state.activeId ? [state.activeId] : [];
      for (const id of ids) {
        const entry = entries.get(id);
        if (!entry) continue;
        let pos = entry.group.position.clone();
        if (state.snapVert) {
          const near = nearestVert(entry.group.getWorldPosition(new THREE.Vector3()), id, Math.max(0.2, state.gridSize));
          if (near) {
            pos = entry.group.parent!.worldToLocal(near);
            entry.group.position.copy(pos);
          }
        }
        const r = entry.group.rotation;
        const sc = entry.group.scale;
        state.setTransform(id, {
          position: [pos.x, pos.y, pos.z],
          rotation: [r.x, r.y, r.z],
          scale: [sc.x, sc.y, sc.z],
        }, true);
      }
    } else if (state.snapVert && state.mode === "edit" && vertStart && state.activeId) {
      const obj = state.doc.objects.find((o) => o.id === state.activeId);
      const entry = obj ? entries.get(obj.id) : undefined;
      const mesh = obj?.geometryId ? state.doc.geometries[obj.geometryId].mesh : null;
      if (obj && entry && mesh) {
        const pos = mesh.pos.slice();
        const inv = entry.group.matrixWorld.clone().invert();
        for (const i of state.selVerts) {
          const world = new THREE.Vector3(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]).applyMatrix4(entry.group.matrixWorld);
          const near = nearestVert(world, obj.id, Math.max(0.12, state.gridSize * 0.5));
          if (!near) continue;
          near.applyMatrix4(inv);
          pos[i * 3] = near.x;
          pos[i * 3 + 1] = near.y;
          pos[i * 3 + 2] = near.z;
        }
        state.writeMesh({ pos, faces: mesh.faces.map((f) => f.slice()), uvs: mesh.uvs });
      }
    }
    objectStarts.clear();
    vertStart = null;
    dirty = true;
  });

  function nearestVert(world: THREE.Vector3, excludeId: string, maxDist: number): THREE.Vector3 | null {
    let best: THREE.Vector3 | null = null;
    let bestD = maxDist * maxDist;
    for (const [id, entry] of entries) {
      if (id === excludeId || !entry.group.visible || !entry.mesh.visible) continue;
      const attr = entry.mesh.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
      if (!attr) continue;
      const step = Math.max(1, Math.floor(attr.count / 600));
      for (let i = 0; i < attr.count; i += step) {
        const v = new THREE.Vector3().fromBufferAttribute(attr, i).applyMatrix4(entry.group.matrixWorld);
        const d = v.distanceToSquared(world);
        if (d < bestD && d > 1e-8) {
          bestD = d;
          best = v.clone();
        }
      }
    }
    return best;
  }

  function selectFromHit(hit: THREE.Intersection, additive: boolean) {
    const state = useLumen.getState();
    const id = [...entries.entries()].find(([, e]) => e.mesh === hit.object)?.[0];
    if (!id) return;
    if (state.mode === "object" || state.mode === "material") {
      if (additive) state.toggleSelect(id);
      else state.selectOnly(id);
      return;
    }
    additive = additive && state.activeId === id;
    state.selectOnly(id);
    const poly = state.doc.objects.find((o) => o.id === id)?.geometryId;
    const mesh = poly ? state.doc.geometries[poly].mesh : null;
    const fi = faceOf(hit);
    if (mesh && fi >= mesh.faces.length && previewBevel(state)?.mesh && state.activeId === id) {
      // Preview strips follow the base faces in selection order.
      const segments = state.bevelSettings?.segments ?? initialBevel.segments;
      const strip = Math.floor((fi - mesh.faces.length) / segments);
      state.setElementSelection({edges: state.selEdges.filter((_,i)=>additive ? i!==strip : i===strip)});
      return;
    }
    if (!mesh || fi < 0 || !mesh.faces[fi]) return;
    if (state.elem === "face") {
      const next = additive ? Array.from(new Set([...state.selFaces, fi])) : [fi];
      state.setElementSelection({ faces: next });
    } else if (state.elem === "vert") {
      const face = mesh.faces[fi];
      let best = face[0];
      let bestD = Infinity;
      for (const vi of face) {
        const p = new THREE.Vector3(mesh.pos[vi * 3], mesh.pos[vi * 3 + 1], mesh.pos[vi * 3 + 2]);
        p.applyMatrix4((hit.object as THREE.Object3D).matrixWorld);
        const d = p.distanceToSquared(hit.point);
        if (d < bestD) { bestD = d; best = vi; }
      }
      const next = additive ? Array.from(new Set([...state.selVerts, best])) : [best];
      state.setElementSelection({ verts: next });
    } else {
      const face = mesh.faces[fi];
      let best: [number, number] = [face[0], face[1]];
      let bestD = Infinity;
      for (let i = 0; i < face.length; i++) {
        const a = face[i];
        const b = face[(i + 1) % face.length];
        const pa = new THREE.Vector3(mesh.pos[a * 3], mesh.pos[a * 3 + 1], mesh.pos[a * 3 + 2]).applyMatrix4((hit.object as THREE.Object3D).matrixWorld);
        const pb = new THREE.Vector3(mesh.pos[b * 3], mesh.pos[b * 3 + 1], mesh.pos[b * 3 + 2]).applyMatrix4((hit.object as THREE.Object3D).matrixWorld);
        const nearest = new THREE.Line3(pa, pb).closestPointToPoint(hit.point, true, new THREE.Vector3());
        const d = nearest.distanceToSquared(hit.point);
        if (d < bestD) { bestD = d; best = [a, b]; }
      }
      const key = edgeKey(...best);
      const remaining = state.selEdges.filter(edge => edgeKey(...edge) !== key);
      const next = !additive ? [best] : remaining.length === state.selEdges.length ? [...remaining, best] : remaining;
      state.setElementSelection({ edges: next });
    }
  }

  const marquee = document.createElement("div");
  marquee.className = "lm-marquee";
  const lassoSvg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  lassoSvg.setAttribute("class", "lm-lasso");
  const lassoPath = document.createElementNS("http://www.w3.org/2000/svg", "path");
  lassoSvg.appendChild(lassoPath);
  canvas.parentElement?.appendChild(marquee);
  canvas.parentElement?.appendChild(lassoSvg);

  type Region = { kind: "box" | "lasso"; x: number; y: number; pts: { x: number; y: number }[] };
  let region: Region | null = null;

  function hideRegion() {
    marquee.style.display = "none";
    lassoSvg.style.display = "none";
  }

  function paintRegion(r: Region) {
    const host = canvas.getBoundingClientRect();
    if (r.kind === "box") {
      lassoSvg.style.display = "none";
      const x = Math.min(r.x, r.pts[r.pts.length - 1]?.x ?? r.x);
      const y = Math.min(r.y, r.pts[r.pts.length - 1]?.y ?? r.y);
      const w = Math.abs((r.pts[r.pts.length - 1]?.x ?? r.x) - r.x);
      const h = Math.abs((r.pts[r.pts.length - 1]?.y ?? r.y) - r.y);
      marquee.style.display = "block";
      marquee.style.left = `${x - host.left}px`;
      marquee.style.top = `${y - host.top}px`;
      marquee.style.width = `${w}px`;
      marquee.style.height = `${h}px`;
      return;
    }
    marquee.style.display = "none";
    lassoSvg.style.display = "block";
    lassoSvg.style.left = "0";
    lassoSvg.style.top = "0";
    lassoSvg.style.width = "100%";
    lassoSvg.style.height = "100%";
    const d = r.pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x - host.left} ${p.y - host.top}`).join(" ");
    lassoPath.setAttribute("d", `${d} Z`);
  }

  function screenOf(world: THREE.Vector3) {
    const p = world.clone().project(camera);
    const rect = canvas.getBoundingClientRect();
    return {
      x: rect.left + (p.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-p.y * 0.5 + 0.5) * rect.height,
      behind: p.z > 1,
    };
  }

  function inRegion(x: number, y: number, r: Region) {
    if (r.kind === "box") {
      const x1 = Math.min(r.x, r.pts.at(-1)?.x ?? r.x);
      const x2 = Math.max(r.x, r.pts.at(-1)?.x ?? r.x);
      const y1 = Math.min(r.y, r.pts.at(-1)?.y ?? r.y);
      const y2 = Math.max(r.y, r.pts.at(-1)?.y ?? r.y);
      return x >= x1 && x <= x2 && y >= y1 && y <= y2;
    }
    const pts = r.pts;
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const pi = pts[i];
      const pj = pts[j];
      const dy = pj.y - pi.y || 1e-6;
      if ((pi.y > y) !== (pj.y > y) && x < ((pj.x - pi.x) * (y - pi.y)) / dy + pi.x) c = !c;
    }
    return c;
  }

  function finishRegion(r: Region, additive: boolean) {
    const state = useLumen.getState();
    if (state.mode === "edit") {
      const obj = state.doc.objects.find((o) => o.id === state.activeId && o.kind === "mesh");
      const entry = obj ? entries.get(obj.id) : undefined;
      const mesh = obj?.geometryId ? state.doc.geometries[obj.geometryId].mesh : null;
      if (!obj || !entry || !mesh) return;
      if (state.elem === "vert") {
        const hits: number[] = [];
        for (let i = 0; i < mesh.pos.length / 3; i++) {
          const s = screenOf(new THREE.Vector3(mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]).applyMatrix4(entry.group.matrixWorld));
          if (!s.behind && inRegion(s.x, s.y, r)) hits.push(i);
        }
        state.setElementSelection({ verts: additive ? Array.from(new Set([...state.selVerts, ...hits])) : hits });
        state.setStatus(hits.length ? `Selected ${hits.length} vertices.` : "Nothing inside the selection.");
        return;
      }
      if (state.elem === "edge") {
        const hits: [number, number][] = [];
        const seen = new Set<string>();
        mesh.faces.forEach((face) => {
          for (let i = 0; i < face.length; i++) {
            const a = face[i];
            const b = face[(i + 1) % face.length];
            const key = a < b ? `${a}:${b}` : `${b}:${a}`;
            if (seen.has(key)) continue;
            seen.add(key);
            const mid = new THREE.Vector3(
              (mesh.pos[a * 3] + mesh.pos[b * 3]) / 2,
              (mesh.pos[a * 3 + 1] + mesh.pos[b * 3 + 1]) / 2,
              (mesh.pos[a * 3 + 2] + mesh.pos[b * 3 + 2]) / 2,
            ).applyMatrix4(entry.group.matrixWorld);
            const s = screenOf(mid);
            if (!s.behind && inRegion(s.x, s.y, r)) hits.push([a, b]);
          }
        });
        state.setElementSelection({ edges: additive ? [...new Map([...state.selEdges, ...hits].map(edge => [edgeKey(...edge), edge])).values()] : hits });
        state.setStatus(hits.length ? `Selected ${hits.length} edges.` : "Nothing inside the selection.");
        return;
      }
      const faces: number[] = [];
      mesh.faces.forEach((face, fi) => {
        let x = 0, y = 0, z = 0;
        for (const i of face) { x += mesh.pos[i * 3]; y += mesh.pos[i * 3 + 1]; z += mesh.pos[i * 3 + 2]; }
        const s = screenOf(new THREE.Vector3(x / face.length, y / face.length, z / face.length).applyMatrix4(entry.group.matrixWorld));
        if (!s.behind && inRegion(s.x, s.y, r)) faces.push(fi);
      });
      state.setElementSelection({ faces: additive ? Array.from(new Set([...state.selFaces, ...faces])) : faces });
      state.setStatus(faces.length ? `Selected ${faces.length} faces.` : "Nothing inside the selection.");
      return;
    }
    const ids: string[] = [];
    for (const [id, entry] of entries) {
      if (!entry.group.visible || (!entry.mesh.visible && !entry.helper?.visible) || (state.isolated && !state.isolated.includes(id))) continue;
      const s = screenOf(entry.group.getWorldPosition(new THREE.Vector3()));
      if (!s.behind && inRegion(s.x, s.y, r)) ids.push(id);
    }
    if (additive) {
      const next = Array.from(new Set([...state.selectedIds, ...ids]));
      useLumen.setState({ selectedIds: next, activeId: next[0] ?? state.activeId });
    } else {
      state.selectOnly(ids[0] ?? null);
      if (ids.length > 1) useLumen.setState({ selectedIds: ids, activeId: ids[0] });
    }
    state.setStatus(ids.length ? `Selected ${ids.length} objects.` : "Nothing inside the selection.");
  }

  let downX = 0;
  let downY = 0;
  let moved = false;
  let activePointer = -1;
  let navDrag: null | { mode: "orbit" | "pan"; x: number; y: number } = null;

  function nudgeView(dx: number, dy: number, mode: "orbit" | "pan") {
    if (mode === "pan") {
      const dist = Math.max(0.8, camera.position.distanceTo(orbit.target));
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      const pan = new THREE.Vector3().addScaledVector(right, -dx * dist * 0.0022).addScaledVector(up, dy * dist * 0.0022);
      camera.position.add(pan);
      orbit.target.add(pan);
    } else {
      const offset = new THREE.Vector3().subVectors(camera.position, orbit.target);
      const sph = new THREE.Spherical().setFromVector3(offset);
      sph.theta -= dx * 0.01;
      sph.phi = Math.max(0.08, Math.min(Math.PI - 0.08, sph.phi - dy * 0.01));
      offset.setFromSpherical(sph);
      camera.position.copy(orbit.target).add(offset);
      camera.lookAt(orbit.target);
    }
    if (camera === ortho) fitOrtho();
    dirty = true;
  }

  function beginNav(ev: PointerEvent, mode: "orbit" | "pan") {
    navDrag = { mode, x: ev.clientX, y: ev.clientY };
    downX = ev.clientX;
    downY = ev.clientY;
    moved = false;
    activePointer = ev.pointerId;
    orbit.enabled = false;
    canvas.setPointerCapture(ev.pointerId);
    ev.stopPropagation();
    ev.preventDefault();
  }

  let paintStroke: {id:string; pointer:number;obj:THREE.Mesh;ctx:CanvasRenderingContext2D; tex:THREE.CanvasTexture;material:THREE.MeshPhysicalMaterial;prior:THREE.Texture|null;last?:number[]} | undefined;
  function dab(hit:THREE.Intersection|null){
    const brush=paintStroke;
    if(!brush||!hit?.uv||hit.object!==brush.obj)return;
    if(Array.isArray(brush.obj.material)&&brush.obj.material[hit.face?.materialIndex??0]!==brush.material){brush.last=undefined;return;}
    const s=useLumen.getState();
    const {ctx,tex,last}=brush;
    const x=THREE.MathUtils.euclideanModulo(hit.uv.x,1)*ctx.canvas.width,y=THREE.MathUtils.euclideanModulo(-hit.uv.y,1)*ctx.canvas.height;
    const r=s.paintRadius;
    if(s.stamp){
      const h=r*s.stamp.height/s.stamp.width;
      ctx.drawImage(s.stamp,x-r,y-h,2*r,2*h);
    }else{
      ctx.fillStyle=ctx.strokeStyle=s.ink;
      if(last&&Math.hypot(last[0]-x,last[1]-y)<Math.max(r*4,48)){
        ctx.lineWidth=r*2;ctx.beginPath();ctx.moveTo(last[0],last[1]);ctx.lineTo(x,y);ctx.stroke();
      }
      ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill();
    }
    brush.last=[x,y];tex.needsUpdate=true;dirty=true;
  }
  function endPaint(save:boolean){
    const stroke=paintStroke;if(!stroke)return;
    paintStroke=undefined;orbit.enabled=true;
    stroke.material.map=stroke.prior;stroke.material.needsUpdate=true;stroke.tex.dispose();dirty=true;
    if(save)useLumen.getState().updateMaterial(stroke.id,{mapUrl:stroke.ctx.canvas.toDataURL(),color:stroke.prior?("#"+stroke.material.color.getHexString()):"#ffffff",useNodes:false});
  }
  let weightStroke:{pointer:number; brush:NonNullable<LumenState["weightBrush"]>;vertices:Set<number>}|undefined;
  function weightDab(hit:THREE.Intersection|null){
    const w=weightStroke;if(!w||!hit||hit.object!==entries.get(w.brush.obj)?.mesh)return;
    const state=useLumen.getState(),o=state.doc.objects.find(x=>x.id===w.brush.obj);
    if(!o?.geometryId)return;
    const pos=state.doc.geometries[o.geometryId].mesh.pos;
    const point=hit.object.worldToLocal(hit.point.clone()),v=new THREE.Vector3();
    for(let i=0;i<pos.length;i+=3)if(v.fromArray(pos,i).distanceTo(point)<=w.brush.radius){
      w.vertices.add(i/3);guides.paint(i/3,w.brush.weight);
    }
    dirty=true;
  }
  // Browsers can fire contextmenu on press, before a right-drag pan begins.
  let rightPress: PointerEvent | null = null;
  function openViewMenu(ev: MouseEvent) {
    useLumen.getState().patchUi({ menu: { x: ev.clientX, y: ev.clientY, kind: "view" } });
  }
  function checkRightDrag(ev: PointerEvent) {
    if (rightPress?.pointerId === ev.pointerId &&
        Math.hypot(ev.clientX - rightPress.clientX, ev.clientY - rightPress.clientY) > 5) {
      rightPress = null;
    }
  }
  function onPointerDown(ev: PointerEvent) {
    if (ev.pointerType === "mouse") rightPress = ev.button === 2 ? ev : null;
    const bounds=canvas.getBoundingClientRect();
    if(insetSize[0]&&bounds.right-ev.clientX<insetSize[0]+10&&bounds.bottom-ev.clientY<insetSize[1]+10)return;
    if (transform.dragging || transform.axis) return;
    if (ev.button === 1 || (ev.button === 0 && ev.altKey)) {
      beginNav(ev, ev.shiftKey ? "pan" : "orbit");
      return;
    }
    if (ev.button !== 0) return;
    const state = useLumen.getState();
    const hit = pick(ev);
    if(state.weightBrush && state.weightBrush.obj===state.activeId&&state.mode==="edit"&&state.elem==="vert"){
      weightStroke={pointer:ev.pointerId,brush:state.weightBrush,vertices:new Set()};
      orbit.enabled=false;canvas.setPointerCapture(ev.pointerId);weightDab(hit);return;
    }
    if(state.paint && state.mode==="material"){
      ev.stopPropagation();
      const obj=state.doc.objects.find(o=>o.id===state.activeId);
      const asset=state.doc.materials.find(m=>m.id===obj?.materialId);
      const mat=asset&&materials.get(asset.id);
      if(!obj?.geometryId || !asset || !mat || !hit?.uv || !(hit.object instanceof THREE.Mesh) || hit.object!==entries.get(obj.id)?.mesh || !(Array.isArray(hit.object.material)?hit.object.material[hit.face?.materialIndex??0]===mat:hit.object.material===mat)){
        state.setStatus("Paint on the active mesh in Material shading.");return;
      }
      if(!state.doc.geometries[obj.geometryId].mesh.uvs){state.setError("Unwrap the mesh in UV first.");return;}
      if(paintStroke)return;
      const source=mat.map?.image as HTMLImageElement|HTMLCanvasElement|undefined;
      if(mat.map && !source?.width){state.setStatus("Texture is loading.");return;}
      const surface=document.createElement("canvas");
      surface.width=source?.width??1024;surface.height=source?.height??1024;
      const ctx=surface.getContext("2d")!;
      ctx.fillStyle=mat.color.getStyle();ctx.fillRect(0,0,surface.width,surface.height);
      if(source){ctx.clearRect(0,0,surface.width,surface.height);ctx.drawImage(source,0,0)}
      const tex=new THREE.CanvasTexture(surface);tex.colorSpace=THREE.SRGBColorSpace;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;
      paintStroke={pointer:ev.pointerId,id:asset.id,obj:hit.object,ctx,tex,material:mat,prior:mat.map};
      mat.map=tex;mat.needsUpdate=true;orbit.enabled=false;canvas.setPointerCapture(ev.pointerId);
      dab(hit);return;
    }
    downX = ev.clientX;
    downY = ev.clientY;
    moved = false;
    activePointer = ev.pointerId;
    const tool = state.tool;
    if (tool === "select" && (state.selectMode === "box" || state.selectMode === "lasso")) {
      region = { kind: state.selectMode, x: ev.clientX, y: ev.clientY, pts: [{ x: ev.clientX, y: ev.clientY }] };
      canvas.setPointerCapture(ev.pointerId);
      ev.stopPropagation();
      return;
    }
    if (!hit && (tool === "select" || tool === "move" || tool === "rotate" || tool === "scale")) {
      beginNav(ev, ev.shiftKey ? "pan" : "orbit");
      return;
    }
    if ((state.mode === "edit" && (tool === "extrude" || tool === "inset" || tool === "loopcut" || tool === "knife")) || state.mode === "sculpt") {
      ev.stopPropagation();
      canvas.setPointerCapture(ev.pointerId);
    }
    if (state.mode === "sculpt" && hit && state.activeId) {
      const obj = state.doc.objects.find((o) => o.id === state.activeId);
      const base = obj?.geometryId ? cloneMesh(state.doc.geometries[obj.geometryId].mesh) : null;
      if (base && obj && hit.object===entries.get(obj.id)?.mesh && !obj.locked) {
        state.beginChange();
        const local = hit.point.clone().applyMatrix4(hit.object.matrixWorld.clone().invert());
        orbit.enabled=false;
        stroke = { kind: state.brush === "grab" ? "grab" : "sculpt", base, startY: ev.clientY, faces: [], hitLocal: local, normal: hit.normal?.clone() ?? new THREE.Vector3(0, 1, 0), last: hit.point.clone() };
        applySculpt(state,stroke,hit,ev);
      }
      return;
    }
    if (state.mode === "edit" && (tool === "extrude" || tool === "inset") && hit) {
      selectFromHit(hit, ev.shiftKey);
      const latest = useLumen.getState();
      const obj = latest.doc.objects.find((o) => o.id === latest.activeId);
      const base = obj?.geometryId ? cloneMesh(latest.doc.geometries[obj.geometryId].mesh) : null;
      const faces = latest.selFaces.length ? latest.selFaces.slice() : [];
      if (base && faces.length) {
        latest.beginChange();
        stroke = { kind: tool, base, startY: ev.clientY, faces };
      }
    }
  }

  function onPointerMove(ev: PointerEvent) {
    checkRightDrag(ev);
    if(weightStroke?.pointer===ev.pointerId){weightDab(pick(ev));return;}
    if(paintStroke?.pointer===ev.pointerId){if(!useLumen.getState().stamp)dab(pick(ev));return;}
    if (navDrag && ev.pointerId === activePointer) {
      const dx = ev.clientX - navDrag.x;
      const dy = ev.clientY - navDrag.y;
      navDrag.x = ev.clientX;
      navDrag.y = ev.clientY;
      if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 3) moved = true;
      if (moved) nudgeView(dx, dy, navDrag.mode);
      ev.stopPropagation();
      return;
    }
    if (ev.pointerId !== activePointer) return;
    if (Math.hypot(ev.clientX - downX, ev.clientY - downY) > 4) moved = true;
    if (region) {
      if (region.kind === "box") region.pts = [{ x: ev.clientX, y: ev.clientY }];
      else region.pts.push({ x: ev.clientX, y: ev.clientY });
      paintRegion(region);
      ev.stopPropagation();
      return;
    }
    const state = useLumen.getState();
    if (!stroke) return;
    ev.stopPropagation();
    if (stroke.kind === "extrude" || stroke.kind === "inset") {
      const dist = (stroke.startY - ev.clientY) * 0.01;
      const mesh = stroke.kind === "extrude" ? extrudeFaces(stroke.base, stroke.faces, dist) : insetFaces(stroke.base, stroke.faces, Math.max(0.01, Math.abs(dist)));
      state.writeMesh(mesh);
      return;
    }
    if (stroke.kind === "sculpt" || stroke.kind === "grab") {
      const hit = pick(ev);
      applySculpt(state, stroke, hit, ev);
    }
    dirty = true;
  }

  function applySculpt(state: LumenState, s: NonNullable<typeof stroke>, hit: THREE.Intersection | null, ev: PointerEvent) {
    const obj = state.doc.objects.find((o) => o.id === state.activeId);
    const entry = obj ? entries.get(obj.id) : undefined;
    if (!obj || !entry || !s.base) return;
    if(hit?.object!==entry.mesh)return;
    const asset=state.doc.geometries[obj.geometryId!];
    let mesh=cloneMesh(s.kind==="grab"?s.base:asset.mesh);
    const radius = state.brushRadius;
    const pressure = ev.pointerType === "pen" ? ev.pressure : 1;
    const strength = state.brushStrength * pressure * 0.15;
    const point = (hit?.point ?? s.last ?? new THREE.Vector3()).clone();
    const normal=(hit.normal??hit.face?.normal??new THREE.Vector3(0,1,0)).clone().applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(entry.group.matrixWorld));
    const inverse=entry.group.matrixWorld.clone().invert();
    const localPoint=point.clone().applyMatrix4(inverse);
    const delta=s.hitLocal?point.clone().sub(s.hitLocal.clone().applyMatrix4(entry.group.matrixWorld)):new THREE.Vector3();
    if(state.dynamic&&!asset.detail&&!asset.layers?.length&&!obj.skin&&!obj.jointBinding&&s.kind!=="grab"&&state.brush!=="mask"&&state.brush!=="erase"){
      try{
        const r=radius*inverse.getMaxScaleOnAxis();
        mesh=refine(mesh,localPoint,r,state.detailSize).mesh;
        if(state.symmetryX){
          const mirrored=localPoint.clone();mirrored.setComponent(state.mirrorAxis,-mirrored.getComponent(state.mirrorAxis));
          mesh=refine(mesh,mirrored,r,state.detailSize).mesh;
        }
      }catch(e){state.setError(String(e));return}
    }
    const partners=state.symmetryX?symmetryPartners(mesh,state.mirrorAxis,1e-4):null;
    const smooth=state.brush==="smooth"?laplacianSmooth(mesh,null,1):null;
    const masking=state.brush==="mask"||state.brush==="erase";
    if(masking)mesh.mask??=Array(mesh.pos.length/3).fill(0);
    const positions = mesh.pos;
    const n = positions.length / 3;
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]);
      const world = v.clone().applyMatrix4(entry.group.matrixWorld);
      const d = world.distanceTo(point);
      if (d > radius) continue;
      const t = 1 - d / radius;
      const influence=(t*t*(3-2*t))**state.falloff;
      if(masking){
        const value=THREE.MathUtils.clamp(mesh.mask![i]+(state.brush==="mask"?1:-1)*influence*pressure*state.brushStrength,0,1);
        mesh.mask![i]=value;
        if(partners&&partners[i]>=0)mesh.mask![partners[i]]=value;
        continue;
      }
      const fall=influence*(1-(mesh.mask?.[i]??0));
      if(fall<=0)continue;
      let disp = new THREE.Vector3();
      const brush = state.brush;
      if (s.kind === "grab" || brush === "grab") disp.copy(delta).multiplyScalar(fall * pressure);
      else if (brush === "smooth") {
        disp.fromArray(smooth!.pos,i*3).applyMatrix4(entry.group.matrixWorld).sub(world).multiplyScalar(fall*strength*4);
      } else if (brush === "flatten") {
        const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, point);
        const dist = plane.distanceToPoint(world);
        disp.copy(normal).multiplyScalar(-dist * fall * pressure * state.brushStrength);
      } else if (brush === "pinch" || brush === "crease") {
        disp.subVectors(point, world);
        disp.y *= brush === "crease" ? 0.2 : 1;
        disp.multiplyScalar(fall * strength * 4);
        if (brush === "crease") disp.addScaledVector(normal, -fall * strength * 2);
      } else if (brush === "inflate") disp.copy(normal).multiplyScalar(fall * strength * 2);
      else disp.copy(normal).multiplyScalar(fall * strength * (brush === "clay" ? 1.4 : 1));
      world.add(disp);
      const back = world.applyMatrix4(inverse);
      back.toArray(positions,i*3);
      if(partners){
        const p=partners[i];
        if(p>=0&&p!==i&&!mesh.mask?.[p]){
          back.setComponent(state.mirrorAxis,-back.getComponent(state.mirrorAxis));
          back.toArray(positions,p*3);
        }
      }
    }
    s.last = point;
    state.writeMesh(mesh);
    void ev;
  }

  function onPointerUp(ev: PointerEvent) {
    checkRightDrag(ev);
    if (rightPress?.pointerId === ev.pointerId) {
      const elapsed = ev.timeStamp - rightPress.timeStamp;
      rightPress = null;
      if (ev.type === "pointerup" && ev.button === 2 && elapsed < 300) openViewMenu(ev);
    }
    if(weightStroke?.pointer===ev.pointerId){
      const {vertices,brush}=weightStroke;weightStroke=undefined;orbit.enabled=true;guides.invalidate();
      const s=useLumen.getState();
      if(!vertices.size||ev.type==="pointercancel"){s.setStatus("No vertices painted. Adjust the brush radius.");return;}
      s.editDoc(doc=>{
        const o=doc.objects.find(o=>o.id===brush.obj)!;
        const joints=o.jointBinding?.joints??doc.objects.find(a=>a.id===o.armatureId)?.bones?.map(b=>b.id)??[];
        assignWeight(o,joints,[...vertices],brush.joint,brush.weight);
      },"Painted "+vertices.size+" vertices.");return;
    }
    if(paintStroke?.pointer===ev.pointerId){endPaint(ev.type==="pointerup");return;}
    if (navDrag && ev.pointerId === activePointer) {
      navDrag = null;
      orbit.enabled = true;
      if (moved) {
        activePointer = -1;
        dirty = true;
        return;
      }
    }
    if (ev.button === 2) return;
    const state = useLumen.getState();
    if (region && ev.pointerId === activePointer) {
      const done = region;
      const dragged = moved;
      region = null;
      hideRegion();
      if (dragged) finishRegion(done, ev.shiftKey);
      stroke = null;
      activePointer = -1;
      orbit.enabled = true;
      dirty = true;
      if (dragged) return;
    }
    if (ev.pointerId === activePointer && !moved && !transform.dragging) {
      const hit = pick(ev);
      if (!hit) {
        if (!ev.shiftKey && state.mode === "object") state.selectOnly(null);
      } else if (state.mode === "edit" && state.tool === "loopcut") {
        const fi = faceOf(hit);
        const obj = state.doc.objects.find((o) => o.id === state.activeId);
        const mesh = obj?.geometryId ? state.doc.geometries[obj.geometryId].mesh : null;
        if (mesh && fi >= 0 && mesh.faces[fi]?.length === 4) {
          const face = mesh.faces[fi];
          let corner = 0;
          let best = Infinity;
          for (let i = 0; i < 4; i++) {
            const a = face[i];
            const b = face[(i + 1) % 4];
            const mid = faceCentroid(mesh, [a, b]);
            const p = new THREE.Vector3(...mid).applyMatrix4((hit.object as THREE.Object3D).matrixWorld);
            const d = p.distanceToSquared(hit.point);
            if (d < best) { best = d; corner = i; }
          }
          state.applyLoopCut(fi, corner);
        } else state.setStatus("Loop cut needs a quad. Click an edge on a four-sided face.");
      } else if (state.mode === "edit" && state.tool === "knife") {
        if (!knifePoint) {
          knifePoint = [hit.point.x, hit.point.y, hit.point.z];
          state.setStatus("Knife: click a second point to cut. Esc cancels.");
        } else {
          const a = new THREE.Vector3(...knifePoint);
          const b = hit.point.clone();
          const view = new THREE.Vector3();
          camera.getWorldDirection(view);
          const normal = new THREE.Vector3().crossVectors(b.clone().sub(a), view).normalize();
          state.applyKnife([a.x, a.y, a.z], [normal.x, normal.y, normal.z]);
          knifePoint = null;
        }
      } else if (state.mode === "edit" && state.tool === "merge") {
        selectFromHit(hit, true);
      } else if (!stroke) {
        selectFromHit(hit, ev.shiftKey);
      }
    }
    if (ev.pointerId === activePointer && !moved && ev.altKey && !pick(ev)) {
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
      const point = new THREE.Vector3();
      if (raycaster.ray.intersectPlane(plane, point)) state.placeCursor([point.x, point.y, point.z]);
    }
    stroke = null;
    activePointer = -1;
    orbit.enabled = true;
    dirty = true;
  }

  canvas.addEventListener("pointerdown", onPointerDown, true);
  canvas.addEventListener("pointermove", onPointerMove, true);
  canvas.addEventListener("pointerup", onPointerUp, true);
  canvas.addEventListener("pointercancel",e=>{if(weightStroke)onPointerUp(e);else endPaint(false)},true);
  function cancelRightPress(ev: PointerEvent) {
    if (rightPress?.pointerId === ev.pointerId) rightPress = null;
  }
  canvas.addEventListener("pointercancel", cancelRightPress);
  canvas.addEventListener("lostpointercapture", cancelRightPress);
  canvas.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    // Keep touch, pen, keyboard and Control-click behavior.
    if (ev.button !== 2 || ("pointerType" in ev && ev.pointerType && ev.pointerType !== "mouse")) {
      openViewMenu(ev);
    }
  });
  window.addEventListener("keydown", (ev) => {
    const tag = (ev.target as HTMLElement | null)?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA") return;
    if (ev.key === "Escape") knifePoint = null;
    const big = ev.shiftKey ? 28 : 16;
    if (ev.key === "ArrowLeft") { ev.preventDefault(); nudgeView(-big, 0, "orbit"); }
    if (ev.key === "ArrowRight") { ev.preventDefault(); nudgeView(big, 0, "orbit"); }
    if (ev.key === "ArrowUp") { ev.preventDefault(); nudgeView(0, -big, ev.shiftKey ? "pan" : "orbit"); }
    if (ev.key === "ArrowDown") { ev.preventDefault(); nudgeView(0, big, ev.shiftKey ? "pan" : "orbit"); }
  });

  orbit.addEventListener("change", () => {
    dirty = true;
  });
  orbit.addEventListener("start", () => {
    const next = renderer.info.render.triangles>250000||fps<25?.7:1;
    if (next !== liveRatio) {
      liveRatio = next;
      renderer.setPixelRatio(next);
      composer.setPixelRatio(next);
      resize();
    }
    useLumen.getState().patchUi({ tutorialStep: Math.max(useLumen.getState().tutorialStep, 1) });
  });
  orbit.addEventListener("end", () => {
    const next = Math.min(window.devicePixelRatio || 1, 1.25);
    if (next !== liveRatio) {
      liveRatio = next;
      renderer.setPixelRatio(next);
      composer.setPixelRatio(next);
      resize();
    }
    dirty = true;
  });

  canvas.addEventListener("webglcontextlost", (ev) => {
    ev.preventDefault();
    useLumen.getState().setError("Graphics context was lost. If the view stays blank, reload the page — your autosave is kept.");
  });
  canvas.addEventListener("webglcontextrestored", () => {
    for (const entry of entries.values()) entry.pickRev = "";
    dirty = true;
    useLumen.getState().setStatus("Graphics context restored.");
  });

  const unsub = useLumen.subscribe(() => sync());
  sync();

  const insetCamera=new THREE.PerspectiveCamera(45,16/9,.01,10000);
  let insetSize=[0,0];
  function drawInset(state:LumenState){
    insetSize=[0,0];
    const obj=state.inset&&state.doc.objects.find(x=>x.id===state.inset&&x.kind==="camera");
    if(!obj)return;
    const entry=entries.get(obj.id);if(!entry)return;
    const w=Math.floor(Math.min(320,canvas.clientWidth*.34,canvas.clientHeight*.65)),h=Math.floor(w*9/16);
    if(w<90)return;
    insetSize=[w,h];
    entry.group.getWorldPosition(insetCamera.position);entry.group.getWorldQuaternion(insetCamera.quaternion);
    insetCamera.fov=obj.fov??45;insetCamera.updateProjectionMatrix();
    const rect=renderer.getViewport(new THREE.Vector4());
    const previous=entry.helper?.visible;
    if(entry.helper)entry.helper.visible=false;
    try{
      renderer.setScissorTest(true);
      renderer.setScissor(canvas.clientWidth-w-10,10,w,h);
      renderer.setViewport(canvas.clientWidth-w-10,10,w,h);
      renderer.clear();renderer.render(scene,insetCamera);
    }finally{
      renderer.setScissorTest(false);renderer.setViewport(rect);
      if(entry.helper)entry.helper.visible=previous??true;
    }
  }
  const shotCamera=new THREE.PerspectiveCamera(45,1,.01,10000);
  let lastStatsRevision=-1;
  let previousTime = performance.now();
  let acc = 0;
  renderer.setAnimationLoop((time) => {
    if (disposed) return;
    const state = useLumen.getState();
    const frameStartTime=previousTime;
    const now = time;
    const dt = Math.max(0, Math.min(0.25, (time - previousTime) / 1000));
    previousTime = time;
    if (state.playing) {
      const {frameStart,frameEnd,fps} = state.doc.settings;
      acc += dt * state.speed * Math.max(1,fps);
      const advance = Math.floor(acc);
      if (advance) {
        acc -= advance;
        let frame = state.frame + advance;
        if (frame > frameEnd) {
          if (state.loopAnim) frame = frameStart + (frame - frameStart) % Math.max(1,frameEnd-frameStart+1);
          else {
            frame = frameEnd;
            state.patchUi({playing:false});
          }
        }
        state.setFrame(frame);
      }
    } else acc = 0;
    const moved = orbit.update();
    if (!dirty && !moved) return;
    activeMs+=Math.max(0,time-frameStartTime);
    frames++;
    if (activeMs > 500) {
      frameMs=activeMs/frames;
      fps = Math.round(10000/frameMs)/10;
      frames = 0;
      activeMs = 0;

    }
    const shot=state.timelineOpen && (state.preview||state.playing) && state.shot
      ? state.doc.objects.find(o=>o.id===state.shot&&o.kind==="camera") : undefined;
    const rig=shot&&entries.get(shot.id);
    if(shot&&rig){
      rig.group.getWorldPosition(shotCamera.position);
      rig.group.getWorldQuaternion(shotCamera.quaternion);
      shotCamera.aspect=persp.aspect;shotCamera.fov=shot.fov??45;shotCamera.updateProjectionMatrix();
      if(rig.helper)rig.helper.visible=false;
    }
    renderer.info.reset();
    const view=rig?shotCamera:camera;
    dimensions.update(state.workspace==="blueprint"?entries.get(state.activeId??"")?.mesh:undefined,view,state.blueprintUnit??1);
    if (state.shading === "rendered"){
      renderPass.camera=view;
      (bokeh as unknown as {camera:THREE.Camera}).camera=view;
      composer.render();
      renderPass.camera=camera;
      (bokeh as unknown as {camera:THREE.Camera}).camera=camera;
    } else renderer.render(scene, view);
    if(rig?.helper)rig.helper.visible=true;
    if(frames===0||lastStatsRevision!==state.revision){
      lastStatsRevision=state.revision;
      onStats({fps,ms:frameMs.toFixed(1),mb:estimatedMemory(),triangles:renderer.info.render.triangles,calls:renderer.info.render.calls});
    }
    drawInset(state);
    dirty = false;
  });

  function frameSelection() {
    const box = new THREE.Box3();
    const state = useLumen.getState();
    const ids = state.selectedIds.length ? state.selectedIds : [...entries.keys()];
    for (const id of ids) {
      const entry = entries.get(id);
      if (entry?.mesh.visible) box.expandByObject(entry.mesh);
    }
    if (box.isEmpty()) box.setFromCenterAndSize(new THREE.Vector3(), new THREE.Vector3(2, 2, 2));
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const dir = camera.position.clone().sub(orbit.target).normalize();
    if (!Number.isFinite(dir.x)) dir.set(1, 0.6, 1).normalize();
    const radius = Math.max(size.x, size.y, size.z, 0.5);
    if (camera === ortho) {
      const viewH = (ortho.top - ortho.bottom) / Math.max(0.001, ortho.zoom);
      ortho.zoom = THREE.MathUtils.clamp(viewH / (radius * 1.4), 0.05, 40);
      ortho.updateProjectionMatrix();
      camera.position.copy(center.clone().add(dir.multiplyScalar(Math.max(radius * 2, 4))));
    } else {
      const dist = radius / (2 * Math.tan((persp.fov * Math.PI) / 360)) * 1.35;
      camera.position.copy(center.clone().add(dir.multiplyScalar(Math.max(dist, 1.2))));
    }
    orbit.target.copy(center);
    orbit.update();
    dirty = true;
  }

  async function capturePNG(scale = 1, transparent = false) {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(2, Math.floor(rect.width * scale));
    const h = Math.max(2, Math.floor(rect.height * scale));
    if (w*h > 24000000 || Math.max(w,h)>renderer.capabilities.maxTextureSize) throw Error("Choose a smaller PNG scale.");
    const target = new THREE.WebGLRenderTarget(w, h, { colorSpace: THREE.SRGBColorSpace });
    const prev = renderer.getRenderTarget();
    const aspect = persp.aspect;
    if (camera === persp) {
      persp.aspect = w / h;
      persp.updateProjectionMatrix();
    }
    const buf = new Uint8Array(w * h * 4);
    const alpha = renderer.getClearAlpha();
    const oldGrid = grid.visible, oldCursor = cursor.visible;
    try {
      if (transparent) {
        renderer.setClearAlpha(0);
        grid.visible = cursor.visible = false;
      }
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
      renderer.readRenderTargetPixels(target, 0, 0, w, h, buf);
    } finally {
      grid.visible = oldGrid;
      cursor.visible = oldCursor;
      renderer.setClearAlpha(alpha);
      renderer.setRenderTarget(prev);
      if (camera === persp) {
        persp.aspect = aspect;
        persp.updateProjectionMatrix();
      }
      target.dispose();
    }
    const out = document.createElement("canvas");
    out.width = w;
    out.height = h;
    const ctx = out.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const src = (h - 1 - y) * w * 4;
      img.data.set(buf.subarray(src, src + w * 4), y * w * 4);
    }
    ctx.putImageData(img, 0, 0);
    const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
    if (!blob) return;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "lumen-render.png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    dirty = true;
  }

  function lookThroughActive() {
    const state = useLumen.getState();
    const cam = state.doc.objects.find((o) => o.id === state.activeId && o.kind === "camera")
      ?? state.doc.objects.find((o) => o.kind === "camera");
    if (!cam) return;
    viewObjectId = cam.id;
    if (orthoOn) {
      applyCameraMode(false);
      state.patchUi({ ortho: false });
    }
    camera.position.set(...cam.position);
    camera.lookAt(orbit.target);
    const euler = new THREE.Euler(...cam.rotation);
    camera.quaternion.setFromEuler(euler);
    if (camera === persp) {
      persp.fov = cam.fov ?? 42;
      persp.updateProjectionMatrix();
    }
    const dir = new THREE.Vector3();
    camera.getWorldDirection(dir);
    orbit.target.copy(camera.position.clone().add(dir.multiplyScalar(4)));
    dirty = true;
    state.setStatus("Looking through the camera. Drag with the middle mouse to adjust, then save the view if you want.");
  }

  function setView(axis: "front" | "back" | "left" | "right" | "top" | "bottom") {
    const dist = Math.max(3, camera.position.distanceTo(orbit.target));
    const dir: Record<typeof axis, [number, number, number]> = {
      front: [0, -0.15, 1],
      back: [0, -0.15, -1],
      left: [-1, -0.15, 0],
      right: [1, -0.15, 0],
      top: [0, 1, 0.001],
      bottom: [0, -1, 0.001],
    };
    const d = dir[axis];
    const n = new THREE.Vector3(...d).normalize();
    camera.up.set(0, 1, 0);
    camera.position.copy(orbit.target.clone().add(n.multiplyScalar(dist)));
    camera.lookAt(orbit.target);
    if (camera === ortho) fitOrtho();
    orbit.update();
    dirty = true;
    useLumen.getState().setStatus(`${axis[0].toUpperCase()}${axis.slice(1)} view.`);
  }

  return {
    resize,
    frameSelection,
    capturePNG,
    snapshotCanvas() { renderer.render(scene,camera); dirty=true; return canvas; },
    lookThroughActive,
    setView,
    dispose() {
      disposed = true;
      unsub();
      ro.disconnect();
      renderer.setAnimationLoop(null);
      guides.clear();
      grid.geometry.dispose();
      grid.material.dispose();
      dimensions.dispose();
      renderer.dispose();
      marquee.remove();
      lassoSvg.remove();
      skyMap?.dispose();
      pmrem.dispose();
      for (const target of environments.values()) target.dispose();
      bloom.dispose();bokeh.dispose();output.dispose();composer.dispose();
      for (const entry of entries.values()) disposeEntry(entry);
      for (const mat of materials.values()) mat.dispose();
      maskedClay.dispose();
      for (const tex of textures.values()) tex.dispose();
      transform.dispose();
      orbit.dispose();
    },
    get viewObjectId() { return viewObjectId; },
  };
}
