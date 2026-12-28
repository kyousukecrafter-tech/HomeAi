import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Vector3, Color3, Color4, Quaternion, Matrix } from "@babylonjs/core/Maths/math";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import "@babylonjs/core/Materials/Textures/Loaders/tgaTextureLoader";
import "babylon-mmd/esm/Loader/pmxLoader";
import "babylon-mmd/esm/Loader/pmdLoader";
import "babylon-mmd/esm/Loader/mmdOutlineRenderer";
import { MmdStandardMaterialBuilder } from "babylon-mmd/esm/Loader/mmdStandardMaterialBuilder";
import { MmdRuntime } from "babylon-mmd/esm/Runtime/mmdRuntime";
import { GetMmdWasmInstance } from "babylon-mmd/esm/Runtime/Optimized/mmdWasmInstance";
import { MmdWasmInstanceTypeSPR } from "babylon-mmd/esm/Runtime/Optimized/InstanceType/singlePhysicsRelease";
import { MultiPhysicsRuntime } from "babylon-mmd/esm/Runtime/Optimized/Physics/Bind/Impl/multiPhysicsRuntime";
import { MmdBulletPhysics } from "babylon-mmd/esm/Runtime/Optimized/Physics/mmdBulletPhysics";
import { BlobReader, BlobWriter, ZipReader } from "@zip.js/zip.js";

const canvas = document.getElementById("c"), msg = document.getElementById("msg");
const engine = new Engine(canvas, true);
const scene = new Scene(engine);
scene.clearColor = new Color4(0, 0, 0, 1);
scene.ambientColor = new Color3(0.75, 0.75, 0.75);
const camera = new ArcRotateCamera("cam", -Math.PI / 2, Math.PI / 2, 30, new Vector3(0, 12, 0), scene);
camera.attachControl(canvas, true);
camera.lowerAlphaLimit = camera.upperAlphaLimit = -Math.PI / 2; // 横はカメラではなくモデルを回す
const light = new HemisphericLight("light", new Vector3(0, 1, -1), scene);
light.intensity = 1.0; // 明るさはここで調整
light.groundColor = new Color3(0.6, 0.6, 0.6);
// 髪や服の揺れ(物理演算)を準備してから MMD ランタイムを作る
let runtime;
const ready = GetMmdWasmInstance(new MmdWasmInstanceTypeSPR()).then((wasm) => {
  const physics = new MultiPhysicsRuntime(wasm);
  physics.setGravity(new Vector3(0, -98, 0));
  physics.register(scene);
  runtime = new MmdRuntime(scene, new MmdBulletPhysics(physics));
  runtime.register(scene);
});

let model, container, arms = [], bases = [];
let userSpin = 0, swing = 0, swingSpeed = 0, lastX = null;
window.nudge = (power) => (swingSpeed += power);

// 選んだZIPを端末内(IndexedDB)に記憶
const open = () => new Promise((ok, ng) => {
  const r = indexedDB.open("oshi", 1);
  r.onupgradeneeded = () => r.result.createObjectStore("s");
  r.onsuccess = () => ok(r.result);
  r.onerror = () => ng(r.error);
});
const db = async (mode, run) => {
  const d = await open();
  return new Promise((ok, ng) => {
    const t = d.transaction("s", mode);
    const q = run(t.objectStore("s"));
    t.oncomplete = () => ok(q.result);
    t.onerror = t.onabort = () => ng(t.error);
  });
};
const bone = (name) => model.runtimeBones.find((b) => b.name === name)?.linkedBone;

// 腕の初期角度を測って、下ろすのに必要な回転を求める
function measureArms() {
  return ["左", "右"].flatMap((side) => {
    const arm = bone(side + "腕"), elbow = bone(side + "ひじ");
    if (!arm || !elbow) return [];
    const v = new Vector3();
    for (let b = elbow; b && b !== arm; b = b.getParent()) v.addInPlace(b.position);
    const down = Math.atan2(-v.y, Math.abs(v.x));
    // ひじが前に曲がる回転軸
    const axis = Vector3.Cross(v.normalizeToNew(), new Vector3(0, 0, -1)).normalize();
    return [{ side, arm, elbow, axis, sign: Math.sign(v.x), angle: 1.27 - down }];
  });
}

