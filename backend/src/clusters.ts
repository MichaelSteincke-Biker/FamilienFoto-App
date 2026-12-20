import type { MediaRow } from "./db.js";

const MAX_DISTANCE_KM = 15;

function distanceKm(a: MediaRow, b: MediaRow): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDifference = radians(b.latitude! - a.latitude!);
  const longitudeDifference = radians(b.longitude! - a.longitude!);
  const value =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(a.latitude!)) *
      Math.cos(radians(b.latitude!)) *
      Math.sin(longitudeDifference / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

export function clusterMedia(rows: MediaRow[]) {
  const located = rows.filter(
    (row) => row.latitude !== null && row.longitude !== null,
  );
  const remaining = new Set(located.map((row) => row.id));
  const byId = new Map(located.map((row) => [row.id, row]));
  const clusters: {
    id: string;
    latitude: number;
    longitude: number;
    count: number;
    mediaIds: string[];
  }[] = [];

  while (remaining.size > 0) {
    const firstId = remaining.values().next().value as string;
    const queue = [byId.get(firstId)!];
    remaining.delete(firstId);
    const members: MediaRow[] = [];

    while (queue.length > 0) {
      const current = queue.pop()!;
      members.push(current);
      for (const candidateId of [...remaining]) {
        const candidate = byId.get(candidateId)!;
        if (distanceKm(current, candidate) <= MAX_DISTANCE_KM) {
          remaining.delete(candidateId);
          queue.push(candidate);
        }
      }
    }

    const latitude =
      members.reduce((sum, member) => sum + member.latitude!, 0) / members.length;
    const longitude =
      members.reduce((sum, member) => sum + member.longitude!, 0) / members.length;
    clusters.push({
      id: members[0].id,
      latitude,
      longitude,
      count: members.length,
      mediaIds: members.map((member) => member.id),
    });
  }

  return clusters;
}
