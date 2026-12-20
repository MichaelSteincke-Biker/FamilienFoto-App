import dotenv from "dotenv";
import { mkdirSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
dotenv.config({ path: resolve(appRoot, ".env") });

function configuredPath(value: string | undefined, fallback: string): string {
  const path = value?.trim() || fallback;
  return isAbsolute(path) ? path : resolve(appRoot, path);
}

export const config = {
  host: process.env.HOST?.trim() || "0.0.0.0",
  port: Number.parseInt(process.env.PORT || "3001", 10),
  storagePath: configuredPath(process.env.STORAGE_PATH, "./storage/originals"),
  cachePath: configuredPath(process.env.CACHE_PATH, "./cache"),
  dbPath: configuredPath(process.env.DB_PATH, "./cache/familienfotos.sqlite"),
};

if (!Number.isInteger(config.port) || config.port < 1 || config.port > 65535) {
  throw new Error("PORT muss eine gültige Portnummer zwischen 1 und 65535 sein.");
}

mkdirSync(config.storagePath, { recursive: true });
mkdirSync(resolve(config.cachePath, "thumbnails"), { recursive: true });
mkdirSync(resolve(config.cachePath, "uploads"), { recursive: true });
mkdirSync(dirname(config.dbPath), { recursive: true });
