#!/usr/bin/env bun
/**
 * embed-atlas-meta.mjs - Embeds each unit's `atlas.json` inside its `atlas.png` as a
 * standard PNG `iTXt` chunk (keyword `singularity-atlas`, UTF-8, zlib deflate level 9).
 *
 * Result: every unit's `atlas.png` is a single self-contained image containing BOTH
 * all animation frames AND all frame/clip/pivot/socket metadata.
 *
 * Idempotent: strips any previous `singularity-atlas` chunk before inserting.
 * Verifies round-trip byte-for-byte against `atlas.json`.
 *
 * Usage:
 *   bun tools/sprites/embed-atlas-meta.mjs [--dir assets/sprites/characters] [--dry-run]
 */
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';

const KEYWORD = 'singularity-atlas';
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// Standard PNG CRC32 table
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(typeStr, data) {
  const type = Buffer.from(typeStr, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.concat([type, data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(crcBuf), 0);
  return Buffer.concat([len, type, data, crc]);
}

function buildITXtChunk(keyword, textUtf8) {
  const kwBuf = Buffer.from(keyword, 'latin1');
  const header = Buffer.concat([
    kwBuf,
    Buffer.from([0x00, 0x01, 0x00]), // null term, compressionFlag=1 (compressed), compressionMethod=0 (deflate)
    Buffer.from([0x00]),             // empty language tag + null
    Buffer.from([0x00]),             // empty translated keyword + null
  ]);
  const compressed = zlib.deflateSync(textUtf8, { level: 9 });
  return { chunk: makeChunk('iTXt', Buffer.concat([header, compressed])), compressedBytes: compressed.length };
}

function isMatchingITXt(typeStr, data, keyword) {
  if (typeStr !== 'iTXt') return false;
  const nul = data.indexOf(0);
  if (nul <= 0) return false;
  return data.subarray(0, nul).toString('latin1') === keyword;
}

function readEmbedded(pngBuf, keyword) {
  let off = 8;
  while (off + 12 <= pngBuf.length) {
    const len = pngBuf.readUInt32BE(off);
    const type = pngBuf.toString('ascii', off + 4, off + 8);
    const data = pngBuf.subarray(off + 8, off + 8 + len);
    if (isMatchingITXt(type, data, keyword)) {
      const nul = data.indexOf(0);
      const compFlag = data[nul + 1];
      let p = nul + 3;
      while (p < data.length && data[p] !== 0) p++;
      p++;
      while (p < data.length && data[p] !== 0) p++;
      p++;
      const payload = data.subarray(p);
      return compFlag === 1 ? zlib.inflateSync(payload) : payload;
    }
    if (type === 'IEND') break;
    off += 12 + len;
  }
  return null;
}

function embedJsonInPng(pngBuf, jsonBuf, keyword = KEYWORD) {
  if (!pngBuf.subarray(0, 8).equals(PNG_SIG)) throw new Error('Invalid PNG signature');
  const parts = [PNG_SIG];
  let off = 8;
  let inserted = false;
  let compressedBytes = 0;

  while (off + 12 <= pngBuf.length) {
    const len = pngBuf.readUInt32BE(off);
    const type = pngBuf.toString('ascii', off + 4, off + 8);
    const data = pngBuf.subarray(off + 8, off + 8 + len);
    const fullChunk = pngBuf.subarray(off, off + 12 + len);
    off += 12 + len;

    if (isMatchingITXt(type, data, keyword)) continue; // strip prior chunk for idempotency
    if (type === 'IEND' && !inserted) {
      const built = buildITXtChunk(keyword, jsonBuf);
      compressedBytes = built.compressedBytes;
      parts.push(built.chunk);
      inserted = true;
    }
    parts.push(fullChunk);
    if (type === 'IEND') break;
  }
  if (!inserted) throw new Error('PNG missing IEND chunk');
  return { out: Buffer.concat(parts), compressedBytes };
}

function parseArgs(argv) {
  const opts = { dir: 'assets/sprites/characters', dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--dir') opts.dir = argv[++i];
    else if (argv[i] === '--dry-run') opts.dryRun = true;
  }
  return opts;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const entries = fs.readdirSync(opts.dir)
    .filter((d) => fs.existsSync(path.join(opts.dir, d, 'atlas.png')) && fs.existsSync(path.join(opts.dir, d, 'atlas.json')))
    .sort();

  if (!entries.length) {
    console.error('No atlas.png + atlas.json pairs found under', opts.dir);
    process.exit(1);
  }

  let totalAdded = 0;
  console.log('unit'.padEnd(28), 'jsonKB'.padStart(7), 'zChunkKB'.padStart(9), 'pngKB(before->after)'.padStart(23), 'check');
  for (const name of entries) {
    const dir = path.join(opts.dir, name);
    const pngPath = path.join(dir, 'atlas.png');
    const jsonPath = path.join(dir, 'atlas.json');
    const pngBuf = fs.readFileSync(pngPath);
    const rawJson = fs.readFileSync(jsonPath, 'utf8');
    // Minify JSON for smaller embedded chunk while preserving exact parsed data
    const minJson = Buffer.from(JSON.stringify(JSON.parse(rawJson)), 'utf8');

    const { out, compressedBytes } = embedJsonInPng(pngBuf, minJson, KEYWORD);
    const roundTrip = readEmbedded(out, KEYWORD);
    if (!roundTrip || !roundTrip.equals(minJson)) {
      throw new Error('Round-trip verification failed for ' + name);
    }
    const hA = crypto.createHash('sha256').update(minJson).digest('hex').slice(0, 8);
    const hB = crypto.createHash('sha256').update(roundTrip).digest('hex').slice(0, 8);
    if (hA !== hB) throw new Error('SHA mismatch for ' + name);

    totalAdded += out.length - pngBuf.length;
    console.log(
      name.padEnd(28),
      (minJson.length / 1024).toFixed(1).padStart(7),
      (compressedBytes / 1024).toFixed(1).padStart(9),
      ((pngBuf.length / 1024).toFixed(1) + ' -> ' + (out.length / 1024).toFixed(1)).padStart(23),
      'OK(' + hA + ')',
    );
    if (!opts.dryRun) fs.writeFileSync(pngPath, out);
  }
  console.log('Total delta across ' + entries.length + ' units: ' + (totalAdded / 1024).toFixed(1) + ' KiB');
}

main();
