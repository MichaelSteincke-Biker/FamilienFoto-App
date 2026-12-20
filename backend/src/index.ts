import express from "express";
import multer from "multer";
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import {
  copyFile,
  mkdir,
  readFile,
  stat,
  unlink,
} from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { basename, extname, resolve } from "node:path";
import exifr from "exifr";
import { config } from "./config.js";
import {
  db,
  findMediaByHash,
  findMediaById,
  getMedia,
  insertMedia,
  type MediaRow,
} from "./db.js";
import { clusterMedia } from "./clusters.js";
import {
  createThumbnail,
  hashFile,
  originalPath,
  thumbnailPath,
  toPublicMedia,
} from "./media.js";

const app = express();
const uploadDirectory = resolve(config.cachePath, "uploads");
const imageTypes = new Set([".jpg", ".jpeg", ".png", ".webp"]);
const videoTypes = new Set([".mp4", ".mov", ".webm"]);
const acceptedMimeTypes = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "video/mp4",
  "video/quicktime",
  "video/webm",
  "application/octet-stream",
]);

async function removeStagedFile(path: string): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      await unlink(path);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "ENOENT") return;
      if (!["EBUSY", "EPERM", "EACCES"].includes(code ?? "") || attempt === 4) {
        throw error;
      }
      await delay(100 * (attempt + 1));
    }
  }
}

await mkdir(uploadDirectory, { recursive: true });

const uploader = multer({
  storage: multer.diskStorage({
    destination: uploadDirectory,
    filename: (_request, _file, callback) => callback(null, randomUUID()),
  }),
  limits: { fileSize: 500 * 1024 * 1024, files: 50 },
  fileFilter: (_request, file, callback) => {
    const extension = extname(file.originalname).toLowerCase();
    if (
      !(imageTypes.has(extension) || videoTypes.has(extension)) ||
      !acceptedMimeTypes.has(file.mimetype.toLowerCase())
    ) {
      callback(new Error(`Nicht unterstütztes Dateiformat: ${file.originalname}`));
      return;
    }
    callback(null, true);
  },
});

app.get("/api/health", (_request, response) => {
  response.json({ status: "ok" });
});

app.get("/api/media", (request, response) => {
  const year = request.query.year ? Number(request.query.year) : undefined;
  const month = request.query.month ? Number(request.query.month) : undefined;
  if (
    (year !== undefined && (!Number.isInteger(year) || year < 1900 || year > 2200)) ||
    (month !== undefined &&
      (!Number.isInteger(month) || month < 1 || month > 12)) ||
    (month !== undefined && year === undefined)
  ) {
    response.status(400).json({ error: "Ungültiger Jahres- oder Monatsfilter." });
    return;
  }

  const ids = typeof request.query.ids === "string"
    ? request.query.ids.split(",").filter(Boolean).slice(0, 1000)
    : undefined;
  const items = getMedia({
    year,
    month,
    withoutLocation: request.query.withoutLocation === "true",
    ids,
  });
  response.json({ items: items.map(toPublicMedia) });
});

app.get("/api/years", (_request, response) => {
  const years = db
    .prepare(
      "SELECT DISTINCT CAST(strftime('%Y', taken_at) AS INTEGER) AS year FROM media ORDER BY year DESC",
    )
    .all() as { year: number }[];
  response.json({ years: years.map((item) => item.year) });
});

app.get("/api/clusters", (_request, response) => {
  const rows = db
    .prepare(
      "SELECT id, latitude, longitude FROM media WHERE latitude IS NOT NULL AND longitude IS NOT NULL ORDER BY taken_at DESC",
    )
    .all() as MediaRow[];
  response.json({ clusters: clusterMedia(rows) });
});

app.post("/api/upload", (request, response, next) => {
  uploader.array("files", 50)(request, response, (error) => {
    if (error) {
      response.status(400).json({
        error:
          error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
            ? "Eine Datei überschreitet das Limit von 500 MB."
            : error.message,
      });
      return;
    }
    void processUpload(request, response).catch(next);
  });
});

