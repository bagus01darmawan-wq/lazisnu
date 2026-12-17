// Synthetic 576×220 RGBA canvas PNG with overlapping strokes. No real signature.
const { crc32, deflateSync } = require('node:zlib');

function chunk(type, payload) {
  const data = Buffer.concat([Buffer.from(type), payload]);
  const out = Buffer.alloc(data.length + 8);
  out.writeUInt32BE(payload.length);
  data.copy(out, 4);
  out.writeUInt32BE(crc32(data), out.length - 4);
  return out;
}

function syntheticSignature() {
  const width = 576;
  const height = 220;
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 6;
  const stride = width * 4 + 1;
  for (let extra = 0; extra <= width; extra += 48) {
    let seed = 0x12345678;
    const rgba = Buffer.alloc(stride * height);
    for (let x = 36; x < width - 32; x++) {
      const thickness = x < extra ? 11 : 10;
      const paths = [68 + 30 * Math.sin(x / 22), 113 + 28 * Math.sin(x / 35), 149 + 13 * Math.sin(x / 17)];
      for (const path of paths) {
        for (let y = Math.round(path) - thickness; y <= Math.round(path) + thickness; y++) {
          seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5;
          const i = y * stride + 1 + x * 4;
          rgba[i] = 23; rgba[i + 1] = 46; rgba[i + 2] = 37;
          rgba[i + 3] = ((seed >>> 0) % 160) + 96;
        }
      }
    }
    for (const level of [4, 6, 9, 1]) {
      const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', header),
        chunk('IDAT', deflateSync(rgba, { level })), chunk('IEND', Buffer.alloc(0))]);
      // A realistic canvas shape with an encoded body above the generic 64 KiB
      // proxy cap but below the 50 KiB PNG / 70 KiB signature-specific limits.
      if (png.length > 49_200 && png.length <= 51_200) return png;
    }
  }
  throw new Error('Could not build a near-limit synthetic signature');
}

module.exports = { syntheticSignature };
