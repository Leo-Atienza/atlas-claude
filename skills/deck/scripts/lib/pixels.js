// Browser-side pixel helpers, run through page.evaluate (self-contained).
//
// textContrast: contrast of each text colour against the RENDERED backdrop
// (a screenshot taken with all text made transparent), so text on photos,
// gradients and cards is judged on what the audience sees. 10th-percentile
// ratio = the worst tenth of the pixels behind the words.
// Idea credit: slides_maker lint_deck (text-on-image contrast from render pixels).

export async function textContrast({ png, items }) {
  const img = new Image();
  img.src = `data:image/png;base64,${png}`;
  await img.decode();
  const cv = new OffscreenCanvas(img.width, img.height);
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const lum = (r, g, b) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return items.map(({ rect, color }) => {
    const x0 = Math.max(0, Math.floor(rect.x)), y0 = Math.max(0, Math.floor(rect.y));
    const w = Math.min(img.width - x0, Math.ceil(rect.w)), h = Math.min(img.height - y0, Math.ceil(rect.h));
    if (w < 1 || h < 1) return null;
    const data = ctx.getImageData(x0, y0, w, h).data;
    const step = Math.max(1, Math.floor(Math.sqrt((w * h) / 3000)));
    const ratios = [];
    for (let y = 0; y < h; y += step) {
      for (let x = 0; x < w; x += step) {
        const i = (y * w + x) * 4;
        const a = color[3];
        const fg = [0, 1, 2].map((k) => color[k] * a + data[i + k] * (1 - a));
        const l1 = lum(...fg), l2 = lum(data[i], data[i + 1], data[i + 2]);
        ratios.push((Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05));
      }
    }
    ratios.sort((p, q) => p - q);
    return { p10: +ratios[Math.floor(ratios.length * 0.1)].toFixed(2), min: +ratios[0].toFixed(2) };
  });
}

// imageDiff: share of pixels whose largest channel differs by more than `tol`,
// plus a review image (changed pixels in red over a faded copy of `a`).
export async function imageDiff({ a, b, tol = 48 }) {
  const load = async (png) => { const i = new Image(); i.src = `data:image/png;base64,${png}`; await i.decode(); return i; };
  const [ia, ib] = await Promise.all([load(a), load(b)]);
  const w = ia.width, h = ia.height;
  const read = (img) => {
    const c = new OffscreenCanvas(w, h);
    const x = c.getContext('2d', { willReadFrequently: true });
    x.drawImage(img, 0, 0, w, h);
    return x.getImageData(0, 0, w, h);
  };
  const da = read(ia), db = read(ib);
  const out = new ImageData(w, h);
  let changed = 0;
  for (let i = 0; i < da.data.length; i += 4) {
    const d = Math.max(Math.abs(da.data[i] - db.data[i]), Math.abs(da.data[i + 1] - db.data[i + 1]), Math.abs(da.data[i + 2] - db.data[i + 2]));
    if (d > tol) { changed++; out.data.set([230, 30, 30, 255], i); }
    else { const g = (da.data[i] + da.data[i + 1] + da.data[i + 2]) / 3; out.data.set([g, g, g, 70], i); }
  }
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d').putImageData(out, 0, 0);
  const blob = await c.convertToBlob({ type: 'image/png' });
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return { changed: +((changed / (w * h)) * 100).toFixed(2), png: btoa(bin) };
}
