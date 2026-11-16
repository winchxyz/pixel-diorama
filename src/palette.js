// Learns a small colour palette from rendered frames.
//
// Frames are RGBA byte arrays. Pixels are first pooled into 15-bit bins, then
// clustered with weighted k-means. Rare colours get more weight than their
// pixel count deserves, so small accents survive.

const WR = 2, WG = 4, WB = 3;

function dist(a, b) {
  const dr = a[0] - b[0], dg = a[1] - b[1], db = a[2] - b[2];
  return WR * dr * dr + WG * dg * dg + WB * db * db;
}

export function learnPalette(frames, count) {
  const cnt = new Float64Array(32768);
  const sr = new Float64Array(32768), sg = new Float64Array(32768), sb = new Float64Array(32768);
  for (const px of frames) {
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 128) continue;
      const r = px[i], g = px[i + 1], b = px[i + 2];
      const k = ((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3);
      cnt[k]++; sr[k] += r; sg[k] += g; sb[k] += b;
    }
  }
  const pts = [];
  for (let k = 0; k < 32768; k++) {
    if (!cnt[k]) continue;
    pts.push({ c: [sr[k] / cnt[k], sg[k] / cnt[k], sb[k] / cnt[k]], w: Math.pow(cnt[k], 0.5) });
  }
  if (!pts.length) return [];
  const luma = (c) => 0.3 * c[0] + 0.59 * c[1] + 0.11 * c[2];
  if (pts.length <= count) return pts.map((p) => p.c.map(Math.round)).sort((a, b) => luma(a) - luma(b));

  // farthest-point start: the heaviest bin first, then whatever is least covered
  let first = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i].w > pts[first].w) first = i;
  const centers = [pts[first].c.slice()];
  const near = new Float64Array(pts.length).fill(Infinity);
  while (centers.length < count) {
    const last = centers[centers.length - 1];
    let best = 0, bestV = -1;
    for (let i = 0; i < pts.length; i++) {
      const d = dist(pts[i].c, last);
      if (d < near[i]) near[i] = d;
      const v = near[i] * Math.pow(pts[i].w, 0.35);
      if (v > bestV) { bestV = v; best = i; }
    }
    centers.push(pts[best].c.slice());
  }

  const owner = new Int32Array(pts.length);
  for (let it = 0; it < 14; it++) {
    const acc = centers.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < pts.length; i++) {
      let b = 0, bd = Infinity;
      for (let j = 0; j < centers.length; j++) {
        const d = dist(pts[i].c, centers[j]);
        if (d < bd) { bd = d; b = j; }
      }
      owner[i] = b;
      const a = acc[b], w = pts[i].w;
      a[0] += pts[i].c[0] * w; a[1] += pts[i].c[1] * w; a[2] += pts[i].c[2] * w; a[3] += w;
    }
    for (let j = 0; j < centers.length; j++) {
      const a = acc[j];
      if (a[3] > 0) centers[j] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]];
    }
  }
  return centers.map((c) => c.map(Math.round)).sort((a, b) => luma(a) - luma(b));
}
