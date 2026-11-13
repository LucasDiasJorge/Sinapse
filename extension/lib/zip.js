// ZIP mínimo, sem ZIP64 (até 4 GB): grava sem compressão (PDFs e vídeos já vêm comprimidos) e lê "store" ou "deflate".
const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_END = 0x06054b50;
const UTF8_FLAG = 0x0800;
const MAX_32 = 0xffffffff;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 lido em blocos: vídeos de vários GB não precisam caber inteiros na memória. */
async function crc32(blob) {
  let crc = 0xffffffff;
  const reader = blob.stream().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    for (let i = 0; i < value.length; i++) crc = CRC_TABLE[(crc ^ value[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date = new Date()) {
  const time = ((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1)) & 0xffff;
  const day = (((date.getFullYear() - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate()) & 0xffff;
  return { time, day };
}

/** entries: [{ name, data: Blob | string }] → Blob do ZIP. */
export async function createZip(entries) {
  const encoder = new TextEncoder();
  const { time, day } = dosDateTime();
  const body = [];
  const central = [];
  let offset = 0;
  for (const entry of entries) {
    const blob = typeof entry.data === 'string' ? new Blob([entry.data]) : entry.data;
    const crc = await crc32(blob);
    const size = blob.size;
    const name = encoder.encode(entry.name);
    if (size >= MAX_32 || offset + 30 + name.length + size >= MAX_32) throw new Error('O backup passou de 4 GB, o limite do formato ZIP usado.');

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, SIG_LOCAL, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, UTF8_FLAG, true);
    local.setUint16(8, 0, true);
    local.setUint16(10, time, true);
    local.setUint16(12, day, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, size, true);
    local.setUint32(22, size, true);
    local.setUint16(26, name.length, true);
    body.push(local.buffer, name, blob);

    const record = new DataView(new ArrayBuffer(46));
    record.setUint32(0, SIG_CENTRAL, true);
    record.setUint16(4, 20, true);
    record.setUint16(6, 20, true);
    record.setUint16(8, UTF8_FLAG, true);
    record.setUint16(12, time, true);
    record.setUint16(14, day, true);
    record.setUint32(16, crc, true);
    record.setUint32(20, size, true);
    record.setUint32(24, size, true);
    record.setUint16(28, name.length, true);
    record.setUint32(42, offset, true);
    central.push(record.buffer, name);
    offset += 30 + name.length + size;
  }
  const centralSize = central.reduce((total, part) => total + part.byteLength, 0);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, SIG_END, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, centralSize, true);
  end.setUint32(16, offset, true);
  return new Blob([...body, ...central, end.buffer], { type: 'application/zip' });
}

export async function isZip(blob) {
  if (blob.size < 4) return false;
  const head = new DataView(await blob.slice(0, 4).arrayBuffer());
  return head.getUint32(0, true) === SIG_LOCAL;
}

/** Lê o diretório do ZIP; read(nome) devolve o Blob da entrada (ou null). */
export async function readZip(blob) {
  const tailSize = Math.min(blob.size, 65557);
  const tail = new DataView(await blob.slice(blob.size - tailSize).arrayBuffer());
  let endAt = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === SIG_END) {
      endAt = i;
      break;
    }
  }
  if (endAt < 0) throw new Error('O arquivo não é um ZIP válido.');
  const count = tail.getUint16(endAt + 10, true);
  const centralSize = tail.getUint32(endAt + 12, true);
  const centralOffset = tail.getUint32(endAt + 16, true);
  const dir = new DataView(await blob.slice(centralOffset, centralOffset + centralSize).arrayBuffer());
  const decoder = new TextDecoder();
  const entries = new Map();
  let p = 0;
  for (let i = 0; i < count; i++) {
    if (dir.getUint32(p, true) !== SIG_CENTRAL) throw new Error('O diretório do ZIP está corrompido.');
    const nameLength = dir.getUint16(p + 28, true);
    const extraLength = dir.getUint16(p + 30, true);
    const commentLength = dir.getUint16(p + 32, true);
    entries.set(decoder.decode(new Uint8Array(dir.buffer, p + 46, nameLength)), {
      method: dir.getUint16(p + 10, true),
      compressedSize: dir.getUint32(p + 20, true),
      localOffset: dir.getUint32(p + 42, true),
    });
    p += 46 + nameLength + extraLength + commentLength;
  }
  const read = async (name) => {
    const entry = entries.get(name);
    if (!entry) return null;
    const header = new DataView(await blob.slice(entry.localOffset, entry.localOffset + 30).arrayBuffer());
    const start = entry.localOffset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const data = blob.slice(start, start + entry.compressedSize);
    if (entry.method === 0) return data;
    if (entry.method === 8) return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    throw new Error(`O ZIP usa uma compressão não suportada (método ${entry.method}).`);
  };
  return { names: [...entries.keys()], read };
}
