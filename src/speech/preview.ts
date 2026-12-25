import { loadConfig } from "../core/config.js";
import { createKokoroSpeechOutput } from "./kokoro.js";

try {
  const config = loadConfig();
  const speech = createKokoroSpeechOutput({
    modelPath: config.kokoroModelPath,
    voice: config.kokoroVoice,
  });
  await speech.speak(
    `Hello. This is a preview of the ${config.kokoroVoice} voice.`,
  );
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`Voice preview failed: ${message}`);
  process.exitCode = 1;
}
