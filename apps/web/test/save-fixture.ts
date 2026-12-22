import { deflateSync } from 'node:zlib';

const int32 = (value: number) => {
  const out = Buffer.alloc(4);
  out.writeInt32LE(value);
  return out;
};
export const int64 = (value: number) => {
  const out = Buffer.alloc(8);
  out.writeBigInt64LE(BigInt(value));
  return out;
};
const text = (value: string) =>
  value ? Buffer.concat([int32(value.length + 1), Buffer.from(`${value}\0`, 'latin1')]) : int32(0);
export const list = (name: string, paths: string[]) => {
  const entries = Buffer.concat(paths.flatMap((path) => [text(''), text(path)]));
  return Buffer.concat([
    text(name),
    text('ArrayProperty'),
    int64(entries.length + 4),
    text('ObjectProperty'),
    Buffer.from([0]),
    int32(paths.length),
    entries,
  ]);
};
const chunk = (data: Buffer) => {
  const packed = deflateSync(data);
  return Buffer.concat([
    Buffer.from('c1832a9e22222222', 'hex'),
    int64(0x20000),
    Buffer.from([3]),
    int64(packed.length),
    int64(data.length),
    int64(packed.length),
    int64(data.length),
    packed,
  ]);
};
export function save({ saveVersion = 52, body }: { saveVersion?: number; body: Buffer }) {
  const header = Buffer.concat([
    int32(14),
    int32(saveVersion),
    int32(463028),
    text('My save'),
    text('Persistent_Level'),
    text('?x=1'),
    text('My world'),
    int32(3600),
    int64(0),
    Buffer.from([1]),
    int32(40),
    text(''),
  ]);
  const half = Math.floor(body.length / 2);
  return new Uint8Array(Buffer.concat([header, chunk(body.subarray(0, half)), chunk(body.subarray(half))]));
}
