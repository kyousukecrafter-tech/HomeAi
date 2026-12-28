const MODEL = "gemini-3.5-flash-lite";
const TTS_MODEL = "gemini-3.8-flash-lite-tts";
const $ = (id) => document.getElementById(id);
const load = (k, d) => JSON.parse(localStorage.getItem(k)) ?? d;
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
let history = load("history2", []);

function settings() {
  const c = load("config", { key: "", name: "アシスタント", call: "ご主人", style: "明るくて親しみやすい、タメ口" });
  for (const [k, label] of [["key", "Gemini APIキー"], ["name", "キャラの名前"], ["call", "あなたの呼び方"], ["style", "性格・口調"]]) {
    const v = prompt(label, c[k]);
    if (v === null) return;
    c[k] = v.trim();
  }
  save("config", c);
}
$("set").onclick = settings;

async function api(model, body) {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": load("config", {}).key },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${res.status} ${data.error?.message ?? ""}`);
  return data.candidates?.[0]?.content?.parts?.filter((p) => !p.thought) ?? [];
}

const AXES = ["nod", "tilt", "turn", "bow", "twist", "lUp", "lFront", "lElbow", "rUp", "rFront", "rElbow", "lWrist", "rWrist", "side", "spin", "crouch", "jump", "shift"];
const schema = {
  type: "OBJECT",
  required: ["reply", "emotion", "motion", "affection"],
  properties: {
    reply: { type: "STRING" },
    affection: { type: "INTEGER" },
    emotion: { type: "STRING", enum: ["happy", "angry", "sad", "surprised", "shy", "normal"] },
    motion: {
      type: "ARRAY", minItems: 3, maxItems: 12,
      items: {
        type: "OBJECT", required: ["t"],
        properties: Object.fromEntries(["t", ...AXES].map((k) => [k, { type: "NUMBER" }])),
      },
    },
  },
};

// AIの動きが無い・小さい時に使う、感情ごとの基本の動き
const PRESETS = {
  happy: [{ t: 0.4, tilt: 18, lElbow: 60, rElbow: 60, lFront: 25, rFront: 25 }, { t: 1, nod: 18, tilt: -10 }, { t: 1.8, tilt: 12 }],
  angry: [{ t: 0.4, bow: 12, turn: 25, lElbow: 90, rElbow: 90, lUp: 25, rUp: 25 }, { t: 1.4, turn: 30, nod: -12, lElbow: 90, rElbow: 90, lUp: 25, rUp: 25 }],
  sad: [{ t: 0.8, nod: 28, bow: 15, tilt: 10 }, { t: 2.2, nod: 22, bow: 10, turn: 15 }],
  surprised: [{ t: 0.25, nod: -18, bow: -10, lUp: 45, rUp: 45, lElbow: 70, rElbow: 70 }, { t: 1.4, nod: -8, lUp: 30, rUp: 30, lElbow: 50, rElbow: 50 }],
  shy: [{ t: 0.6, turn: 30, nod: 18, rFront: 45, rElbow: 120 }, { t: 2, turn: 22, tilt: 15, rFront: 45, rElbow: 120 }],
  normal: [{ t: 0.4, nod: 18 }, { t: 0.8, nod: 0, tilt: 10 }, { t: 1.6, tilt: 12, rFront: 20, rElbow: 50 }],
};
// 言葉で頼まれる定番の動き
const GESTURES = [
  [/手.?振|バイバイ/, [{ t: 0.5, rUp: 130, rElbow: 40 }, { t: 0.9, rUp: 130, rElbow: 100, rWrist: 30 }, { t: 1.3, rUp: 130, rElbow: 40, rWrist: -30 }, { t: 1.7, rUp: 130, rElbow: 100, rWrist: 30 }, { t: 2.2, rUp: 130, rElbow: 60 }]],
  [/おじぎ|お辞儀/, [{ t: 0.9, bow: 40, nod: 20 }, { t: 2, bow: 40, nod: 20 }]],
  [/ジャンプ|跳/, [{ t: 0.3, crouch: 22 }, { t: 0.55, jump: 18, lUp: 60, rUp: 60 }, { t: 0.85, crouch: 18 }, { t: 1.2 }]],
  [/回っ|まわっ|ターン/, [{ t: 1.6, spin: 360, lUp: 50, rUp: 50 }, { t: 1.61, spin: 0, lUp: 50, rUp: 50 }]],
  [/ダンス|踊/, [1, 2, 3, 4, 5, 6, 7].map((i) => ({ t: i * 0.5, shift: i % 2 ? 12 : -12, side: i % 2 ? -12 : 12, crouch: i % 2 ? 10 : 0, lUp: i % 2 ? 110 : 30, rUp: i % 2 ? 30 : 110, lElbow: 70, rElbow: 70 }))],
  [/しゃが|座/, [{ t: 0.8, crouch: 30, bow: 12 }, { t: 2.8, crouch: 30, bow: 12 }]],
];
// 何もしていない時のしぐさ
const IDLE = [
  [{ t: 1, turn: 35, tilt: 8 }, { t: 2.5, turn: 35 }, { t: 3.8, turn: -30 }, { t: 5, turn: -30 }],
  [{ t: 1.2, lUp: 130, rUp: 130, lElbow: 30, rElbow: 30, bow: -10, nod: -15 }, { t: 2.8, lUp: 140, rUp: 140, bow: -10 }],
  [{ t: 1, shift: 14, side: -8, tilt: 14 }, { t: 3, shift: 14, side: -8, tilt: 14 }],
  [{ t: 0.8, rFront: 40, rElbow: 125, tilt: 16, turn: 12 }, { t: 3, rFront: 40, rElbow: 125, tilt: 16 }],
];
setInterval(() => {
  if (!window.talking && !document.hidden && !$("send").disabled)
    window.playMotion?.(IDLE[Math.floor(Math.random() * IDLE.length)]);
}, 18000);