async function processUpload(
  request: express.Request,
  response: express.Response,
): Promise<void> {
  const files = (request.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) {
    response.status(400).json({ error: "Bitte mindestens eine unterstützte Datei auswählen." });
    return;
  }

  const uploadedBy =
    typeof request.body.uploadedBy === "string"
      ? request.body.uploadedBy.trim().slice(0, 80) || null
      : null;
  const results: {
    status: "uploaded" | "duplicate" | "error";
    name: string;
    media?: ReturnType<typeof toPublicMedia>;
    existing?: { id: string; name: string; takenAt: string };
    error?: string;
    warning?: string;
  }[] = [];

  for (const file of files) {
    let hash = "";
    let id: string | null = null;
    let destination: string | null = null;
    try {
      const extension = extname(file.originalname).toLowerCase();
      const mediaType = imageTypes.has(extension) ? "image" : "video";
      hash = await hashFile(file.path);
      const duplicate = findMediaByHash.get(hash) as
        | { id: string; original_name: string; taken_at: string }
        | undefined;

      if (duplicate) {
        await removeStagedFile(file.path);
        results.push({
          status: "duplicate",
          name: file.originalname,
          existing: {
            id: duplicate.id,
            name: duplicate.original_name,
            takenAt: duplicate.taken_at,
          },
        });
        continue;
      }

      id = randomUUID();
      const storedName = `${id}${extension}`;
      const fileStats = await stat(file.path);
      let takenAt = fileStats.mtime.toISOString();
      let latitude: number | null = null;
      let longitude: number | null = null;
      let metadataWarning: string | undefined;

      if (mediaType === "image") {
        try {
          const imageData = await readFile(file.path);
          const metadata = await exifr.parse(imageData);
          const exifDate = metadata?.DateTimeOriginal ?? metadata?.CreateDate;
          if (exifDate instanceof Date && !Number.isNaN(exifDate.getTime())) {
            takenAt = exifDate.toISOString();
          }
          if (
            Number.isFinite(metadata?.latitude) &&
            Number.isFinite(metadata?.longitude) &&
            metadata.latitude >= -90 &&
            metadata.latitude <= 90 &&
            metadata.longitude >= -180 &&
            metadata.longitude <= 180
          ) {
            latitude = metadata.latitude;
            longitude = metadata.longitude;
          } else if (
            metadata &&
            ("GPSLatitude" in metadata || "GPSLongitude" in metadata)
          ) {
            metadataWarning =
              "GPS-Felder sind vorhanden, enthalten aber keine gültigen Koordinaten. Das Bild erscheint ohne Standort.";
          }
        } catch (error) {
          metadataWarning =
            "EXIF-Daten konnten nicht gelesen werden; Aufnahmezeit und Standort können fehlen.";
          console.warn(
            `EXIF-Metadaten von ${file.originalname} konnten nicht gelesen werden; Dateidatum wird verwendet.`,
            error,
          );
        }
      }

      destination = originalPath(storedName);
      if (mediaType === "image") await createThumbnail(file.path, id);
      await copyFile(file.path, destination);
      const inserted = insertMedia.run({
        id,
        original_name: basename(file.originalname),
        stored_name: storedName,
        mime_type: file.mimetype,
        media_type: mediaType,
        size_bytes: file.size,
        sha256: hash,
        taken_at: takenAt,
        latitude,
        longitude,
        uploaded_by: uploadedBy,
        uploaded_at: new Date().toISOString(),
      });
      if (inserted.changes !== 1) throw new Error("Die Datei konnte nicht indexiert werden.");
      const row = findMediaById.get(id) as MediaRow;
      results.push({
        status: "uploaded",
        name: file.originalname,
        media: toPublicMedia(row),
        warning: metadataWarning,
      });
      try {
        await removeStagedFile(file.path);
      } catch (cleanupError) {
        console.error(`Temporäre Upload-Datei konnte nicht entfernt werden: ${file.path}`, cleanupError);
      }
    } catch (error) {
      for (const path of [
        destination,
        file.path,
        id ? thumbnailPath(id) : null,
      ]) {
        if (!path) continue;
        try {
          await unlink(path);
        } catch (cleanupError) {
          if ((cleanupError as NodeJS.ErrnoException).code !== "ENOENT") {
            console.error(`Temporäre Datei konnte nicht entfernt werden: ${path}`, cleanupError);
          }
        }
      }
      if (
        error instanceof Error &&
        error.message.includes("UNIQUE constraint failed: media.sha256")
      ) {
        const concurrentDuplicate = findMediaByHash.get(hash) as
          | { id: string; original_name: string; taken_at: string }
          | undefined;
        results.push({
          status: "duplicate",
          name: file.originalname,
          existing: concurrentDuplicate
            ? {
                id: concurrentDuplicate.id,
                name: concurrentDuplicate.original_name,
                takenAt: concurrentDuplicate.taken_at,
              }
            : undefined,
        });
      } else {
        results.push({
          status: "error",
          name: file.originalname,
          error: error instanceof Error ? error.message : "Datei konnte nicht gespeichert werden.",
        });
      }
    }
  }

  response.status(results.some((result) => result.status === "error") ? 207 : 200).json({ results });
}

function lookupMedia(id: string): MediaRow | undefined {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
  return findMediaById.get(id) as MediaRow | undefined;
}

app.get("/api/media/:id/thumbnail", async (request, response) => {
  const media = lookupMedia(request.params.id);
  if (!media || media.media_type !== "image") {
    response.status(404).json({ error: "Vorschaubild nicht gefunden." });
    return;
  }
  try {
    await stat(thumbnailPath(media.id));
    response.type("image/webp").sendFile(thumbnailPath(media.id));
  } catch {
    response.status(404).json({ error: "Vorschaubild nicht gefunden." });
  }
});

app.get("/api/media/:id/file", (request, response) => {
  const media = lookupMedia(request.params.id);
  if (!media) {
    response.status(404).json({ error: "Datei nicht gefunden." });
    return;
  }
  response.type(media.mime_type);
  response.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(media.original_name)}`);
  createReadStream(originalPath(media.stored_name))
    .on("error", () => {
      if (!response.headersSent) response.status(404).json({ error: "Datei nicht gefunden." });
      else response.destroy();
    })
    .pipe(response);
});

app.use(
  (error: unknown, _request: express.Request, response: express.Response, _next: express.NextFunction) => {
    console.error(error);
    response.status(500).json({
      error: error instanceof Error ? error.message : "Ein interner Fehler ist aufgetreten.",
    });
  },
);

app.listen(config.port, config.host, () => {
  console.log(`Familienfoto-API läuft auf http://${config.host}:${config.port}`);
});
