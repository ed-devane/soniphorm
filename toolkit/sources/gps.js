import { createCompass } from './compass.js?v=40';

// GPS: where you are inside a square area around a chosen centre, which way you face,
// and which of your named circles (zones) you are in.
// Local flat-metres maths and smoothing follow Carrickfin's geo.js and
// smoothing.js.

const M_PER_DEG = 6371008.8 * Math.PI / 180;

export const metresFrom = (centre, at) => [
  (at.longitude - centre.longitude) * M_PER_DEG * Math.cos(centre.latitude * Math.PI / 180), // east
  (at.latitude - centre.latitude) * M_PER_DEG, // north
];

const clamp = (v) => Math.min(1, Math.max(0, v));

export const MAX_ZONES = 6;
export const MIN_RADIUS = 5; // GPS is only good to a few metres, so smaller circles just flicker

// A zone is { name, latitude, longitude, radius (metres) }. Once inside, you have to go a fifth
// further out to leave, so a wobbling reading at the edge doesn't flutter the trigger.
export const zoneState = (wasInside, distance, radius) => (wasInside ? distance <= radius * 1.2 : distance <= radius);

// Distance runs from 0 at the middle to 1 at four times the radius or further.
export const zoneDistance = (distance, radius) => clamp(distance / (radius * 4));

export const zoneIds = (n) => [`gps.zone${n + 1}`, `gps.zone${n + 1}d`];

// size: metres from the centre to the edge of the area.
export function gpsValues(east, north, size) {
  const distance = Math.hypot(east, north);
  return {
    'gps.east': clamp(0.5 + east / (2 * size)),
    'gps.north': clamp(0.5 + north / (2 * size)),
    'gps.distance': clamp(distance / size),
    'gps.near': distance <= size / 4 ? 1 : 0,
  };
}

export function createGps() {
  let watch = null;
  let centre = null;
  let latest = null;
  let smooth = null;
  let emit = null;
  let report = null;
  let near = 0;
  let zones = [];
  let inside = [];

  function update() {
    if (!emit || !smooth) return;
    const [east, north] = metresFrom(centre, smooth);
    const values = gpsValues(east, north, gps.size);
    for (const [id, value] of Object.entries(values)) {
      if (id === 'gps.near' && value === near) continue;
      if (id === 'gps.near') near = value;
      emit(id, value);
    }
    zones.forEach((zone, n) => {
      const [at, dist] = metresFrom(zone, smooth);
      const d = Math.hypot(at, dist);
      const now = zoneState(inside[n], d, zone.radius);
      const [inId, distId] = zoneIds(n);
      inside[n] = now;
      emit(inId, now ? 1 : 0); // the router passes a trigger on only when it changes
      emit(distId, zoneDistance(d, zone.radius));
    });
    gps.onMove();
    report(`${Math.round(Math.abs(east))} m ${east < 0 ? 'west' : 'east'}, ` +
      `${Math.round(Math.abs(north))} m ${north < 0 ? 'south' : 'north'} of centre ` +
      `(accurate to about ${Math.round(latest.accuracy)} m)`);
  }

  const compass = createCompass();

  const gps = {
    id: 'gps',
    name: 'GPS position',
    size: 30,
    get signals() {
      return [
        { id: 'gps.east', label: 'West to east' },
        { id: 'gps.north', label: 'South to north' },
        { id: 'gps.distance', label: 'Distance' },
        { id: 'gps.speed', label: 'Speed' },
        { id: 'gps.near', label: 'Near centre' },
        { id: 'gps.heading', label: 'Compass: heading (jumps at zero)' },
        { id: 'gps.facing', label: 'Compass: facing zero' },
        ...zones.flatMap((zone, n) => {
          const [inId, distId] = zoneIds(n);
          return [{ id: inId, label: `${zone.name}: inside` }, { id: distId, label: `${zone.name}: distance` }];
        }),
      ];
    },
    get meters() { return gps.signals.slice(0, 3); }, // position and distance; the zones show on the map
    compass,
    onMove: () => {}, // told after each reading, for drawing the map
    get zones() { return zones; },
    setZones(next) {
      zones = next.slice(0, MAX_ZONES).map((z, i) => ({
        name: String(z.name || 'Zone ' + (i + 1)), latitude: Number(z.latitude), longitude: Number(z.longitude),
        radius: Math.max(MIN_RADIUS, Number(z.radius) || 10),
      })).filter((z) => Number.isFinite(z.latitude) && Number.isFinite(z.longitude));
      inside = zones.map(() => false);
      update();
    },
    // A zone where you stand now. False if there is no position yet or there are too many zones.
    addZoneHere(radius = 10) {
      if (!latest || zones.length >= MAX_ZONES) return false;
      gps.setZones([...zones, { name: 'Zone ' + (zones.length + 1), latitude: latest.latitude, longitude: latest.longitude, radius }]);
      return true;
    },
    // A zone at a chosen place, such as one picked on the map. False if there are too many.
    addZoneAt(latitude, longitude, radius = 10) {
      if (zones.length >= MAX_ZONES) return false;
      gps.setZones([...zones, { name: 'Zone ' + (zones.length + 1), latitude, longitude, radius }]);
      return true;
    },
    // Where things are now, in metres from the centre, for drawing.
    view() {
      if (!centre) return null;
      const there = smooth ? metresFrom(centre, smooth) : null;
      return {
        size: gps.size, here: there, centre, hereLL: smooth,
        zones: zones.map((z, n) => ({ name: z.name, latitude: z.latitude, longitude: z.longitude, radius: z.radius, at: metresFrom(centre, z), inside: inside[n] })),
      };
    },
    start(send, { status }) {
      emit = send;
      report = status;
      centre = smooth = latest = null;
      if (!navigator.geolocation) throw new Error('This browser has no location.');
      // The compass is asked first, straight from the tap. GPS carries on without it.
      compass.start(send).catch((error) => status(error.message + ' GPS carries on without it.'));
      status('Waiting for a position...');
      return new Promise((done, fail) => {
        watch = navigator.geolocation.watchPosition((position) => {
          latest = position.coords;
          const { latitude, longitude } = latest;
          centre ??= { latitude, longitude }; // first reading, until "Centre here"
          smooth = smooth
            ? { latitude: smooth.latitude + (latitude - smooth.latitude) * 0.7,
                longitude: smooth.longitude + (longitude - smooth.longitude) * 0.7 }
            : { latitude, longitude };
          emit('gps.speed', clamp((latest.speed || 0) / 3)); // full scale is a brisk jog
          update();
          done();
        }, (error) => {
          if (latest) return report('Position lost for a moment.');
          navigator.geolocation.clearWatch(watch);
          fail(new Error(error.code === 1 ? 'Location permission was refused.' : 'No position found.'));
        }, { enableHighAccuracy: true, maximumAge: 500, timeout: 20000 });
      });
    },
    stop() {
      navigator.geolocation.clearWatch(watch);
      compass.stop();
      for (let n = 0; n < zones.length; n++) if (inside[n]) { inside[n] = false; emit(zoneIds(n)[0], 0); }
      if (near) { near = 0; emit('gps.near', 0); }
      emit = null;
    },
    centreHere() {
      if (!latest) return false;
      centre = { latitude: latest.latitude, longitude: latest.longitude };
      smooth = { ...centre };
      update();
      return true;
    },
    resize(size) { gps.size = size; update(); },
  };
  return gps;
}