function act(emotion, motion = [], text = "") {
  const gesture = GESTURES.find(([re]) => re.test(text));
  if (gesture) return window.playMotion?.(gesture[1]), "定番の動き";
  const big = motion.some((k) => Object.entries(k).some(([n, v]) => n !== "t" && Math.abs(v) >= 15));
  window.playMotion?.(big ? motion : PRESETS[emotion] ?? PRESETS.normal);
  return big ? "AIの動き" : "基本の動き";
}

const rules = `affection: 今の発言で好感度がどれだけ変わるか。-3〜3の整数。
話し方: 声で雑談している自然な話し言葉。最初に短い相づちや反応を入れ、基本は1〜2文。説明口調、箇条書き、絵文字、記号は使わない。毎回は質問しない。同じ言い回しを繰り返さない。
motion: 言葉と感情に合う体の動きをはっきり大きめに作る。t は秒(0より大きく8以下)、他は角度(度)で省略は0。nod(うなずく+) tilt(首かしげ) turn(顔の向き) bow(おじぎ+) twist(体ひねり) lUp,rUp(腕を横に上げる0〜140) lFront,rFront(腕を前に出す0〜80) lElbow,rElbow(ひじ曲げ0〜130) lWrist,rWrist(手首-50〜50) side(上体を横に傾ける) spin(全身の回転、1回転は360) crouch(しゃがむ0〜30) jump(跳ぶ0〜20) shift(左右に移動-20〜20)。`;

async function send(event) {
  const auto = typeof event === "string"; // 触る・回すなどの出来事
  const text = auto ? event : $("text").value.trim();
  const c = load("config", null);
  if (!c?.key) return auto ? false : settings();
  if (!text || $("send").disabled) return;
  unlock();
  $("send").disabled = true;
  $("say").textContent = "…";
  if (!auto) $("text").blur(), ($("text").value = "");
  const contents = [...history, { role: "user", parts: [{ text }] }];
  const system = `あなたは「${c.name}」。ユーザーを「${c.call}」と呼ぶ。性格と口調: ${c.style}。好感度は100点中${love}(低いとよそよそしく、高いと親しげに)。現在の日時: ${new Date().toLocaleString("ja-JP")}\n${rules}`;
  try {
    const parts = await api(MODEL, {
      systemInstruction: { parts: [{ text: system }] },
      contents,
      generationConfig: { responseMimeType: "application/json", responseSchema: schema },
    });
    const out = JSON.parse(parts.map((p) => p.text ?? "").join(""));
    history = [...contents, { role: "model", parts: [{ text: out.reply }] }].slice(-20);
    save("history2", history);
    setLove(love + Math.max(-3, Math.min(3, out.affection || 0)));
    await speak(out.reply, out.emotion); // 声の準備ができてから表情と動きを始める
    window.emotion = out.emotion;
    clearTimeout(window.faceTimer);
    window.faceTimer = setTimeout(() => (window.emotion = undefined), 8000);
    act(out.emotion, out.motion, text); // 声のエラー表示を上書きしない
    $("say").textContent = out.reply;
  } catch (err) {
    $("say").textContent = "エラー: " + err.message;
    if (!auto && !$("text").value) $("text").value = text;
    return false;
  } finally {
    $("send").disabled = false;
  }
}
$("send").onclick = send;
$("text").onkeydown = (e) => e.key === "Enter" && !e.isComposing && send();
$("clear").onclick = () => {
  $("text").blur();
  $("text").value = "";
  setTimeout(() => $("text").focus(), 50);
};

