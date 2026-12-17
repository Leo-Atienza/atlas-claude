// master.mjs — re-level a rendered lesson's sound to TARGET_LUFS, picture copied untouched.
//   node master.mjs <render.mp4> <out.mp4>
// The HyperFrames render does not keep the narration file's level (measured 2026-11-10, narration.wav at -14.4 LUFS:
// early renders came out at -11.6, -13.3 and -18.2), so the delivered MP4 is mastered after the render, not before.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loudnorm, TARGET_LUFS } from './voice.mjs';

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [input, output] = process.argv.slice(2);
  if (!input || !output || path.resolve(input) === path.resolve(output)) {
    console.error('usage: node master.mjs <render.mp4> <out.mp4>   (out must differ from the render)');
    process.exit(2);
  }
  try {
    const m = loudnorm(input, output, ['-map', '0:v', '-map', '0:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart']);
    console.log(JSON.stringify({ ok: true, output, measured_lufs: Number(m.input_i), target_lufs: TARGET_LUFS }));
  } catch (e) {
    console.error(`master.mjs: ${e.message}`);
    process.exit(1);
  }
}
