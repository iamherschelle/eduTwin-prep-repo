// TEAM_001: Bun.serve entrypoint; env is validated before anything starts
import { createApp } from "./app";
import { parseEnv } from "./config/env";
import { createDb } from "./db";

const env = parseEnv(process.env);
const { db, close } = createDb(env.DATABASE_URL);
// TEAM_002: pass isProd flag so session cookies set Secure in production
const app = createApp({ db, clientDir: env.CLIENT_DIR, isProd: env.NODE_ENV === "production" });

const server = Bun.serve({ port: env.PORT, fetch: app.fetch });
console.log(`Listening on port ${server.port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    await server.stop();
    await close();
    process.exit(0);
  });
}
