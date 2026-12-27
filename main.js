import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Vector3, Color3, Color4, Quaternion } from "@babylonjs/core/Maths/math";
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

let model, container, arms = [];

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
    return [{ arm, sign: Math.sign(v.x), angle: 1.27 - down }];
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
  for (const { arm, sign, angle } of arms) {
    arm.rotationQuaternion = Quaternion.RotationAxis(Vector3.Forward(), -sign * (angle - breath * 0.015));
  }
  const chest = bone("上半身"), head = bone("頭");
  if (chest) chest.rotationQuaternion = Quaternion.RotationYawPitchRoll(slow * 0.04, breath * 0.018, sway * 0.025);
  if (head) head.rotationQuaternion = Quaternion.RotationYawPitchRoll(-slow * 0.05, -breath * 0.012, -sway * 0.04);
}, undefined, true);
// 30fps制限・画面OFF中は描画しない
engine.maxFPS = 30;
engine.runRenderLoop(() => {
  if (!document.hidden) scene.render();
});
addEventListener("resize", () => engine.resize());