async function load(zip) {
  try {
    msg.textContent = "読み込み中…";
    await ready;
    const reader = new ZipReader(new BlobReader(zip));
    const files = [];
    for (const entry of await reader.getEntries({ filenameEncoding: "shift_jis" })) {
      if (entry.directory) continue;
      const file = new File([await entry.getData(new BlobWriter())], entry.filename.split("/").pop());
      Object.defineProperty(file, "webkitRelativePath", { value: "m/" + entry.filename });
      files.push(file);
    }
    const pmx = files.find((f) => /\.(pmx|pmd)$/i.test(f.name));
    if (!pmx) throw new Error("ZIPにPMX/PMDがないよ");
    if (model) { runtime.destroyMmdModel(model); container.dispose(); model = null; }
    const path = pmx.webkitRelativePath;
    container = await LoadAssetContainerAsync(pmx, scene, {
      rootUrl: path.slice(0, path.lastIndexOf("/") + 1),
      pluginOptions: { mmdmodel: { referenceFiles: files, materialBuilder: new MmdStandardMaterialBuilder() } },
    });
    container.addAllToScene();
    model = runtime.createMmdModel(container.meshes[0]);
    arms = measureArms();
    bases = ["全ての親", "センター"].map((n) => bone(n)?.position.clone());
    msg.textContent = "";
    return true;
  } catch (err) {
    msg.textContent = "エラー: " + err.message;
    return false;
  }
}

document.getElementById("f").onchange = async (e) => {
  const zip = e.target.files[0];
  e.target.value = "";
  if (!zip || !(await load(zip))) return;
  try {
    await db("readwrite", (s) => s.put(zip, "zip"));
    navigator.storage?.persist?.();
  } catch {
    msg.textContent = "表示はできたけど、記憶に失敗したよ";
  }
};
db("readonly", (s) => s.get("zip")).then((zip) => zip && load(zip)).catch(() => {});

// 感情ごとの表情(モデルにないモーフは無視される)
const FACES = {
  happy: { "にこり": 0.8, "にやり": 0.6 },
  angry: { "怒り": 1, "∧": 0.4 },
  sad: { "困る": 1, "下": 0.3 },
  surprised: { "上": 1, "びっくり": 0.6 },
  shy: { "困る": 0.5, "照れ": 1 },
};
const MORPHS = [...new Set(Object.values(FACES).flatMap(Object.keys))];
const weights = {};

// AIが作った動き(キーフレーム)の再生。値は角度(度)で、安全な範囲に制限する
const RANGE = {
  nod: [-25, 35], tilt: [-25, 25], turn: [-45, 45], bow: [-10, 40], twist: [-30, 30],
  lUp: [0, 140], lFront: [-20, 80], lElbow: [0, 130], rUp: [0, 140], rFront: [-20, 80], rElbow: [0, 130],
  lWrist: [-50, 50], rWrist: [-50, 50], side: [-20, 20], spin: [-360, 360],
  crouch: [0, 30], jump: [0, 20], shift: [-20, 20],
};
let motion = null;
window.playMotion = (list) => {
  const keys = list
    .filter((k) => k && k.t > 0 && k.t <= 8)
    .sort((a, b) => a.t - b.t);
  if (keys.length) motion = { start: performance.now(), keys: [{ t: 0 }, ...keys, { t: keys.at(-1).t + 0.8 }] };
};
function pose(now) {
  const out = {};
  if (!motion) return (name) => 0;
  const t = (now - motion.start) / 1000;
  const i = motion.keys.findIndex((k) => k.t > t);
  if (i < 1) {
    motion = null;
    return (name) => 0;
  }
  const a = motion.keys[i - 1], b = motion.keys[i];
  let u = (t - a.t) / (b.t - a.t || 1);
  u = u * u * (3 - 2 * u);
  for (const [name, [min, max]] of Object.entries(RANGE)) {
    const clamp = (x) => Math.min(max, Math.max(min, Number(x) || 0));
    out[name] = ((clamp(a[name]) * (1 - u) + clamp(b[name]) * u) * Math.PI) / 180;
  }
  return (name) => out[name];
}

