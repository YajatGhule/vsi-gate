import { readFileSync } from "node:fs";
import { join } from "node:path";
import { importPeople } from "./app.ts";
import type { Db } from "./db.ts";
import { istDate, istDayStart } from "./util.ts";

export const SEED_CSV = join(import.meta.dirname, "../seed/people.csv");

/** People from the CSV, three gates, and a register for the past week up to now. */
export async function seed(db: Db, csv = readFileSync(SEED_CSV, "utf8"), now = new Date()) {
  await db.tx(async (q) => {
    const { errors } = await importPeople(q, csv);
    if (errors.length) throw new Error(`seed CSV line ${errors[0].line}: ${errors[0].message}`);
    const gates = await q("INSERT INTO gates (name) VALUES ('Main gate'), ('Hostel gate'), ('Farm gate') RETURNING id");
    const people = await q("SELECT id FROM people ORDER BY id");

    const events: { person: number; gate: number; direction: string; at: number }[] = [];
    const today = istDayStart(istDate(now))!.getTime();
    for (let day = 7; day >= 0; day--) {
      people.forEach(({ id }, i) => {
        const n = i * 7 + day * 13; // fixed spread, so every seed looks the same
        if (n % 6 === 0) return; // absent that day
        const gate = gates[n % 5 < 3 ? 0 : n % 5 === 3 ? 1 : 2].id;
        const start = today - day * 86_400_000;
        const arrive = start + (7.5 * 60 + ((i * 17 + day * 11) % 150)) * 60_000;
        const leave = start + (16 * 60 + 30 + ((i * 23 + day * 7) % 150)) * 60_000;
        // The first person stays outside today so the first test scan is an entry.
        if (day === 0 && i === 0) return;
        for (const [direction, at] of [["in", arrive], ["out", leave]] as const)
          if (at < now.getTime() - 120_000) events.push({ person: id, gate, direction, at });
      });
    }
    events.sort((a, b) => a.at - b.at);
    // One statement, because a round trip per event takes minutes against a remote database.
    await q(
      `INSERT INTO events (person_id, gate_id, direction, source, at)
       SELECT person, gate, direction, 'scan', at FROM unnest($1::int[], $2::int[], $3::text[], $4::timestamptz[]) AS e(person, gate, direction, at) ORDER BY at`,
      [events.map((e) => e.person), events.map((e) => e.gate), events.map((e) => e.direction), events.map((e) => new Date(e.at).toISOString())],
    );
  });
}
