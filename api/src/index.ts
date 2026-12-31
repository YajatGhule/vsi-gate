import { attachDatabasePool } from "@neon/functions";
import { Pool } from "pg";
import { createApp } from "./app.ts";
import { pgDb } from "./db.ts";
import files from "./static.gen.ts";

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
attachDatabasePool(pool);

const app = createApp({
  db: pgDb(pool),
  env: process.env,
  files: (path) => (Object.hasOwn(files, path) ? Buffer.from(files[path], "base64") : null),
});

export default { fetch: app };
