// Frame-exact MP4 export: H.264 from the browser's VideoEncoder, wrapped in a
// minimal single-track MP4 written here (moov first, so the file streams).

const te = new TextEncoder();
const u32 = (v) => [(v >>> 24) & 255, (v >>> 16) & 255, (v >>> 8) & 255, v & 255];
const u16 = (v) => [(v >> 8) & 255, v & 255];
const zeros = (n) => new Array(n).fill(0);

function box(type, ...parts) {
  let size = 8;
  for (const p of parts) size += p.length;
  const out = new Uint8Array(size);
  out.set(u32(size), 0);
  out.set(te.encode(type), 4);
  let o = 8;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}
const full = (type, version, flags, ...parts) => box(type, [version, ...u32(flags).slice(1)], ...parts);
const MATRIX = [...u32(0x10000), ...zeros(12), ...u32(0x10000), ...zeros(12), ...u32(0x40000000)];

const PRIMARIES = { bt709: 1, bt470bg: 5, smpte170m: 6 };
const TRANSFER = { bt709: 1, smpte170m: 6, 'iec61966-2-1': 13 };
const MATRIX_ID = { rgb: 0, bt709: 1, bt470bg: 5, smpte170m: 6 };

function colorCodes(cs) {
  return {
    primaries: PRIMARIES[cs?.primaries] ?? 1,
    transfer: TRANSFER[cs?.transfer] ?? 13,
    matrix: MATRIX_ID[cs?.matrix] ?? 1,
    fullRange: !!cs?.fullRange,
  };
}

function moov({ width, height, timescale, delta, samples, avcC, offset, color }) {
  const n = samples.length;
  const duration = n * delta;
  const sizes = [];
  const keys = [];
  samples.forEach((s, i) => { sizes.push(...u32(s.data.length)); if (s.key) keys.push(...u32(i + 1)); });
  const avc1 = box('avc1',
    zeros(6), u16(1), zeros(16), u16(width), u16(height),
    u32(0x480000), u32(0x480000), zeros(4), u16(1), zeros(32), u16(0x18), [255, 255],
    box('avcC', avcC),
    // tells players which colour maths the encoder used, so greens and reds do not shift
    box('colr', te.encode('nclx'), u16(color.primaries), u16(color.transfer), u16(color.matrix),
      [color.fullRange ? 0x80 : 0]));
  const stbl = box('stbl',
    full('stsd', 0, 0, u32(1), avc1),
    full('stts', 0, 0, u32(1), u32(n), u32(delta)),
    full('stss', 0, 0, u32(keys.length / 4), keys),
    full('stsc', 0, 0, u32(1), u32(1), u32(n), u32(1)),
    full('stsz', 0, 0, u32(0), u32(n), sizes),
    full('stco', 0, 0, u32(1), u32(offset)));
  const minf = box('minf',
    full('vmhd', 0, 1, zeros(8)),
    box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1))),
    stbl);
  const mdia = box('mdia',
    full('mdhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), [0x55, 0xc4], u16(0)),
    full('hdlr', 0, 0, u32(0), te.encode('vide'), zeros(12), te.encode('VideoHandler\0')),
    minf);
  const trak = box('trak',
    full('tkhd', 0, 3, u32(0), u32(0), u32(1), u32(0), u32(duration), zeros(8), u16(0), u16(0), u16(0), u16(0),
      MATRIX, u32(width << 16), u32(height << 16)),
    mdia);
  return box('moov',
    full('mvhd', 0, 0, u32(0), u32(0), u32(timescale), u32(duration), u32(0x10000), u16(0x100), zeros(10),
      MATRIX, zeros(24), u32(2)),
    trak);
}

export function muxMp4({ width, height, fps, samples, avcC, colorSpace }) {
  const ftyp = box('ftyp', te.encode('isom'), u32(0x200), te.encode('isomiso2avc1mp41'));
  const info = {
    width, height, timescale: fps * 100, delta: 100, samples, avcC, offset: 0, color: colorCodes(colorSpace),
  };
  info.offset = ftyp.length + moov(info).length + 8;
  const head = moov(info);
  let total = 0;
  for (const s of samples) total += s.data.length;
  const mdatHead = new Uint8Array([...u32(total + 8), ...te.encode('mdat')]);
  return new Blob([ftyp, head, mdatHead, ...samples.map((s) => s.data)], { type: 'video/mp4' });
}

// Picks an H.264 setup this browser can encode, or null.
export async function pickAvc(width, height, fps) {
  if (!('VideoEncoder' in window)) return null;
  for (const codec of ['avc1.64002A', 'avc1.4D402A', 'avc1.42E02A', 'avc1.640033', 'avc1.42E033']) {
    const config = {
      codec, width, height, framerate: fps, bitrate: 14e6, avc: { format: 'avc' }, latencyMode: 'quality',
    };
    try {
      const res = await VideoEncoder.isConfigSupported(config);
      if (res.supported) return config;
    } catch { /* try the next profile */ }
  }
  return null;
}

// frameAt(i) returns a canvas for frame i. Resolves to an MP4 Blob.
export async function encodeMp4({ config, fps, count, frameAt, onProgress }) {
  const samples = [];
  let avcC = null;
  let colorSpace = null;
  let failure = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      if (meta?.decoderConfig?.description) avcC = new Uint8Array(meta.decoderConfig.description);
      if (meta?.decoderConfig?.colorSpace) colorSpace = meta.decoderConfig.colorSpace;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === 'key', ts: chunk.timestamp });
    },
    error: (e) => { failure = e; },
  });
  encoder.configure(config);
  const step = 1e6 / fps;
  for (let i = 0; i < count; i++) {
    if (failure) throw failure;
    const frame = new VideoFrame(frameAt(i), { timestamp: Math.round(i * step), duration: Math.round(step) });
    encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
    frame.close();
    while (encoder.encodeQueueSize > 3) await new Promise((r) => setTimeout(r, 2));
    if (onProgress && i % 5 === 0) { onProgress(i); await new Promise((r) => setTimeout(r, 0)); }
  }
  await encoder.flush();
  encoder.close();
  if (failure) throw failure;
  if (!avcC || !samples.length) throw new Error('the encoder returned no video');
  return muxMp4({ width: config.width, height: config.height, fps, samples, avcC, colorSpace });
}
