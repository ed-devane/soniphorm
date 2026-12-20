// GPS: where you are inside a square area around a chosen centre.
// Local flat-metres maths and smoothing follow Carrickfin's geo.js and
// smoothing.js.

const M_PER_DEG = 6371008.8 * Math.PI / 180;

export const metresFrom = (centre, at) => [
  (at.longitude - centre.longitude) * M_PER_DEG * Math.cos(centre.latitude * Math.PI / 180), // east
  (at.latitude - centre.latitude) * M_PER_DEG, // north
];

const clamp = (v) => Math.min(1, Math.max(0, v));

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

  function update() {
    if (!emit || !smooth) return;
    const [east, north] = metresFrom(centre, smooth);
    const values = gpsValues(east, north, gps.size);
    for (const [id, value] of Object.entries(values)) {
      if (id === 'gps.near' && value === near) continue;
      if (id === 'gps.near') near = value;
      emit(id, value);
    }
    report(`${Math.round(Math.abs(east))} m ${east < 0 ? 'west' : 'east'}, ` +
      `${Math.round(Math.abs(north))} m ${north < 0 ? 'south' : 'north'} of centre ` +
      `(accurate to about ${Math.round(latest.accuracy)} m)`);
  }

  const gps = {
    id: 'gps',
    name: 'GPS position',
    size: 30,
    signals: [
      { id: 'gps.east', label: 'West to east' },
      { id: 'gps.north', label: 'South to north' },
      { id: 'gps.distance', label: 'Distance' },
      { id: 'gps.speed', label: 'Speed' },
      { id: 'gps.near', label: 'Near centre' },
    ],
    start(send, { status }) {
      emit = send;
      report = status;
      centre = smooth = latest = null;
      if (!navigator.geolocation) throw new Error('This browser has no location.');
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
