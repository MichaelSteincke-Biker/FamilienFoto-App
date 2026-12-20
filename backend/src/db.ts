import Database from "better-sqlite3";
import { config } from "./config.js";

export const db = new Database(config.dbPath);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
  CREATE TABLE IF NOT EXISTS media (
    id TEXT PRIMARY KEY,
    original_name TEXT NOT NULL,
    stored_name TEXT NOT NULL UNIQUE,
    mime_type TEXT NOT NULL,
    media_type TEXT NOT NULL CHECK (media_type IN ('image', 'video')),
    size_bytes INTEGER NOT NULL,
    sha256 TEXT NOT NULL UNIQUE,
    taken_at TEXT NOT NULL,
    latitude REAL,
    longitude REAL,
    uploaded_by TEXT,
    uploaded_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS media_taken_at_idx ON media(taken_at DESC);
  CREATE INDEX IF NOT EXISTS media_location_idx ON media(latitude, longitude);
`);

export interface MediaRow {
  id: string;
  original_name: string;
  stored_name: string;
  mime_type: string;
  media_type: "image" | "video";
  size_bytes: number;
  sha256: string;
  taken_at: string;
  latitude: number | null;
  longitude: number | null;
  uploaded_by: string | null;
  uploaded_at: string;
}

export const findMediaByHash = db.prepare(
  "SELECT id, original_name, taken_at FROM media WHERE sha256 = ?",
);

export const findMediaById = db.prepare("SELECT * FROM media WHERE id = ?");

export const insertMedia = db.prepare(`
  INSERT INTO media (
    id, original_name, stored_name, mime_type, media_type, size_bytes,
    sha256, taken_at, latitude, longitude, uploaded_by, uploaded_at
  ) VALUES (
    @id, @original_name, @stored_name, @mime_type, @media_type, @size_bytes,
    @sha256, @taken_at, @latitude, @longitude, @uploaded_by, @uploaded_at
  )
`);

export function getMedia(options: {
  year?: number;
  month?: number;
  withoutLocation?: boolean;
  ids?: string[];
}): MediaRow[] {
  const clauses: string[] = [];
  const values: (string | number | null)[] = [];

  if (options.year !== undefined) {
    const start = `${options.year}-01-01T00:00:00.000Z`;
    const end = `${options.year + 1}-01-01T00:00:00.000Z`;
    clauses.push("taken_at >= ? AND taken_at < ?");
    values.push(start, end);
  }
  if (options.month !== undefined && options.year !== undefined) {
    const start = `${options.year}-${String(options.month).padStart(2, "0")}-01T00:00:00.000Z`;
    const nextMonth = new Date(Date.UTC(options.year, options.month, 1));
    clauses.push("taken_at >= ? AND taken_at < ?");
    values.push(start, nextMonth.toISOString());
  }
  if (options.withoutLocation) {
    clauses.push("(latitude IS NULL OR longitude IS NULL)");
  }
  if (options.ids) {
    if (options.ids.length === 0) return [];
    clauses.push(`id IN (${options.ids.map(() => "?").join(",")})`);
    values.push(...options.ids);
  }

  const where = clauses.length > 0 ? `WHERE ${clauses.join(" AND ")}` : "";
  return db
    .prepare(`SELECT * FROM media ${where} ORDER BY taken_at DESC, id`)
    .all(...values) as MediaRow[];
}
