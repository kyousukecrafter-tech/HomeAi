import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Vector3, Color3, Color4 } from "@babylonjs/core/Maths/math";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import "@babylonjs/core/Materials/Textures/Loaders/tgaTextureLoader";
import "babylon-mmd/esm/Loader/pmxLoader";
import "babylon-mmd/esm/Loader/pmdLoader";
import "babylon-mmd/esm/Loader/mmdOutlineRenderer";
import { MmdStandardMaterialBuilder } from "babylon-mmd/esm/Loader/mmdStandardMaterialBuilder";
import { MmdRuntime } from "babylon-mmd/esm/Runtime/mmdRuntime";
import { BlobReader, BlobWriter, ZipReader } from "@zip.js/zip.js";

const canvas = document.getElementById("c"), msg = document.getElementById("msg");
const engine = new Engine(canvas, true);
const scene = new Scene(engine);
scene.clearColor = new Color4(0, 0, 0, 1);
scene.ambientColor = new Color3(0.5, 0.5, 0.5);
const camera = new ArcRotateCamera("cam", -Math.PI / 2, Math.PI / 2, 30, new Vector3(0, 12, 0), scene);
camera.attachControl(canvas, true);
new HemisphericLight("light", new Vector3(0, 1, -1), scene).intensity = 0.7;
const runtime = new MmdRuntime(scene);
runtime.register(scene);

let model, container, last = 0;
document.getElementById("f").onchange = async (e) => {
  try {
    msg.textContent = "読み込み中…";
    const reader = new ZipReader(new BlobReader(e.target.files[0]));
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
    msg.textContent = "";
  } catch (err) {
    msg.textContent = "エラー: " + err.message;
  }
};

// まばたき(4秒ごと)
scene.onBeforeRenderObservable.add(() => {
  const t = performance.now() % 4000;
  model?.morph.setMorphWeight("まばたき", t < 200 ? Math.sin((t / 200) * Math.PI) : 0);
});
// 30fps制限・画面OFF中は描画しない
engine.runRenderLoop(() => {
  const now = performance.now();
  if (document.hidden || now - last < 32) return;
  last = now;
  scene.render();
});
addEventListener("resize", () => engine.resize());
