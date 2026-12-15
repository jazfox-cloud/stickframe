// Font registration for @napi-rs/canvas. Handwriting fonts are OFL-licensed
// (Google Fonts) and bundled in assets/fonts; Noto Sans from system fonts.
import { GlobalFonts } from '@napi-rs/canvas';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let done = false;

export function registerFonts() {
  if (done) return;
  const reg = (p, family) => {
    try { GlobalFonts.registerFromPath(p, family); }
    catch (e) { console.warn(`font register failed: ${family} (${p}): ${e.message}`); }
  };
  reg(path.join(root, 'assets/fonts/PatrickHand-Regular.ttf'), 'PatrickHand');
  reg(path.join(root, 'assets/fonts/Caveat-Bold.ttf'), 'Caveat');
  reg('/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf', 'NotoSansBold');
  reg('/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf', 'NotoSans');
  done = true;
}
