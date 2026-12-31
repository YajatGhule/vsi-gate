import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Client } from "pg";

const url = process.env.DATABASE_URL_UNPOOLED;
if (!url) throw new Error("Set DATABASE_URL_UNPOOLED");
const client = new Client({ connectionString: url });
await client.connect();
try {
  await client.query(readFileSync(join(import.meta.dirname, "../schema.sql"), "utf8"));
  console.log("Schema applied");
} finally {
  await client.end();
}
