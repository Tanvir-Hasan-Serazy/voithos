export function buildDirectShowCaptureArgs(
  micDevice: string,
  wavPath: string,
): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "dshow",
    "-i",
    `audio=${micDevice}`,
    "-ar",
    "16000",
    "-ac",
    "1",
    "-c:a",
    "pcm_s16le",
    wavPath,
  ];
}
