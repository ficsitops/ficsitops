export type SaveSummary = {
  session: string;
  saveVersion: number;
  build: number;
  playSeconds: number;
  schematics: string[];
  recipes: string[];
};

const TAG = 0x9e2a83c1;
const ARCHIVE_V2 = 0x22222222;
const ZLIB = 3;

class Reader {
  offset = 0;
  readonly bytes: Uint8Array;
  readonly view: DataView;
  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  need(count: number) {
    if (this.offset + count > this.bytes.length)
      throw new SaveError('The save ends early. It may be damaged or still being written.');
  }
  int32() {
    this.need(4);
    const value = this.view.getInt32(this.offset, true);
    this.offset += 4;
    return value;
  }
  uint32() {
    this.need(4);
    const value = this.view.getUint32(this.offset, true);
    this.offset += 4;
    return value;
  }
  int64() {
    this.need(8);
    const value = Number(this.view.getBigInt64(this.offset, true));
    this.offset += 8;
    return value;
  }
  byte() {
    this.need(1);
    return this.bytes[this.offset++];
  }
  string() {
    const length = this.int32();
    if (length === 0) return '';
    const size = length < 0 ? -length * 2 : length;
    if (size > 1 << 20) throw new SaveError('This does not look like a Satisfactory save.');
    this.need(size);
    const text = new TextDecoder(length < 0 ? 'utf-16le' : 'latin1').decode(
      this.bytes.subarray(this.offset, this.offset + size),
    );
    this.offset += size;
    return text.replace(/\0+$/, '');
  }
}

export class SaveError extends Error {}

export async function readSave(bytes: Uint8Array): Promise<SaveSummary> {
  const reader = new Reader(bytes);
  const headerVersion = reader.int32();
  const saveVersion = reader.int32();
  const build = reader.int32();
  if (headerVersion < 13 || headerVersion > 64 || saveVersion < 46 || saveVersion > 200) {
    throw new SaveError(
      saveVersion > 0 && saveVersion < 46
        ? 'This save is from before Satisfactory 1.0. Load it in the game and save again.'
        : 'This does not look like a Satisfactory save.',
    );
  }
  reader.string();
  reader.string();
  reader.string();
  const session = reader.string();
  const playSeconds = reader.int32();
  const body = await inflate(bytes, findFirstChunk(bytes, reader.offset));
  const schematics = objectList(body, 'mPurchasedSchematics');
  const recipes = objectList(body, 'mAvailableRecipes');
  if (schematics.length === 0 && recipes.length === 0) throw new SaveError('No unlocks were found in this save.');
  return { session, saveVersion, build, playSeconds, schematics, recipes };
}

function findFirstChunk(bytes: Uint8Array, from: number) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let at = from; at + 8 <= bytes.length && at < from + 4096; at++) {
    if (view.getUint32(at, true) === TAG && view.getUint32(at + 4, true) === ARCHIVE_V2) return at;
  }
  throw new SaveError('This save is stored in a way FicsitOps cannot read yet.');
}

async function inflate(bytes: Uint8Array, start: number) {
  const reader = new Reader(bytes);
  reader.offset = start;
  const parts: Uint8Array[] = [];
  while (reader.offset < bytes.length) {
    if (reader.uint32() !== TAG || reader.uint32() !== ARCHIVE_V2) throw new SaveError('Part of this save is damaged.');
    reader.int64();
    if (reader.byte() !== ZLIB) throw new SaveError('This save is compressed in a way FicsitOps cannot read yet.');
    const compressed = reader.int64();
    reader.int64();
    reader.int64();
    reader.int64();
    reader.need(compressed);
    parts.push(await unzlib(bytes.subarray(reader.offset, reader.offset + compressed)));
    reader.offset += compressed;
  }
  const body = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    body.set(part, at);
    at += part.length;
  }
  return body;
}

async function unzlib(data: Uint8Array) {
  const stream = new Blob([data.slice()]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

function objectList(body: Uint8Array, name: string) {
  const key = new Uint8Array(4 + name.length + 1);
  new DataView(key.buffer).setInt32(0, name.length + 1, true);
  key.set(new TextEncoder().encode(name), 4);
  const found = new Set<string>();
  for (let at = indexOf(body, key, 0); at !== -1; at = indexOf(body, key, at + 1)) {
    const reader = new Reader(body);
    reader.offset = at + key.length;
    if (reader.string() !== 'ArrayProperty') continue;
    reader.int64();
    if (reader.string() !== 'ObjectProperty') continue;
    reader.byte();
    const count = reader.int32();
    if (count < 0 || count > 100000) continue;
    for (let index = 0; index < count; index++) {
      reader.string();
      const path = reader.string();
      found.add(path.slice(path.lastIndexOf('.') + 1));
    }
  }
  return [...found];
}

function indexOf(haystack: Uint8Array, needle: Uint8Array, from: number) {
  const first = needle[0];
  outer: for (
    let at = haystack.indexOf(first, from);
    at !== -1 && at + needle.length <= haystack.length;
    at = haystack.indexOf(first, at + 1)
  ) {
    for (let index = 1; index < needle.length; index++) if (haystack[at + index] !== needle[index]) continue outer;
    return at;
  }
  return -1;
}
