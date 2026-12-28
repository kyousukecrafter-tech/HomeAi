package com.kyousuke.homeai;

import android.util.Base64;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.util.concurrent.*;
import jp.hiroshiba.voicevoxcore.blocking.*;

@CapacitorPlugin(name = "Voicevox")
public class VoicevoxPlugin extends Plugin {
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private Synthesizer synth;

    @PluginMethod
    public void tts(PluginCall call) {
        worker.execute(() -> {
            try {
                if (synth == null) init();
                byte[] wav = synth.tts(call.getString("text"), call.getInt("style", 94)).perform();
                call.resolve(new JSObject().put("wav", Base64.encodeToString(wav, Base64.NO_WRAP)));
            } catch (Throwable e) {
                call.reject(String.valueOf(e));
            }
        });
    }

    // 最初の1回だけ、辞書と音声モデルを展開して読み込む
    private void init() throws Exception {
        File dir = new File(getContext().getFilesDir(), "voicevox");
        copy("voicevox", dir);
        Synthesizer s = Synthesizer.builder(Onnxruntime.loadOnce().perform(),
                new OpenJtalk(new File(dir, "dict").getAbsolutePath())).build();
        for (String name : new String[] {"0.vvm", "18.vvm"}) {
            try (VoiceModelFile model = new VoiceModelFile(new File(dir, name).getAbsolutePath())) {
                s.loadVoiceModel(model).perform();
            }
        }
        synth = s;
    }

    private void copy(String asset, File out) throws IOException {
        String[] children = getContext().getAssets().list(asset);
        if (children.length > 0) {
            out.mkdirs();
            for (String c : children) copy(asset + "/" + c, new File(out, c));
            return;
        }
        try (InputStream in = getContext().getAssets().open(asset); OutputStream o = new FileOutputStream(out)) {
            byte[] buf = new byte[65536];
            for (int n; (n = in.read(buf)) > 0; ) o.write(buf, 0, n);
        }
    }
}
