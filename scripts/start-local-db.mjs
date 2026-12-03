// Starts the project-local MongoDB when MONGODB_URI points at this machine.
// Runs automatically before `npm start` and `npm run dev`.
//   --soft  never fail: print a warning and let the server report any DB error
import "dotenv/config";
import { existsSync, mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import net from "node:net";

const soft = process.argv.includes("--soft");
const fail = (message) => {
  console.error(message);
  process.exit(soft ? 0 : 1);
};

// Work out where the app expects the database.
const uri = process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/hms";
let host = "127.0.0.1";
let port = 27017;
if (uri.startsWith("mongodb+srv://")) {
  console.log(
    "MONGODB_URI is a remote (Atlas) database, no local database needed.",
  );
  process.exit(0);
}
try {
  // The host list sits between "@" (or "://") and the first "/" or "?".
  const first = uri
    .replace(/^mongodb:\/\//, "")
    .replace(/^[^@/]*@/, "")
    .split(/[/?]/)[0]
    .split(",")[0];
  const [h, p] = first.split(":");
  host = h || host;
  port = Number(p) || port;
} catch {
  // fall back to the defaults
}
if (!["127.0.0.1", "localhost", "::1"].includes(host)) {
  console.log(`MONGODB_URI points at ${host}, no local database needed.`);
  process.exit(0);
}

const root = fileURLToPath(new URL("../", import.meta.url));
const binary = process.env.MONGOD_BINARY || `${root}.local/mongodb/bin/mongod`;
const reachable = await new Promise((resolve) => {
  const socket = net.createConnection({ host: "127.0.0.1", port });
  socket.setTimeout(1000);
  socket.once("connect", () => {
    socket.destroy();
    resolve(true);
  });
  socket.once("error", () => resolve(false));
  socket.once("timeout", () => {
    socket.destroy();
    resolve(false);
  });
});

if (reachable) {
  console.log(`Local database port ${port} is already available.`);
} else {
  if (!existsSync(binary)) {
    fail(
      "MongoDB binary not found. Install MongoDB and set MONGOD_BINARY to its mongod executable, or restore the project-local .local/mongodb installation.",
    );
  }
  mkdirSync(`${root}.local/mongo-data`, { recursive: true });
  console.log(`Starting local MongoDB on port ${port}...`);
  const result = spawnSync(
    binary,
    [
      "--dbpath",
      `${root}.local/mongo-data`,
      "--bind_ip",
      "127.0.0.1",
      "--port",
      String(port),
      "--logpath",
      `${root}.local/mongo.log`,
      "--logappend",
      "--pidfilepath",
      `${root}.local/mongo.pid`,
      "--fork",
    ],
    { stdio: "inherit" },
  );
  if (result.status !== 0)
    fail(
      "Could not start the local MongoDB. See .local/mongo.log for details.",
    );
}
