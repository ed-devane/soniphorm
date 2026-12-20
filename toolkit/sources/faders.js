// Faders: on-screen sliders. Each one is a signal from 0 to 1.

export const MAX_FADERS = 8;

export function createFaders(container, send) {
  let count = 4;
  const values = [];

  function draw() {
    container.textContent = '';
    for (let i = 0; i < count; i++) {
      const wrap = document.createElement('div');
      wrap.className = 'fader-wrap';
      const slider = document.createElement('div');
      slider.className = 'fader';
      slider.setAttribute('role', 'slider');
      slider.setAttribute('aria-label', 'Fader ' + (i + 1));
      const fill = document.createElement('i');
      slider.append(fill);
      const show = () => {
        fill.style.height = Math.round((values[i] ?? 0) * 100) + '%';
        slider.setAttribute('aria-valuenow', Math.round((values[i] ?? 0) * 100));
      };
      const move = (e) => {
        const box = slider.getBoundingClientRect();
        values[i] = Math.min(1, Math.max(0, 1 - (e.clientY - box.top) / box.height));
        show();
        send('fader.' + (i + 1), values[i]);
      };
      slider.addEventListener('pointerdown', (e) => { slider.setPointerCapture(e.pointerId); move(e); });
      slider.addEventListener('pointermove', (e) => { if (slider.hasPointerCapture(e.pointerId)) move(e); });
      show();
      const label = document.createElement('span');
      label.textContent = i + 1;
      wrap.append(slider, label);
      container.append(wrap);
    }
  }

  const faders = {
    id: 'faders',
    name: 'Faders',
    get count() { return count; },
    get signals() {
      return Array.from({ length: count }, (_, i) => ({ id: 'fader.' + (i + 1), label: 'Fader ' + (i + 1) }));
    },
    setCount(n) {
      count = Math.min(MAX_FADERS, Math.max(1, n));
      draw();
    },
  };
  draw();
  return faders;
}
