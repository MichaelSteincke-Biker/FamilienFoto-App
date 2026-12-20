import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import sharp from "sharp";
import { config } from "./config.js";
import type { MediaRow } from "./db.js";

export const thumbnailPath = (id: string) =>
  resolve(config.cachePath, "thumbnails", `${id}.webp`);

export const originalPath = (storedName: string) =>
  resolve(config.storagePath, storedName);

export async function hashFile(path: string): Promise<string> {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest("hex");
}

export async function createThumbnail(inputPath: string, id: string): Promise<void> {
  await sharp(inputPath, { failOn: "none" })
    .rotate()
    .resize({ width: 640, height: 640, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 78 })
    .toFile(thumbnailPath(id));
}

export function toPublicMedia(row: MediaRow) {
  return {
    id: row.id,
    name: row.original_name,
    type: row.media_type,
    mimeType: row.mime_type,
    size: row.size_bytes,
    takenAt: row.taken_at,
    latitude: row.latitude,
    longitude: row.longitude,
    uploadedBy: row.uploaded_by,
    thumbnailUrl: row.media_type === "image" ? `/api/media/${row.id}/thumbnail` : null,
    fileUrl: `/api/media/${row.id}/file`,
  };
}
