import { existsSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import net from 'node:net';

const root = fileURLToPath(new URL('../', import.meta.url));
const binary = process.env.MONGOD_BINARY || `${root}.local/mongodb/bin/mongod`;
const reachable = await new Promise(resolve => {
  const socket = net.createConnection({ host: '127.0.0.1', port: 27017 });
  socket.setTimeout(1000);
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
  socket.once('timeout', () => { socket.destroy(); resolve(false); });
});
if (reachable) {
  console.log('Local database port 27017 is already available.');
} else {
  if (!existsSync(binary)) {
    console.error('MongoDB binary not found. Install MongoDB and set MONGOD_BINARY to its mongod executable, or restore the project-local .local/mongodb installation.');
    process.exit(1);
  }
  mkdirSync(`${root}.local/mongo-data`, { recursive: true });
  const result = spawnSync(binary, ['--dbpath', `${root}.local/mongo-data`, '--bind_ip', '127.0.0.1', '--port', '27017', '--logpath', `${root}.local/mongo.log`, '--logappend', '--pidfilepath', `${root}.local/mongo.pid`, '--fork'], { stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
}
