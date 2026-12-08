// Alle databronnen op een plek. Een nieuwe bron (ook een betaalde) komt hier als eigen module bij,
// met SourceMeta (naam, licentie, soort gegeven, periode, betrouwbaarheid), zonder dat de rest verandert.
import type { LocationData } from '../core.ts';
import { fetchNeighbourhood } from './cbs.ts';
import { fetchParcel } from './brk.ts';

export { fetchNeighbourhood } from './cbs.ts';
export { fetchParcel } from './brk.ts';

/** Verzamelt buurt-, gemeente- en perceelgegevens voor een punt. Een bron die faalt, wordt overgeslagen en gemeld. */
export async function fetchLocation(lon: number, lat: number): Promise<{ location: LocationData; failed: string[] }> {
  const failed: string[] = [];
  const [n, p] = await Promise.allSettled([fetchNeighbourhood(lon, lat), fetchParcel(lon, lat)]);
  const location: LocationData = { lon, lat, sources: [] };
  if (n.status === 'fulfilled') {
    Object.assign(location, { buurt: n.value.buurt, buurtStats: n.value.buurtStats, municipalityStats: n.value.municipalityStats });
    location.sources.push(...n.value.sources);
  } else failed.push('CBS buurtgegevens');
  if (p.status === 'fulfilled' && p.value.parcel) {
    location.parcel = p.value.parcel;
    location.sources.push(p.value.source!);
  } else if (p.status === 'rejected') failed.push('Kadastrale kaart');
  return { location, failed };
}
