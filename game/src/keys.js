// keys.js — keyboard and pointer state for the race.
//
// Driving keys: W / ArrowUp gas, S / ArrowDown brake & reverse,
// A D / arrows steer, Space handbrake. P pause, M mute, R restart,
// Enter confirm. The game reads a plain held-keys object each frame;
// menus read click points the same way.

export function createInput() {
  const held = {
    up: false, down: false, left: false, right: false, drift: false,
  };
  const pressed = new Set();
  let click = null;

  const driveKeys = {
    KeyW: 'up', ArrowUp: 'up',
    KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left',
    KeyD: 'right', ArrowRight: 'right',
    Space: 'drift',
  };

  window.addEventListener('keydown', (ev) => {
    const drive = driveKeys[ev.code];
    if (drive) {
      held[drive] = true;
      ev.preventDefault();
    }
    if (!ev.repeat) pressed.add(ev.code);
    if (ev.code === 'Space' || ev.code.startsWith('Arrow')) ev.preventDefault();
  });
  window.addEventListener('keyup', (ev) => {
    const drive = driveKeys[ev.code];
    if (drive) held[drive] = false;
  });
  window.addEventListener('blur', () => {
    held.up = held.down = held.left = held.right = held.drift = false;
  });

  return {
    held,
    click,
    // One-shot key test, consumed by the caller once per frame.
    takePress(code) {
      if (pressed.has(code)) {
        pressed.delete(code);
        return true;
      }
      return false;
    },
    clearPresses() {
      pressed.clear();
    },
    setClick(point) {
      click = point;
    },
    takeClick() {
      const c = click;
      click = null;
      return c;
    },
  };
}

// Maps a pointer event on the canvas to canvas coordinates (the canvas
// is CSS-scaled, so divide by the rendered size).
export function canvasPoint(canvas, ev) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((ev.clientX - rect.left) / rect.width) * canvas.width,
    y: ((ev.clientY - rect.top) / rect.height) * canvas.height,
  };
}
