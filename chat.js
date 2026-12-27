const MODEL = "gemini-3.5-flash-lite"; // 使えなくなったらここを変える
const $ = (id) => document.getElementById(id);
const load = (k, d) => JSON.parse(localStorage.getItem(k)) ?? d;
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));

let history = load("history", []);

function settings() {
  const c = load("config", { key: "", name: "アシスタント", call: "ご主人", style: "明るくて親しみやすい、タメ口" });
  for (const [k, label] of [["key", "Gemini APIキー"], ["name", "キャラの名前"], ["call", "あなたの呼び方"], ["style", "性格・口調"]]) {
    const v = prompt(label, c[k]);
    if (v === null) return;
    c[k] = v.trim();
  }
  save("config", c);
  $("say").textContent = "設定したよ。話しかけてね";
}
$("set").onclick = settings;

async function send() {
  const text = $("text").value.trim();
  const c = load("config", null);
  if (!c?.key) return settings();
  if (!text || $("send").disabled) return;
  $("send").disabled = true;
  $("say").textContent = "考え中…";
  // 変換を確定させてから、すぐ入力欄を空にする
  $("text").blur();
  $("text").value = "";
  const contents = [...history, { role: "user", parts: [{ text }] }];
  const system = `あなたは「${c.name}」。ユーザーを「${c.call}」と呼ぶ。性格と口調: ${c.style}。日本語で、短く2〜3文で話す。返事の先頭に、今の感情を [happy] [angry] [sad] [surprised] [shy] [normal] のどれか1つで必ず付ける。返事の最後には、言葉と感情に合う体の動きを自分で考えて <motion>JSON配列</motion> で必ず付ける。各要素は {"t":秒(0より大きく8以下), 項目:角度(度)}。省いた項目は0(自然な立ち姿)。項目: nod(うなずく+) tilt(首かしげ) turn(顔の向き) bow(おじぎ+) twist(体ひねり) lUp,rUp(腕を横に上げる0〜140) lFront,rFront(腕を前に出す0〜80) lElbow,rElbow(ひじ曲げ0〜130)。要素は3〜8個で、毎回違う自然な動きにする。`+`現在の日時: ${new Date().toLocaleString("ja-JP")}`;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": c.key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(`${res.status} ${data.error?.message ?? ""}`);
    const reply = data.candidates?.[0]?.content?.parts?.filter((p) => !p.thought).map((p) => p.text ?? "").join("");
    if (!reply) throw new Error("返事が空だったよ");
    try {
      const json = reply.match(/<motion>([\s\S]*?)<\/motion>/)?.[1];
      if (json) window.playMotion(JSON.parse(json.replace(/```(json)?/g, "")));
    } catch {} // 動きが壊れていても会話は続ける
    const said = reply.replace(/<motion>[\s\S]*?(<\/motion>|$)/g, "").replace(/\[(happy|angry|sad|surprised|shy|normal)\]/g, "").trim();
    window.emotion = reply.match(/\[(happy|angry|sad|surprised|shy)\]/)?.[1];
    clearTimeout(window.faceTimer);
    window.faceTimer = setTimeout(() => (window.emotion = undefined), 8000);
    $("say").textContent = said;
    speak(said);
    history = [...contents, { role: "model", parts: [{ text: reply }] }].slice(-20);
    save("history", history);
  } catch (err) {
    $("say").textContent = "エラー: " + err.message;
    if (!$("text").value) $("text").value = text; // 打ち直さなくていいように戻す
  } finally {
    $("send").disabled = false;
  }
}
$("send").onclick = send;
$("text").onkeydown = (e) => e.key === "Enter" && !e.isComposing && send();

// 読み上げ(話している間だけ main.js が口を動かす)
function speak(text) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ja-JP";
  u.pitch = load("pitch", 1.2);
  u.rate = load("rate", 1.05);
  u.onstart = () => (window.talking = true);
  u.onend = u.onerror = () => (window.talking = false);
  speechSynthesis.speak(u);
}

// 開いて最初に画面をタッチしたら挨拶
$("c").addEventListener("pointerdown", () => {
  const h = new Date().getHours();
  const hello = h >= 5 && h < 11 ? "おはよう" : h >= 11 && h < 18 ? "こんにちは" : "こんばんは";
  const text = `${hello}、${load("config", {}).call ?? "ご主人"}`;
  $("say").textContent = text;
  speak(text);
}, { once: true });

// ×ボタン: 変換中の文字ごと消す
$("clear").onclick = () => {
  $("text").blur();
  $("text").value = "";
  setTimeout(() => $("text").focus(), 50);
};

// 声の高さ・速さのバー
const panel = document.createElement("details");
panel.style.cssText = "position:fixed;top:8px;left:8px;padding:8px 12px;border:1px solid #666;border-radius:12px;background:#000c;font-size:14px";
panel.innerHTML = "<summary>声</summary>";
for (const [key, label, def] of [["pitch", "高さ", 1.2], ["rate", "速さ", 1.05]]) {
  const row = document.createElement("label");
  row.style.cssText = "display:block;border:0;padding:6px 0";
  row.textContent = label + " ";
  const bar = Object.assign(document.createElement("input"), { type: "range", min: 0.5, max: 2, step: 0.05 });
  bar.value = load(key, def);
  bar.onchange = () => {
    save(key, Number(bar.value));
    speak("これくらいでどうかな？");
  };
  row.append(bar);
  panel.append(row);
}
document.body.append(panel);

// 音声認識(対応ブラウザだけマイクボタンを出す)
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Recognition) {
  const mic = Object.assign(document.createElement("button"), { textContent: "🎤" });
  $("bar").prepend(mic);
  const rec = new Recognition();
  rec.lang = "ja-JP";
  let listening = false;
  mic.onclick = () => {
    if (listening) return rec.stop();
    speechSynthesis.cancel();
    rec.start();
  };
  rec.onstart = () => {
    listening = true;
    mic.textContent = "●";
  };
  rec.onend = () => {
    listening = false;
    mic.textContent = "🎤";
  };
  rec.onresult = (e) => {
    $("text").value = e.results[0][0].transcript;
    send();
  };
  rec.onerror = (e) => ($("say").textContent = "マイクのエラー: " + e.error);
}
