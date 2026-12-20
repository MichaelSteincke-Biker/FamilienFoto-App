import {
  type ChangeEvent,
  type DragEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  CircleMarker,
  MapContainer,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";

interface MediaItem {
  id: string;
  name: string;
  type: "image" | "video";
  mimeType: string;
  size: number;
  takenAt: string;
  latitude: number | null;
  longitude: number | null;
  uploadedBy: string | null;
  thumbnailUrl: string | null;
  fileUrl: string;
}

interface PhotoCluster {
  id: string;
  latitude: number;
  longitude: number;
  count: number;
  mediaIds: string[];
}

interface UploadResult {
  status: "uploaded" | "duplicate" | "error";
  name: string;
  existing?: { id: string; name: string; takenAt: string };
  error?: string;
  warning?: string;
}

const months = Array.from({ length: 12 }, (_, index) =>
  new Intl.DateTimeFormat("de-DE", { month: "long" }).format(
    new Date(2024, index, 1),
  ),
);

function FitClusterBounds({ clusters }: { clusters: PhotoCluster[] }) {
  const map = useMap();

  useEffect(() => {
    if (clusters.length === 0) return;
    const bounds = clusters.map(
      (cluster) => [cluster.latitude, cluster.longitude] as [number, number],
    );
    map.fitBounds(bounds, { padding: [28, 28], maxZoom: 11 });
  }, [clusters, map]);

  return null;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("de-DE", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function App() {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [years, setYears] = useState<number[]>([]);
  const [clusters, setClusters] = useState<PhotoCluster[]>([]);
  const [year, setYear] = useState("");
  const [month, setMonth] = useState("");
  const [withoutLocation, setWithoutLocation] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[] | null>(null);
  const [selectedItem, setSelectedItem] = useState<MediaItem | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [uploadedBy, setUploadedBy] = useState("");
  const [uploadResults, setUploadResults] = useState<UploadResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  const loadMedia = useCallback(async () => {
    const query = new URLSearchParams();
    if (year) query.set("year", year);
    if (month) query.set("month", month);
    if (withoutLocation) query.set("withoutLocation", "true");
    if (selectedIds) query.set("ids", selectedIds.join(","));

    const [mediaResponse, yearsResponse, clusterResponse] = await Promise.all([
      fetch(`/api/media?${query.toString()}`),
      fetch("/api/years"),
      fetch("/api/clusters"),
    ]);
    for (const response of [mediaResponse, yearsResponse, clusterResponse]) {
      if (!response.ok) throw new Error("Die Fotodaten konnten nicht geladen werden.");
    }
    const [mediaData, yearsData, clusterData] = await Promise.all([
      mediaResponse.json() as Promise<{ items: MediaItem[] }>,
      yearsResponse.json() as Promise<{ years: number[] }>,
      clusterResponse.json() as Promise<{ clusters: PhotoCluster[] }>,
    ]);
    setItems(mediaData.items);
    setYears(yearsData.years);
    setClusters(clusterData.clusters);
  }, [year, month, withoutLocation, selectedIds]);

  useEffect(() => {
    setLoading(true);
    setError("");
    loadMedia()
      .catch((cause: unknown) =>
        setError(cause instanceof Error ? cause.message : "Laden fehlgeschlagen."),
      )
      .finally(() => setLoading(false));
  }, [loadMedia]);

  const groupedItems = useMemo(() => {
    const groups = new Map<string, MediaItem[]>();
    for (const item of items) {
      const date = new Date(item.takenAt);
      const key = new Intl.DateTimeFormat("de-DE", {
        month: "long",
        year: "numeric",
      }).format(date);
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    return [...groups.entries()];
  }, [items]);

  function addFiles(selection: FileList | File[]) {
    const accepted = Array.from(selection).filter((file) =>
      /\.(jpe?g|png|webp|mp4|mov|webm)$/i.test(file.name),
    );
    setFiles((current) => [...current, ...accepted]);
    if (accepted.length !== selection.length) {
      setError("Einige Dateien haben ein nicht unterstütztes Format.");
    }
  }

  function onFileChange(event: ChangeEvent<HTMLInputElement>) {
    if (event.target.files) addFiles(event.target.files);
    event.target.value = "";
  }

  function onDrop(event: DragEvent<HTMLElement>) {
    event.preventDefault();
    setDragging(false);
    addFiles(event.dataTransfer.files);
  }

  async function upload() {
    if (files.length === 0 || uploading) return;
    setUploading(true);
    setError("");
    setUploadResults([]);
    const formData = new FormData();
    for (const file of files) formData.append("files", file);
    if (uploadedBy.trim()) formData.append("uploadedBy", uploadedBy.trim());

    try {
      const response = await fetch("/api/upload", { method: "POST", body: formData });
      const data = (await response.json()) as
        | { results: UploadResult[] }
        | { error: string };
      if ("error" in data) throw new Error(data.error);
      setUploadResults(data.results);
      setFiles([]);
      setSelectedIds(null);
      await loadMedia();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Upload fehlgeschlagen.");
    } finally {
      setUploading(false);
    }
  }

  function selectCluster(cluster: PhotoCluster) {
    setSelectedIds((current) =>
      current?.length === cluster.mediaIds.length &&
      current.every((id) => cluster.mediaIds.includes(id))
        ? null
        : cluster.mediaIds,
    );
    setWithoutLocation(false);
  }

  function showCluster(cluster: PhotoCluster) {
    setSelectedIds(cluster.mediaIds);
    setWithoutLocation(false);
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#" aria-label="Familienfotos Startseite">
          <span className="brand-mark" aria-hidden="true">⌂</span>
          <span>Familienfotos</span>
        </a>
        <span className="topbar-note">Euer Zuhause, eure Erinnerungen</span>
      </header>

      <section
        className={`upload-panel${dragging ? " is-dragging" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <input
          ref={fileInput}
          className="visually-hidden"
          type="file"
          accept="image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm"
          multiple
          onChange={onFileChange}
        />
        <div className="upload-copy">
          <span className="eyebrow">EURE FAMILIENGALERIE</span>
          <h1>Erinnerungen teilen.</h1>
          <p>Fotos und kurze Videos sammeln – einfach für alle im Familien-WLAN.</p>
        </div>
        <div className="upload-controls">
          <label className="contributor-field">
            <span>Hochgeladen von</span>
            <input
              value={uploadedBy}
              onChange={(event) => setUploadedBy(event.target.value)}
              placeholder="Name (optional)"
              maxLength={80}
            />
          </label>
          <button
            type="button"
            className="button button-primary"
            onClick={() => fileInput.current?.click()}
          >
            <span aria-hidden="true">＋</span> Dateien auswählen
          </button>
        </div>
        <p className="drop-hint">Oder Dateien hier ablegen · JPG, PNG, WEBP, MP4, MOV, WEBM</p>
        {files.length > 0 && (
          <div className="selected-files">
            <span>{files.length} Datei{files.length === 1 ? "" : "en"} bereit</span>
            <button type="button" className="text-button" onClick={() => setFiles([])}>
              Auswahl löschen
            </button>
            <button
              type="button"
              className="button button-dark"
              disabled={uploading}
              onClick={() => void upload()}
            >
              {uploading ? "Wird hochgeladen …" : "Jetzt hochladen"}
            </button>
          </div>
        )}
      </section>

      {error && <p className="notice notice-error" role="alert">{error}</p>}
      {uploadResults.length > 0 && (
        <section className="upload-results" aria-live="polite">
          {uploadResults.map((result, index) => (
            <p key={`${result.name}-${index}`} className={`result-${result.status}`}>
              {result.status === "uploaded" && (
                <>
                  ✓ {result.name} hochgeladen
                  {result.warning && <span className="result-warning"> · {result.warning}</span>}
                </>
              )}
              {result.status === "duplicate" && (
                <>↻ {result.name} bereits vorhanden als „{result.existing?.name ?? result.name}“{result.existing ? ` · ${formatDate(result.existing.takenAt)}` : ""}</>
              )}
              {result.status === "error" && <>! {result.name}: {result.error}</>}
            </p>
          ))}
        </section>
      )}

      <section className="library-section">
        <div className="section-heading">
          <div>
            <span className="eyebrow">DIE SCHÖNEN MOMENTE</span>
            <h2>Familienalbum</h2>
          </div>
          <span className="media-count">{items.length} {items.length === 1 ? "Erinnerung" : "Erinnerungen"}</span>
        </div>

        <div className="filter-bar">
          <label className="filter-select">
            <span className="visually-hidden">Jahr auswählen</span>
            <select
              value={year}
              onChange={(event) => {
                setYear(event.target.value);
                setMonth("");
              }}
            >
              <option value="">Alle Jahre</option>
              {years.map((itemYear) => <option key={itemYear} value={itemYear}>{itemYear}</option>)}
            </select>
          </label>
          <div className="month-filters" aria-label="Nach Monat filtern">
            <button
              type="button"
              className={!month ? "filter-chip is-selected" : "filter-chip"}
              onClick={() => setMonth("")}
            >
              Alle Monate
            </button>
            {months.map((itemMonth, index) => (
              <button
                type="button"
                key={itemMonth}
                className={month === String(index + 1) ? "filter-chip is-selected" : "filter-chip"}
                onClick={() => setMonth(month === String(index + 1) ? "" : String(index + 1))}
              >
                {itemMonth}
              </button>
            ))}
          </div>
          <button
            type="button"
            className={withoutLocation ? "filter-chip location-chip is-selected" : "filter-chip location-chip"}
            aria-pressed={withoutLocation}
            onClick={() => {
              setWithoutLocation((value) => !value);
              setSelectedIds(null);
            }}
          >
            ◉ Ohne Standort
          </button>
        </div>

        <div className="map-card">
          <div className="map-heading">
            <div>
              <h3>Erinnerungen auf der Karte</h3>
              <p>Wähle einen Punkt, um die Fotos aus dieser Gegend anzusehen.</p>
            </div>
            {selectedIds && (
              <button className="text-button" type="button" onClick={() => setSelectedIds(null)}>
                Kartenfilter zurücksetzen
              </button>
            )}
          </div>
          {clusters.length > 0 ? (
            <MapContainer
              className="family-map"
              center={[51.1657, 10.4515]}
              zoom={5}
              scrollWheelZoom={false}
            >
              <FitClusterBounds clusters={clusters} />
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {clusters.map((cluster) => (
                <CircleMarker
                  key={cluster.id}
                  center={[cluster.latitude, cluster.longitude]}
                  radius={Math.min(10 + Math.log2(cluster.count) * 3, 22)}
                  pathOptions={{
                    color: "#fff",
                    weight: 3,
                    fillColor: "#517a68",
                    fillOpacity: 0.9,
                  }}
                  eventHandlers={{ click: () => selectCluster(cluster) }}
                >
                  <Popup>
                    <strong>{cluster.count} {cluster.count === 1 ? "Erinnerung" : "Erinnerungen"}</strong>
                    <br />
                    <button className="map-popup-button" onClick={() => showCluster(cluster)}>
                      Fotos hier ansehen
                    </button>
                  </Popup>
                </CircleMarker>
              ))}
            </MapContainer>
          ) : (
            <div className="map-empty">
              <span aria-hidden="true">⌖</span>
              <p>Sobald Fotos mit Standortdaten da sind, erscheinen sie hier.</p>
            </div>
          )}
        </div>

        {loading ? (
          <p className="empty-state">Erinnerungen werden geladen …</p>
        ) : groupedItems.length === 0 ? (
          <div className="empty-state">
            <span aria-hidden="true">▧</span>
            <h3>Hier ist noch Platz für Erinnerungen</h3>
            <p>Lade eure ersten Fotos hoch – sie erscheinen anschließend chronologisch hier.</p>
          </div>
        ) : (
          groupedItems.map(([group, groupItems]) => (
            <section className="month-group" key={group}>
              <div className="month-heading">
                <h3>{group}</h3>
                <span>{groupItems.length}</span>
              </div>
              <div className="media-grid">
                {groupItems.map((item) => (
                  <button
                    key={item.id}
                    className="media-card"
                    type="button"
                    onClick={() => setSelectedItem(item)}
                    aria-label={`${item.name}, ${formatDate(item.takenAt)}`}
                  >
                    {item.thumbnailUrl ? (
                      <img src={item.thumbnailUrl} alt="" loading="lazy" />
                    ) : (
                      <span className="video-placeholder" aria-hidden="true">▶</span>
                    )}
                    <span className="media-card-caption">
                      <span>{formatDate(item.takenAt)}</span>
                      {item.uploadedBy && <span>Von {item.uploadedBy}</span>}
                    </span>
                    {item.type === "video" && <span className="video-badge">▶ Video</span>}
                  </button>
                ))}
              </div>
            </section>
          ))
        )}
      </section>

      {selectedItem && (
        <div
          className="lightbox"
          role="dialog"
          aria-modal="true"
          aria-label={selectedItem.name}
          onClick={() => setSelectedItem(null)}
        >
          <button className="lightbox-close" onClick={() => setSelectedItem(null)} aria-label="Schließen">
            ×
          </button>
          <div className="lightbox-content" onClick={(event) => event.stopPropagation()}>
            {selectedItem.type === "video" ? (
              <video src={selectedItem.fileUrl} controls autoPlay playsInline />
            ) : (
              <img src={selectedItem.fileUrl} alt={selectedItem.name} />
            )}
            <p>{selectedItem.name} · {formatDate(selectedItem.takenAt)}</p>
          </div>
        </div>
      )}
    </main>
  );
}

export default App;
