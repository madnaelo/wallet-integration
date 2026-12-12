import { Redis } from "ioredis";

// The private socket is shared by both release slots. Never replay an EVAL
// after an ambiguous timeout: its counters may already have been incremented.
let connection: Promise<Redis> | undefined;
let inFlight = 0;

async function open(path: string): Promise<Redis> {
  const client = new Redis({
    path, lazyConnect: true, connectTimeout: 800, commandTimeout: 1000,
    retryStrategy: () => null, maxRetriesPerRequest: 0, enableOfflineQueue: false,
    enableReadyCheck: false, autoResendUnfulfilledCommands: false, disableClientInfo: true
  });
  client.on("error", () => { /* Returned to callers without logging private connection details. */ });
  client.once("end", () => { connection = undefined; });
  await client.connect();
  return client;
}

export async function localRedisCommand(path: string, command: (string | number)[]) {
  if (inFlight >= 128) throw new Error("Rate limiter busy");
  inFlight++;
  try {
    const client = await (connection ??= open(path));
    if (command[0] === "PING") return await client.ping();
    if (command[0] !== "EVAL") throw new Error("Unsupported rate-limit command");
    return await client.eval(String(command[1]), Number(command[2]), ...command.slice(3));
  } finally {
    inFlight--;
  }
}
