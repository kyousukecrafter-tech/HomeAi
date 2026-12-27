// APK内のWebViewには読み上げ機能が無いので、Androidの読み上げにつなぐ
import { Capacitor, registerPlugin } from "@capacitor/core";
import { TextToSpeech } from "@capacitor-community/text-to-speech";

if (Capacitor.isNativePlatform()) {
  window.voicevox = registerPlugin("Voicevox");
  window.SpeechSynthesisUtterance = class {
    constructor(text) { this.text = text; }
  };
  let turn = 0;
  Object.defineProperty(window, "speechSynthesis", {
    configurable: true,
    value: {
      cancel() { turn++; TextToSpeech.stop(); window.talking = false; },
      speak(u) {
        const mine = turn;
        u.onstart?.();
        TextToSpeech.speak({ text: u.text, lang: u.lang, pitch: u.pitch, rate: u.rate, queueStrategy: 1 })
          .then(() => mine === turn && u.onend?.())
          .catch(() => u.onerror?.());
      },
    },
  });
}
