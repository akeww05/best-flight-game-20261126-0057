// Skycrest Ridge — keyboard and mouse input.
// One job: turn raw key / pointer events into one clean control state the
// flight model reads each frame, plus edge-triggered "just pressed" keys.

export function createInput(canvas) {
  const keys = new Set();
  const pressed = new Set(); // keys pressed since the last frame was consumed
  const mouse = { x: 0.5, y: 0.5, down: false, inside: false, movedAt: 0 };
  let mouseSteer = false; // M toggles mouse steering

  function keyName(e) {
    return e.key.length === 1 ? e.key.toLowerCase() : e.key;
  }

  window.addEventListener('keydown', (e) => {
    const k = keyName(e);
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
    if (!keys.has(k)) pressed.add(k);
    keys.add(k);
  });
  window.addEventListener('keyup', (e) => keys.delete(keyName(e)));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - rect.left) / rect.width;
    mouse.y = (e.clientY - rect.top) / rect.height;
    mouse.inside = true;
    mouse.movedAt = performance.now();
  });
  canvas.addEventListener('pointerdown', (e) => {
    mouse.down = true;
    const rect = canvas.getBoundingClientRect();
    mouse.x = (e.clientX - rect.left) / rect.width;
    mouse.y = (e.clientY - rect.top) / rect.height;
  });
  window.addEventListener('pointerup', () => {
    mouse.down = false;
  });
  canvas.addEventListener('pointerleave', () => {
    mouse.inside = false;
  });

  return {
    mouse,
    get mouseSteer() {
      return mouseSteer;
    },
    toggleMouseSteer() {
      mouseSteer = !mouseSteer;
      return mouseSteer;
    },
    down(k) {
      return keys.has(k);
    },
    /** True once for the frame after the key went down. */
    wasPressed(k) {
      return pressed.has(k);
    },
    /** Call at the end of each frame: clears the edge-triggered set. */
    endFrame() {
      pressed.clear();
    },
    /** Pitch stick: -1 (nose down) .. +1 (nose up). */
    pitchAxis() {
      let v = 0;
      if (keys.has('ArrowUp') || keys.has('w')) v += 1;
      if (keys.has('ArrowDown') || keys.has('s')) v -= 1;
      if (mouseSteer && mouse.inside && performance.now() - mouse.movedAt < 2500) {
        v += (0.5 - mouse.y) * 1.6;
      }
      return Math.max(-1, Math.min(1, v));
    },
    /** Roll stick: -1 (left) .. +1 (right). */
    rollAxis() {
      let v = 0;
      if (keys.has('ArrowRight') || keys.has('d')) v += 1;
      if (keys.has('ArrowLeft') || keys.has('a')) v -= 1;
      if (mouseSteer && mouse.inside && performance.now() - mouse.movedAt < 2500) {
        v += (mouse.x - 0.5) * 1.6;
      }
      return Math.max(-1, Math.min(1, v));
    },
    /** Throttle keys: Shift speeds up, Control slows down. */
    throttleDelta() {
      let v = 0;
      if (keys.has('Shift')) v += 1;
      if (keys.has('Control')) v -= 1;
      return v;
    },
    /** Rudder: Q / E for a flat yaw nudge. */
    yawAxis() {
      let v = 0;
      if (keys.has('e')) v += 1;
      if (keys.has('q')) v -= 1;
      return v;
    },
  };
}