// ---- 声 ----
let audio, source, ttsBlocked = 0;
function unlock() {
  audio ??= new AudioContext();
  audio.resume();
}
function stopVoice() {
  speechSynthesis.cancel();
  if (source) source.onended = null, source.stop(), (source = null);
  window.talking = false;
}
async function play(bytes) {
  unlock();
  let buffer;
  if (String.fromCharCode(...bytes.slice(0, 4)) === "RIFF") buffer = await audio.decodeAudioData(bytes.buffer);
  else {
    const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
    buffer = audio.createBuffer(1, pcm.length, 24000);
    buffer.getChannelData(0).set(Float32Array.from(pcm, (v) => v / 32768));
  }
  source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  source.onended = () => (window.talking = false);
  window.talking = true;
  source.start();
}
// VOICEVOXの声とスタイル番号(感情で切り替え)
const VV = {
  "中部つるぎ": { normal: 94, angry: 95, shy: 97, sad: 97 },
  "ずんだもん": { normal: 3, happy: 1, angry: 7 },
  "四国めたん": { normal: 2, happy: 0, angry: 6 },
  "春日部つむぎ": { normal: 8 },
  "雨晴はう": { normal: 10 },
};
const STYLES = { happy: "嬉しそうに弾んで", angry: "少し怒って", sad: "しんみりと", surprised: "驚いて", shy: "照れながら", normal: "自然に" };

async function speak(text, emotion = "normal") {
  stopVoice();
  $("msg").textContent = "";
  const voice = load("voice2", window.voicevox ? "中部つるぎ" : "端末の声");
  if (VV[voice] && window.voicevox) {
    try {
      const style = VV[voice][emotion] ?? VV[voice].normal;
      const wav = await synth(text, style);
      await play(Uint8Array.from(atob(wav), (x) => x.charCodeAt(0)));
      $("msg").textContent = `声: VOICEVOX:${voice}`;
      return;
    } catch (err) {
      $("msg").textContent = "VOICEVOXエラー: " + String(err.message ?? err).slice(0, 150);
    }
  }
  if (voice !== "端末の声" && !VV[voice] && load("config", {}).key && Date.now() > ttsBlocked) {
    try {
      const parts = await api(TTS_MODEL, {
        contents: [{ role: "user", parts: [{ text, speechMetadata: { style: `友達との会話のように抑揚をつけて、${STYLES[emotion]}` } }] }],
        generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } } } },
      });
      const bytes = Uint8Array.from(atob(parts.find((p) => p.inlineData).inlineData.data), (x) => x.charCodeAt(0));
      await play(bytes);
      return;
    } catch (err) {
      if (err.message.startsWith("429")) ttsBlocked = Date.now() + 10 * 60 * 1000; // 制限中は10分間呼ばない
      $("msg").textContent = "端末の声で代用中: " + err.message.slice(0, 80);
    }
  }
  // 端末の声: 文ごとに区切って抑揚をつける
  const pitch = load("pitch", 1.2) + ({ happy: 0.15, surprised: 0.25, sad: -0.2, angry: -0.1 }[emotion] ?? 0);
  text.match(/[^。！？!?…]+[。！？!?…]*/g)?.forEach((s, i) => {
    const u = new SpeechSynthesisUtterance(s);
    u.lang = "ja-JP";
    u.pitch = pitch + (/[？?]/.test(s) ? 0.1 : i % 2 ? -0.05 : 0);
    u.rate = load("rate", 1.05);
    u.onstart = () => (window.talking = true);
    u.onend = u.onerror = () => (window.talking = false);
    speechSynthesis.speak(u);
  });
}

