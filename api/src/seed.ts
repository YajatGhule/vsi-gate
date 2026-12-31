import { Pool } from "pg";
import { pgDb } from "./db.ts";
import { seed } from "./seed-data.ts";

const url = process.env.DATABASE_URL_UNPOOLED;
if (!url) throw new Error("Set DATABASE_URL_UNPOOLED");
const pool = new Pool({ connectionString: url, max: 1 });
try {
  const db = pgDb(pool);
  if ((await db.q("SELECT 1 FROM people LIMIT 1")).length) throw new Error("people already has rows, not seeding");
  await seed(db);
  console.log("Seeded");
} finally {
  await pool.end();
}
