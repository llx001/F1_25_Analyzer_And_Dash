// Raw packet recorder. File format (.f1rec), repeated:
//   uint32 LE  ms since recording start
//   uint16 LE  datagram length
//   bytes      datagram
// Replay with `npm run replay -- recordings/<file>.f1rec`.
import fs from 'node:fs';
import path from 'node:path';

export class Recorder {
  private stream: fs.WriteStream;
  private start = Date.now();
  readonly file: string;

  constructor(dir = 'recordings') {
    fs.mkdirSync(dir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    this.file = path.join(dir, `${stamp}.f1rec`);
    this.stream = fs.createWriteStream(this.file);
  }

  write(msg: Buffer) {
    const head = Buffer.alloc(6);
    head.writeUInt32LE(Date.now() - this.start, 0);
    head.writeUInt16LE(msg.length, 4);
    this.stream.write(head);
    this.stream.write(msg);
  }

  close() { this.stream.end(); }
}

export function* readRecording(file: string): Generator<{ t: number; msg: Buffer }> {
  const buf = fs.readFileSync(file);
  let o = 0;
  while (o + 6 <= buf.length) {
    const t = buf.readUInt32LE(o);
    const len = buf.readUInt16LE(o + 4);
    o += 6;
    if (o + len > buf.length) break;
    yield { t, msg: buf.subarray(o, o + len) };
    o += len;
  }
}
