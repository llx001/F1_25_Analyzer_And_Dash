// Replays a .f1rec recording to the server over UDP with original timing (loops).
// Usage: npm run replay -- recordings/<file>.f1rec [--speed 2] [--port 22025]
import dgram from 'node:dgram';
import { readRecording } from '../server/recorder.ts';

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const opt = (k: string, d: number) => { const i = args.indexOf(`--${k}`); return i >= 0 ? Number(args[i + 1]) : d; };
const speed = opt('speed', 1);
const port = opt('port', Number(process.env.UDP_PORT ?? 22025));
if (!file) { console.error('usage: npm run replay -- <file.f1rec> [--speed 1] [--port 22025]'); process.exit(1); }

const packets = [...readRecording(file)];
if (!packets.length) { console.error('recording is empty'); process.exit(1); }
const sock = dgram.createSocket('udp4');
console.log(`replaying ${packets.length} packets (${(packets.at(-1)!.t / 1000).toFixed(0)}s) to :${port} at ${speed}x`);

async function run() {
  for (;;) {
    const start = Date.now();
    for (const p of packets) {
      const wait = p.t / speed - (Date.now() - start);
      if (wait > 1) await new Promise((r) => setTimeout(r, wait));
      sock.send(p.msg, port, '127.0.0.1');
    }
    console.log('loop');
  }
}
run();