// まばたき・立ち姿・呼吸・表情
scene.onBeforeAnimationsObservable.add(() => {
  if (!model) return;
  const now = performance.now();
  const t = now % 4000;
  model.morph.setMorphWeight("まばたき", t < 200 ? Math.sin((t / 200) * Math.PI) : 0);
  model.morph.setMorphWeight("あ", window.talking ? Math.abs(Math.sin(now / 110)) * 0.6 : 0);
  for (const name of MORPHS) {
    const goal = FACES[window.emotion]?.[name] ?? 0;
    weights[name] = (weights[name] ?? 0) + (goal - (weights[name] ?? 0)) * 0.15;
    model.morph.setMorphWeight(name, weights[name]);
  }
  const sway = Math.sin(now / 1700), slow = Math.sin(now / 2900);
  const breath = Math.sin((now / 4000) * Math.PI * 2);
  const p = pose(now);
  for (const { side, arm, elbow, axis, sign, angle } of arms) {
    const k = side === "左" ? "l" : "r";
    const lower = Quaternion.RotationAxis(Vector3.Forward(), -sign * (angle - p(k + "Up") - breath * 0.015));
    arm.rotationQuaternion = Quaternion.RotationAxis(Vector3.Right(), p(k + "Front")).multiply(lower);
    elbow.rotationQuaternion = Quaternion.RotationAxis(axis, p(k + "Elbow"));
    const wrist = bone(side + "手首");
    if (wrist) wrist.rotationQuaternion = Quaternion.RotationAxis(Vector3.Forward(), -sign * p(k + "Wrist"));
  }
  // 回した勢いをばねで揺り戻す
  swingSpeed = (swingSpeed - swing * 0.08) * 0.9;
  swing += swingSpeed;
  const chest = bone("上半身"), head = bone("頭");
  const root = bone("全ての親"), center = bone("センター");
  const unit = (name) => p(name) * 5.73; // 度の値を移動量(値÷10)に戻す
  if (root && bases[0]) {
    root.position = bases[0].add(new Vector3(0, unit("jump"), 0));
    root.rotationQuaternion = Quaternion.RotationAxis(Vector3.Up(), p("spin") + userSpin);
  }
  // センターだけ下げると足IKでひざが曲がる
  if (center && bases[1]) center.position = bases[1].add(new Vector3(unit("shift"), -unit("crouch"), 0));
  if (chest) chest.rotationQuaternion = Quaternion.RotationYawPitchRoll(
    slow * 0.04 - p("twist"), breath * 0.018 - p("bow"), sway * 0.025 - p("side") + swing);
  if (head) head.rotationQuaternion = Quaternion.RotationYawPitchRoll(
    -slow * 0.05 - p("turn"), -breath * 0.012 - p("nod"), -sway * 0.04 - p("tilt") - swing * 0.6);
}, undefined, true);
// 30fps制限・画面OFF中は描画しない
engine.maxFPS = 30;
engine.runRenderLoop(() => {
  if (!document.hidden) scene.render();
});
addEventListener("resize", () => engine.resize());

// 触った場所を、画面上で一番近い骨から判定する
const PARTS = {
  頭: ["頭"], 顔: ["両目"], お腹: ["上半身"], だめ: ["上半身2", "下半身"],
  手: ["左手首", "右手首"], 腕: ["左ひじ", "右ひじ"], 足: ["左ひざ", "右ひざ", "左足首", "右足首"],
};
let down;
canvas.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
canvas.addEventListener("pointerup", (e) => {
  // 指を動かした時は回転操作なので無視
  if (!model || !down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 10) return;
  const rect = canvas.getBoundingClientRect();
  const view = camera.viewport.toGlobal(rect.width, rect.height);
  let best, min = rect.height * 0.1;
  for (const [part, names] of Object.entries(PARTS)) {
    for (const b of model.runtimeBones.filter((b) => names.includes(b.name))) {
      const m = b.worldMatrix;
      const p = Vector3.Project(new Vector3(m[12], m[13], m[14]), Matrix.Identity(), scene.getTransformMatrix(), view);
      const d = Math.hypot(p.x - (e.clientX - rect.left), p.y - (e.clientY - rect.top));
      if (d < min) (min = d), (best = part);
    }
  }
  if (best) window.onTouchPart?.(best);
});


// 横スワイプでモデルを回す(髪や服が振られる)
canvas.addEventListener("pointerdown", (e) => (lastX = e.isPrimary ? e.clientX : null));
canvas.addEventListener("pointermove", (e) => {
  if (lastX === null || !e.isPrimary) return;
  const dx = e.clientX - lastX;
  lastX = e.clientX;
  userSpin -= dx * 0.01;
  swingSpeed += Math.max(-0.02, Math.min(0.02, dx * 0.0006));
});
for (const type of ["pointerup", "pointercancel"]) canvas.addEventListener(type, () => (lastX = null));
