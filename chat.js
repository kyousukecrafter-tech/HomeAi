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
  const contents = [...history, { role: "user", parts: [{ text }] }];
  const system = `あなたは「${c.name}」。ユーザーを「${c.call}」と呼ぶ。性格と口調: ${c.style}。日本語で、短く2〜3文で話す。現在の日時: ${new Date().toLocaleString("ja-JP")}`;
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
    $("say").textContent = reply;
    $("text").value = "";
    history = [...contents, { role: "model", parts: [{ text: reply }] }].slice(-20);
    save("history", history);
  } catch (err) {
    $("say").textContent = "エラー: " + err.message;
  } finally {
    $("send").disabled = false;
  }
}
$("send").onclick = send;
$("text").onkeydown = (e) => e.key === "Enter" && !e.isComposing && send();
