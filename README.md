# Familienfotos

Eine lokale Familien-Foto-App als PWA für ein vertrauenswürdiges Heimnetzwerk. Alle Familienmitglieder sehen dieselbe Galerie; in Version 1 gibt es weder Login noch Berechtigungsmodell.

## Projektstand

Der lauffähige Prototyp umfasst Upload, Galerie, Zeitfilter, EXIF-Auswertung, SQLite-Index, lokale Bild-Thumbnails und eine Leaflet-Karte mit OpenStreetMap. Der GPS-Import wurde mit einem Originalbild geprüft: EXIF-Koordinaten, Datenbankeintrag, API und Kartencluster stimmten überein.

Zuletzt verifiziert: 20.12.2026. Aktuelle Medienanzahl und GPS-Abdeckung hängen natürlich von den lokalen Dateien ab.

## Funktionen

- Mehrfach-Upload per Dateiauswahl oder Drag-and-drop; optionales Feld „Hochgeladen von“.
- JPG/JPEG, PNG, WEBP, MP4, MOV und WEBM; maximal 50 Dateien pro Upload, 500 MB pro Datei.
- SHA-256-Dublettenprüfung mit Rückmeldung zum bereits vorhandenen Medium.
- Aufnahmedatum aus EXIF, andernfalls Dateidatum; EXIF-GPS wird validiert. Ungültige Standortdaten werden nicht als Kartenmarker gespeichert.
- SQLite-Metadatenindex, lokale Bild-Thumbnails mit Sharp und Streaming der Originale.
- Galerie mit Jahres-/Monatsfiltern, Lightbox und Standortfilter.
- Serverseitige Standortcluster (Nähe bis etwa 15 km) auf Leaflet/OpenStreetMap.
- PWA mit Manifest und Service Worker.

## Technik und Struktur

```text
backend/       Express + TypeScript, SQLite, Upload, EXIF, GPS, Cluster
frontend/      React + TypeScript + Vite, PWA, Leaflet
storage/       lokale Originale (wird nicht eingecheckt)
cache/         SQLite, Upload-Zwischenstände und Thumbnails (wird nicht eingecheckt)
.env.example   Beispielkonfiguration
```

Wichtige Backend-Bausteine:

- `backend/src/index.ts` – API, Upload und Medienverarbeitung
- `backend/src/db.ts` – SQLite-Schema und Medienabfragen
- `backend/src/clusters.ts` – GPS-Cluster
- `backend/src/config.ts` – `.env`-Konfiguration und Verzeichnisse
- `frontend/src/App.tsx` – Galerie, Filter, Upload, Lightbox und Karte
- `frontend/vite.config.ts` – Vite, PWA und API-Proxy

## Voraussetzungen und Start unter Windows

Benötigt werden Node.js und npm. PowerShell kann `npm.ps1` wegen der Ausführungsrichtlinie blockieren; verwende dann `npm.cmd`.

Im Projektverzeichnis:

```powershell
cd C:\Users\<Benutzer>\Desktop\_Repos\FamilienFoto-App
Copy-Item .env.example .env   # nur beim ersten Einrichten
npm.cmd ci
npm.cmd run dev
```

Die App ist auf dem Entwicklungsrechner unter <http://localhost:5173> erreichbar. Backend und Frontend laufen gemeinsam; für getrennte Prozesse stehen `npm.cmd run dev:backend` und `npm.cmd run dev:frontend` zur Verfügung.

Produktionsbuild und TypeScript-Prüfung:

```powershell
npm.cmd run build
```

## Zugriff im Heimnetz und PWA

Vite und Backend binden standardmäßig an `0.0.0.0`; Vite leitet `/api` an das Backend auf Port `3001` weiter. Ermittle mit `ipconfig` die IPv4-Adresse des Rechners und öffne auf einem Smartphone im selben WLAN:

```text
http://<IPv4-Adresse-des-Rechners>:5173
```

Falls Windows nachfragt, Node.js den Zugriff im **privaten** Netzwerk erlauben. Die PWA kann anschließend – abhängig vom Browser – zum Startbildschirm hinzugefügt werden. Die App-Daten liegen lokal; OpenStreetMap-Kartenkacheln benötigen jedoch eine Internetverbindung.

## Konfiguration und Datensicherheit

`STORAGE_PATH`, `CACHE_PATH`, `DB_PATH`, `HOST` und `PORT` werden über `.env` konfiguriert. Relative Pfade beziehen sich auf das Repository. Die Beispielwerte sind:

```dotenv
STORAGE_PATH=./storage/originals
CACHE_PATH=./cache
DB_PATH=./cache/familienfotos.sqlite
HOST=0.0.0.0
PORT=3001
```

Für einen späteren Umzug der Originale auf ein FRITZ!Box-NAS kann `STORAGE_PATH` auf den erreichbaren SMB/UNC-Pfad zeigen. `CACHE_PATH` und `DB_PATH` sollen dabei lokal auf dem Windows-Rechner bleiben. Vor dem Umzug Zugriffsrechte, Erreichbarkeit und ein Backup testen.

`.env`, Originale, Cache, Datenbank, Abhängigkeiten und Build-Ausgaben sind in `.gitignore` ausgeschlossen. Keine privaten Fotos oder `.env`-Dateien zu Git hinzufügen. Die Anwendung hat keinen Login und keine Zugriffskontrolle: nur in einem vertrauenswürdigen Heimnetz betreiben und nicht per Router-Portfreigabe öffentlich machen.

## API-Überblick

- `GET /api/health` – Backend-Status
- `GET /api/media` – Galerie; unterstützt unter anderem Jahres-, Monats-, Standort- und ID-Filter
- `GET /api/years` – vorhandene Aufnahmejahre
- `GET /api/clusters` – Mediencluster mit GPS
- `POST /api/upload` – Upload als multipart-Formular (`files`, optional `uploadedBy`)

## Nächste sinnvolle Schritte

1. Mit mehreren unveränderten Originalbildern von unterschiedlichen Geräten EXIF/GPS testen und Upload-Warnungen vergleichen.
2. Medienindex und Upload bei größeren Sammlungen testen; vor Änderungen an `storage/` oder `cache/` ein Backup erstellen.
3. SMB-NAS-Pfad für `STORAGE_PATH` testen, ohne Datenbank und Cache auf die Freigabe zu verschieben.
4. Vor Nutzung außerhalb eines isolierten Heimnetzes Authentifizierung, Berechtigungen und HTTPS ergänzen.
