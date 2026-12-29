import type { Parcel } from '../../shared/types.ts';

const RECENT_MS = 3 * 24 * 3_600_000;

export interface Shelves { fresh: Parcel[]; older: Parcel[]; filed: Parcel[] }

/** Only recent work asks for attention. What was left lying longer stays reachable, but does not count. */
export function shelves(parcels: readonly Parcel[], now = Date.now()): Shelves {
  const waiting = parcels.filter((p) => p.filed === null);
  return { fresh: waiting.filter((p) => now - p.at < RECENT_MS), older: waiting.filter((p) => now - p.at >= RECENT_MS), filed: parcels.filter((p) => p.filed !== null) };
}
