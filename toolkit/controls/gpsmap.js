// Draws the GPS area as a plain map in metres: no map library, no tiles, nothing fetched.
// North is up. The centre is in the middle.

// A small compass dial in the corner: north at the top, the needle points the way the phone faces.
export function drawDial(ctx, w, heading) {
  const cx = w - 66;
  const cy = 66;
  const r = 44;
  ctx.save();
  ctx.setLineDash([]);
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#111111';
  ctx.font = '16px ui-monospace, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const [letter, angle] of [['N', 0], ['E', 90], ['S', 180], ['W', 270]]) {
    const a = (angle * Math.PI) / 180;
    ctx.fillText(letter, cx + Math.sin(a) * (r + 13), cy - Math.cos(a) * (r + 13));
  }
  const turn = (heading * Math.PI) / 180;
  const at = (len, side = 0) => [cx + Math.sin(turn) * len + Math.cos(turn) * side, cy - Math.cos(turn) * len + Math.sin(turn) * side];
  ctx.beginPath(); // the head is solid, the tail is an outline
  ctx.moveTo(...at(r - 5));
  ctx.lineTo(...at(-6, 9));
  ctx.lineTo(...at(-6, -9));
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(...at(-6, 9));
  ctx.lineTo(...at(-(r - 12)));
  ctx.lineTo(...at(-6, -9));
  ctx.stroke();
  ctx.restore();
}

export function drawMap(canvas, view, heading = null) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = ctx.fillStyle = '#111111';
  ctx.font = '14px ui-monospace, monospace';
  ctx.lineWidth = 1;
  if (!view) {
    ctx.textAlign = 'center';
    ctx.fillText('Start GPS to see the map', w / 2, h / 2);
    if (heading !== null) drawDial(ctx, w, heading);
    return;
  }
  let reach = view.size;
  if (view.here) reach = Math.max(reach, Math.abs(view.here[0]), Math.abs(view.here[1]));
  for (const z of view.zones) reach = Math.max(reach, Math.abs(z.at[0]) + z.radius, Math.abs(z.at[1]) + z.radius);
  const scale = (Math.min(w, h) / 2 - 12) / reach;
  const X = (east) => w / 2 + east * scale;
  const Y = (north) => h / 2 - north * scale;

  ctx.setLineDash([4, 4]);
  ctx.strokeRect(X(-view.size), Y(view.size), 2 * view.size * scale, 2 * view.size * scale);
  ctx.setLineDash([]);
  ctx.beginPath(); // the centre
  ctx.moveTo(w / 2 - 6, h / 2); ctx.lineTo(w / 2 + 6, h / 2);
  ctx.moveTo(w / 2, h / 2 - 6); ctx.lineTo(w / 2, h / 2 + 6);
  ctx.stroke();

  ctx.textAlign = 'center';
  for (const z of view.zones) {
    ctx.beginPath();
    ctx.arc(X(z.at[0]), Y(z.at[1]), z.radius * scale, 0, Math.PI * 2);
    ctx.globalAlpha = z.inside ? 0.35 : 0.08;
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.stroke();
    ctx.fillText(z.name, X(z.at[0]), Y(z.at[1]) + 4);
  }
  if (view.here) {
    const [x, y] = [X(view.here[0]), Y(view.here[1])];
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, Math.PI * 2);
    ctx.fill();
    if (heading !== null) { // a line out from the dot, the way the phone points (north is up)
      const turn = (heading * Math.PI) / 180;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + Math.sin(turn) * 22, y - Math.cos(turn) * 22);
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.lineWidth = 1;
    }
  }
  if (heading !== null) drawDial(ctx, w, heading);
}
