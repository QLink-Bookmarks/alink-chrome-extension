import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { crc32, deflateSync, inflateSync } from 'node:zlib';
import { readMateManifest, type MateSize } from '../src/lib/mates/manifest';

interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Image {
  width: number;
  height: number;
  pixels: Buffer;
}

const generatedIconSizes = [16, 32, 48] as const;
export const iconSizes = [...generatedIconSizes, 128] as const;
const fixedIconSha256 = '8c75b0b352544a4c2e0c100e4c6b8a03a42e00b936a5fbbad9d892946d51c2f3';
const pngSignature = Buffer.from('89504e470d0a1a0a', 'hex');
const rgbaFormat = Buffer.from([8, 6, 0, 0, 0]);

export function pngDimensions(png: Buffer) {
  if (
    png.length < 33 ||
    !png.subarray(0, 8).equals(pngSignature) ||
    png.readUInt32BE(8) !== 13 ||
    png.toString('ascii', 12, 16) !== 'IHDR'
  ) {
    throw new Error('Invalid PNG header.');
  }
  return { width: png.readUInt32BE(16), height: png.readUInt32BE(20) };
}

export function validateFixedStoreIcon(png: Buffer) {
  if (createHash('sha256').update(png).digest('hex') !== fixedIconSha256) {
    throw new Error('public/icons/128.png must match the supplied 128×128 RGBA PNG byte for byte.');
  }
}

function paeth(left: number, above: number, upperLeft: number) {
  const estimate = left + above - upperLeft;
  const leftDistance = Math.abs(estimate - left);
  const aboveDistance = Math.abs(estimate - above);
  const upperLeftDistance = Math.abs(estimate - upperLeft);
  if (leftDistance <= aboveDistance && leftDistance <= upperLeftDistance) return left;
  if (aboveDistance <= upperLeftDistance) return above;
  return upperLeft;
}

export function decodePng(png: Buffer): Image {
  const { width, height } = pngDimensions(png);
  if (!width || !height || !png.subarray(24, 29).equals(rgbaFormat)) {
    throw new Error('Expected a non-interlaced 8-bit RGBA PNG.');
  }
  const chunks = [];
  for (let offset = pngSignature.length; offset + 12 <= png.length;) {
    const end = offset + 8 + png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    if (end + 4 > png.length) throw new Error(`Truncated PNG chunk ${type}.`);
    if (type === 'IDAT') chunks.push(png.subarray(offset + 8, end));
    if (type === 'IEND') break;
    offset = end + 4;
  }
  const rows = inflateSync(Buffer.concat(chunks));
  const stride = width * 4;
  if (rows.length !== (stride + 1) * height) throw new Error('Invalid PNG scanline length.');

  const pixels = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const row = y * (stride + 1);
    const filter = rows.readUInt8(row);
    if (filter > 4) throw new Error(`Unsupported PNG filter ${filter}.`);
    for (let x = 0; x < stride; x++) {
      const index = y * stride + x;
      const left = x >= 4 ? pixels.readUInt8(index - 4) : 0;
      const above = y > 0 ? pixels.readUInt8(index - stride) : 0;
      const upperLeft = x >= 4 && y > 0 ? pixels.readUInt8(index - stride - 4) : 0;
      let predictor = 0;
      switch (filter) {
        case 1:
          predictor = left;
          break;
        case 2:
          predictor = above;
          break;
        case 3:
          predictor = Math.floor((left + above) / 2);
          break;
        case 4:
          predictor = paeth(left, above, upperLeft);
          break;
      }
      pixels[index] = (rows.readUInt8(row + x + 1) + predictor) & 0xff;
    }
  }
  return { width, height, pixels };
}