const panel = document.createElement("details");
panel.style.cssText = "position:fixed;top:8px;left:8px;padding:8px 12px;border:1px solid #666;border-radius:12px;background:#000c;font-size:14px";
panel.innerHTML = "<summary>声</summary>";
const select = document.createElement("select");
for (const v of ["Kore", "Puck", "Zephyr", "Leda", "Aoede", "Charon", "端末の声", ...(window.voicevox ? Object.keys(VV) : [])]) select.add(new Option(v));
select.value = load("voice2", window.voicevox ? "中部つるぎ" : "端末の声");
select.onchange = () => (save("voice2", select.value), unlock(), speak("これくらいでどうかな？"));
panel.append(select);
if (window.voicevox) panel.append(` VOICEVOX:${Object.keys(VV).join("・")}`);
for (const [key, label, def] of [["pitch", "端末の高さ", 1.2], ["rate", "端末の速さ", 1.05]]) {
  const row = document.createElement("label");
  row.style.cssText = "display:block;border:0;padding:6px 0";
  const bar = Object.assign(document.createElement("input"), { type: "range", min: 0.5, max: 2, step: 0.05 });
  bar.value = load(key, def);
  bar.onchange = () => save(key, Number(bar.value));
  row.append(label + " ", bar);
  panel.append(row);
}
// AIを使わずに動きだけ確認するボタン
const test = Object.assign(document.createElement("button"), { textContent: "動きテスト" });
test.onclick = () => window.playMotion?.([
  { t: 0.6, rUp: 130, rElbow: 40, tilt: 15 }, { t: 1.1, rUp: 130, rElbow: 100 },
  { t: 1.6, rUp: 130, rElbow: 40 }, { t: 2.1, rUp: 130, rElbow: 100, nod: 20 }, { t: 3, bow: 30 },
]);
panel.append(test);
document.body.append(panel);

// ---- 音声認識 ----
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Recognition) {
  const mic = Object.assign(document.createElement("button"), { textContent: "🎤" });
  $("bar").prepend(mic);
  const rec = new Recognition();
  rec.lang = "ja-JP";
  let listening = false;
  mic.onclick = () => {
    if (listening) return rec.stop();
    unlock();
    stopVoice();
    rec.start();
  };
  rec.onstart = () => ((listening = true), (mic.textContent = "●"));
  rec.onend = () => ((listening = false), (mic.textContent = "🎤"));
  rec.onresult = (e) => ($("text").value = e.results[0][0].transcript, send());
  rec.onerror = (e) => ($("say").textContent = "マイクのエラー: " + e.error);
}

// 開いたら挨拶
setTimeout(() => {
  const h = new Date().getHours();
  const hello = h >= 5 && h < 11 ? "おはよう" : h >= 11 && h < 18 ? "こんにちは" : "こんばんは";
  $("say").textContent = `${hello}、${load("config", {}).call ?? "ご主人"}`;
  if (window.voicevox) speak($("say").textContent);
  act("happy");
}, 4000);

// ---- 好感度 ----
let love = load("love", 20);
const gauge = document.createElement("div");
gauge.style.cssText = "position:fixed;top:48px;right:8px;font-size:13px;text-align:right;pointer-events:none";
document.body.append(gauge);
function setLove(value) {
  const before = tier();
  love = Math.max(0, Math.min(100, value));
  save("love", love);
  gauge.innerHTML = `♥ ${love}<br><meter min="0" max="100" value="${love}" style="width:80px"></meter>`;
  if (tier() !== before) prepare();
}
function tier() {
  return love >= 70 ? 2 : love >= 35 ? 1 : 0;
}

// ---- 声の作り置き(触った時にすぐ返すため) ----
const cache = new Map();
function synth(text, style) {
  const key = style + text;
  if (!cache.has(key)) {
    const job = window.voicevox.tts({ text, style }).then((r) => r.wav);
    job.catch(() => cache.delete(key));
    cache.set(key, job);
    if (cache.size > 80) cache.delete(cache.keys().next().value);
  }
  return cache.get(key);
}

