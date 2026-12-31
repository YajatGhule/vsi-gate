import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("base64url");
export const sha256 = (data: string) => createHash("sha256").update(data).digest("hex");
// Hashing first gives equal lengths, so the comparison leaks neither content nor length.
export const safeEqual = (a: string, b: string) =>
  timingSafeEqual(createHash("sha256").update(a).digest(), createHash("sha256").update(b).digest());

export const qrSig = (secret: string, gate: number, window: number) => hmac(secret, `qr:${gate}:${window}`).slice(0, 22);
export const qrText = (secret: string, gate: number, window: number) => `VSI-${gate}-${window}-${qrSig(secret, gate, window)}`;
export const screenKey = (secret: string, gate: number, version: number) => hmac(secret, `screen:${gate}:${version}`);

export function normalizePhone(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const m = /^(?:\+91|91|0)?([6-9]\d{9})$/.exec(input.replace(/[\s-]/g, ""));
  return m ? "+91" + m[1] : null;
}

// India has no daylight saving, so a fixed offset is exact.
const IST = 330 * 60_000;
export const istDate = (t: Date) => new Date(t.getTime() + IST).toISOString().slice(0, 10);
export const istDateTime = (t: Date) => new Date(t.getTime() + IST).toISOString().slice(0, 19).replace("T", " ");

/** Start of a YYYY-MM-DD Kolkata day, or null when it is not a real date. */
export function istDayStart(day: string): Date | null {
  const d = new Date(`${day}T00:00:00+05:30`);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) && !Number.isNaN(d.getTime()) && istDate(d) === day ? d : null;
}

/** RFC 4180 records with the line each one starts on. Blank lines are dropped. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [], cell = "", quoted = false, line = 1, start = 1;
  const src = text.replace(/^\uFEFF/, "") + "\n";
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === "\n") line++;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (src[i + 1] === '"') cell += src[++i];
      else quoted = false;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") (cells.push(cell), (cell = ""));
    else if (c === "\n") {
      cells.push(cell);
      if (cells.some((x) => x.trim())) rows.push({ line: start, cells });
      (cells = []), (cell = ""), (start = line);
    } else if (c !== "\r") cell += c;
  }
  // An unclosed quote swallows the rest of the file, so report where it began.
  if (quoted) rows.push({ line: start, cells: [] });
  return rows;
}

export function csvCell(value: unknown): string {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return `"${s.replaceAll('"', '""')}"`;
}