export function encodePng({ width, height, pixels }: Image) {
  function chunk(type: string, data: Buffer) {
    const body = Buffer.concat([Buffer.from(type), data]);
    const result = Buffer.alloc(body.length + 8);
    result.writeUInt32BE(data.length);
    body.copy(result, 4);
    result.writeUInt32BE(crc32(body), result.length - 4);
    return result;
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width);
  header.writeUInt32BE(height, 4);
  rgbaFormat.copy(header, 8);
  const stride = width * 4;
  const rows = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    pixels.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  return Buffer.concat([
    pngSignature,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

function crop(image: Image, { x, y, width, height }: Rect): Image {
  const pixels = Buffer.alloc(width * height * 4);
  for (let row = 0; row < height; row++) {
    const start = ((y + row) * image.width + x) * 4;
    image.pixels.copy(pixels, row * width * 4, start, start + width * 4);
  }
  return { width, height, pixels };
}

function trim(image: Image) {
  let left = image.width;
  let top = image.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (image.pixels[(y * image.width + x) * 4 + 3] === 0) continue;
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    }
  }
  if (right < 0) throw new Error('The archived_folder frame is transparent.');
  return crop(image, { x: left, y: top, width: right - left + 1, height: bottom - top + 1 });
}

export async function loadArchivedFolderFrame(size: MateSize) {
  const directory = join('public/mates/characters/linky-pink', String(size));
  const manifest = readMateManifest(
    JSON.parse(await readFile(join(directory, 'sprite.json'), 'utf8')),
    'linky-pink',
    size,
  );
  const frame = manifest.frames.find(
    ({ index }) => index === manifest.animations.archived_folder?.frames[0],
  );
  if (!frame) throw new Error(`Missing linky-pink/${size} archived_folder frame.`);
  return crop(decodePng(await readFile(join(directory, manifest.atlas))), frame);
}

function averagePixel(
  source: Image,
  x: number,
  y: number,
  divisor: number,
  pixels: Buffer,
  index: number,
) {
  let count = 0;
  let alpha = 0;
  const color: [number, number, number] = [0, 0, 0];
  const channels = [0, 1, 2] as const;
  for (let row = y; row < Math.min(y + divisor, source.height); row++) {
    for (let column = x; column < Math.min(x + divisor, source.width); column++) {
      const offset = (row * source.width + column) * 4;
      const weight = source.pixels.readUInt8(offset + 3);
      count++;
      alpha += weight;
      for (const channel of channels)
        color[channel] += source.pixels.readUInt8(offset + channel) * weight;
    }
  }
  if (alpha > 0) {
    for (const channel of channels) pixels[index + channel] = Math.round(color[channel] / alpha);
    pixels[index + 3] = Math.round(alpha / count);
  }
}

export async function generateIcons() {
  async function loadSource(size: MateSize) {
    const image = trim(await loadArchivedFolderFrame(size));
    return { size, image, extent: Math.max(image.width, image.height) };
  }
  const [large, small] = await Promise.all([loadSource(64), loadSource(32)]);

  return generatedIconSizes.map((size) => {
    const largeFactor = Math.floor(size / large.extent);
    const smallFactor = Math.floor(size / small.extent);
    const useLarge = largeFactor > 0 && large.extent * largeFactor >= small.extent * smallFactor;
    const source = useLarge ? large : small;
    const factor = useLarge ? largeFactor : smallFactor || 1 / Math.ceil(small.extent / size);
    const width = Math.ceil(source.image.width * factor);
    const height = Math.ceil(source.image.height * factor);
    const left = Math.floor((size - width) / 2);
    const top = Math.floor((size - height) / 2);
    const pixels = Buffer.alloc(size * size * 4);

    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const index = ((top + y) * size + left + x) * 4;
        const column = Math.floor(x / factor);
        const row = Math.floor(y / factor);
        if (factor < 1) averagePixel(source.image, column, row, 1 / factor, pixels, index);
        else {
          const from = (row * source.image.width + column) * 4;
          source.image.pixels.copy(pixels, index, from, from + 4);
        }
      }
    }

    return {
      size,
      sourceSize: source.size,
      factor,
      width,
      height,
      image: { width: size, height: size, pixels },
    };
  });
}

if (import.meta.main) {
  const directory = 'public/icons';
  validateFixedStoreIcon(await readFile(join(directory, '128.png')));
  for (const { size, sourceSize, factor, width, height, image } of await generateIcons()) {
    await writeFile(join(directory, `${size}.png`), encodePng(image));
    console.log(`${size}px: ${sourceSize}px × ${factor} → ${width}×${height}px`);
  }
  console.log('128px: verified supplied PNG (SHA-256)');
}