// ---- 触った場所への反応。好感度の段階ごと(低・中・高) ----
const TOUCH = {
  頭: ["shy", ["ちょっと、急になに？", "髪が乱れるんだけど", "勝手に触らないで", "子ども扱いしてる？", "……何のつもり？"], ["ん、なでるの上手だね", "えへへ、悪くないかも", "どうしたの、急に", "髪、変じゃないかな", "少しだけなら許す"], ["もっとなでて？", "その手、すごく落ち着く", "今日も頑張ったから、ご褒美ね", "やめないで、もう少し", "ずっとこうしてたいな"]],
  顔: ["surprised", ["近いってば", "顔はやめて", "なにかついてるの？", "じろじろ見ないで", "いきなりは驚くよ"], ["わっ、ほっぺ？", "じっと見られると照れる", "むにむにしないで", "そんなに気になる？", "びっくりした、もう"], ["ふふ、あったかい手", "そんなに見つめたいの？", "ほっぺ、好きなの？", "目、そらしちゃだめだよ", "こんな顔、他の人には見せないから"]],
  手: ["happy", ["なに、握手？", "手がどうかした？", "まだそんな仲じゃないでしょ", "用件は？", "手、洗った？"], ["手、つなぐ？", "はい、握手", "手、大きいね", "指相撲でもする？", "冷えてない？大丈夫？"], ["離さないでね", "この手、好きだな", "このまま、つないでていい？", "約束、指切りしよ", "握ってると安心する"]],
  腕: ["normal", ["用があるなら言って", "つつかないで", "なに？忙しいんだけど", "呼び方、他にあるでしょ", "気が散るよ"], ["呼んだ？", "ん、どうしたの？", "つんつんしないの", "何か手伝う？", "退屈してるの？"], ["かまってほしいの？", "ちゃんとここにいるよ", "腕、組んでもいい？", "寂しくなっちゃった？", "いつでも呼んでね"]],
  お腹: ["surprised", ["ひゃっ、やめてよ", "くすぐったいってば", "失礼じゃない？", "いきなりつつかないで", "次やったら怒るよ"], ["あはは、くすぐったい", "お腹すいたの？", "そこ弱いんだって", "こら、笑っちゃうでしょ", "ご飯の話する？"], ["もう、いたずらっ子だね", "くすぐり返しちゃうよ", "ふふ、降参、降参", "甘えたい気分なの？", "一緒に何か食べよっか"]],
  足: ["normal", ["足元に何か用？", "蹴っちゃうかもよ", "下ばかり見ないで", "踏まれたいの？", "歩きにくいんだけど"], ["どうかした？", "立ちっぱなしでも平気だよ", "靴、似合ってるかな", "つまずかないでね", "ちょっと座ろうかな"], ["一緒にお散歩したいな", "疲れたら隣に座るね", "どこまでもついていくよ", "今度、遠くに出かけようよ", "膝、貸してあげようか？冗談だよ"]],
  だめ: ["angry", ["触らないで", "本気で怒るよ", "最低だよ、それ", "距離を考えて", "次はないからね"], ["こら、そこはだめ", "怒るよ？", "だめなものはだめ", "そういうの、よくないよ", "手を引っ込めて"], ["もう、だめだってば", "そういうのはなし", "いくら仲良しでも、そこはだめ", "困らせないで", "ちゃんと大事にしてね"]],
};
async function prepare() {
  const vv = VV[load("voice2", "中部つるぎ")];
  if (!window.voicevox || !vv) return;
  for (const [emotion, ...tiers] of Object.values(TOUCH))
    for (const line of tiers[tier()]) await synth(line, vv[emotion] ?? vv.normal).catch(() => {});
}
let lastLine = "";
window.onTouchPart = (part) => {
  const [emotion, ...tiers] = TOUCH[part];
  const lines = tiers[tier()];
  const rest = lines.filter((l) => l !== lastLine); // 同じセリフを続けない
  const line = (lastLine = rest[Math.floor(Math.random() * rest.length)]);
  unlock();
  window.nudge?.(0.02); // 触られた勢いで体と髪を揺らす
  $("say").textContent = line;
  speak(line, emotion);
  window.emotion = emotion;
  clearTimeout(window.faceTimer);
  window.faceTimer = setTimeout(() => (window.emotion = undefined), 4000);
  act(emotion);
};
setLove(love);
setTimeout(prepare, 8000);
