import { createHash, createPublicKey } from 'node:crypto';
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

function readPublicKey(text: string) {
  const base64 = text
    .trim()
    .replace(/^-----BEGIN PUBLIC KEY-----\s+([\s\S]+?)\s+-----END PUBLIC KEY-----$/, '$1')
    .replace(/\s/g, '');
  const der = Buffer.from(base64, 'base64');
  const invalidKey = new Error(
    'Invalid public key. Use the public key from the Chrome Web Store dashboard.',
  );
  if (base64 !== der.toString('base64')) throw invalidKey;
  try {
    const publicKey = createPublicKey({ key: der, format: 'der', type: 'spki' });
    if (publicKey.export({ format: 'der', type: 'spki' }).equals(der)) return der;
  } catch {
    throw invalidKey;
  }
  throw invalidKey;
}

async function createVerifyCopy(keyPath: string) {
  const text = await readFile(keyPath, 'utf8').catch(() => {
    throw new Error('Could not read the public key file.');
  });
  const key = readPublicKey(text);
  const source = '.output/chrome-mv3-production';
  const destination = 'output/store-verify';
  const parent = dirname(destination);
  const manifest = JSON.parse(await readFile(join(source, 'manifest.json'), 'utf8'));
  await mkdir(parent, { recursive: true });
  const copy = await mkdtemp(join(parent, 'store-verify-'));
  try {
    await cp(source, copy, { recursive: true });
    await writeFile(
      join(copy, 'manifest.json'),
      JSON.stringify({ ...manifest, key: key.toString('base64') }),
    );
    await rm(destination, { force: true, recursive: true });
    await rename(copy, destination);
  } finally {
    await rm(copy, { force: true, recursive: true });
  }

  const alphabet = 'abcdefghijklmnop';
  return Array.from(createHash('sha256').update(key).digest().subarray(0, 16), (byte) => {
    return alphabet.charAt(byte >> 4) + alphabet.charAt(byte & 0x0f);
  }).join('');
}

if (import.meta.main) {
  try {
    const args = process.argv.slice(2);
    if (args[0] === '--') args.shift();
    const { values } = parseArgs({ args, options: { key: { type: 'string' } } });
    if (!values.key) throw new Error('Usage: bun run verify:copy -- --key <public key file>');
    console.log(await createVerifyCopy(values.key));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
