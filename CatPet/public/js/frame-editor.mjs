import { drawTrackingOverlay } from './camera-overlay.mjs';

function geometry(head, rump) {
  const dx = head[0] - rump[0], dy = head[1] - rump[1];
  const length = Math.hypot(dx, dy);
  return {
    center: [(head[0] + rump[0]) / 2, (head[1] + rump[1]) / 2],
    length, angle: Math.atan2(dy, dx), normal: [dy / length, -dx / length],
  };
}

function offset(point, direction, distance) {
  return point.map((value, index) => value + direction[index] * distance);
}

function outline({ head, rump, halfShort }) {
  const { center, normal } = geometry(head, rump);
  return { head: [...head], rump: [...rump],
    sideA: offset(center, normal, halfShort), sideB: offset(center, normal, -halfShort) };
}

export function drawTrainingFrame(pen, { head, rump, sideA, sideB }) {
  const { center: [cx, cy], length, angle } = geometry(head, rump);
  const halfShort = Math.hypot(sideA[0] - sideB[0], sideA[1] - sideB[1]) / 2;
  drawTrackingOverlay(pen, { box: { cx, cy, angle, halfLong: length / 2, halfShort },
    headSign: 1, status: 'tracking' }, []);
}

export function createFrameEditor(canvas, { onChange, suggest, onSuggestError }) {
  const pen = canvas.getContext('2d');
  let frame = null, gesture = null, enabled = false, revision = 0;
  const points = () => frame ? outline(frame) : null;

  function render() {
    pen.clearRect(0, 0, canvas.width, canvas.height);
    const value = points();
    if (!value) return;
    drawTrainingFrame(pen, value);
    const { center } = geometry(value.head, value.rump);
    const scale = canvas.width / (canvas.clientWidth || canvas.width);
    pen.lineWidth = 2 * scale;
    pen.strokeStyle = '#16372b';
    for (const [name, [x, y]] of Object.entries({ ...value, center })) {
      pen.beginPath();
      pen.arc(x, y, 7 * scale, 0, 2 * Math.PI);
      pen.fillStyle = name === 'head' ? '#52f49a' : '#fff';
      pen.fill();
      pen.stroke();
    }
    pen.font = `${14 * scale}px system-ui`;
    pen.fillStyle = '#fff';
    pen.strokeText('머리', value.head[0] + 10 * scale, value.head[1] - 8 * scale);
    pen.fillText('머리', value.head[0] + 10 * scale, value.head[1] - 8 * scale);
  }

  function update(value) {
    frame = value;
    render();
    onChange();
  }

  function cancelGesture() {
    revision++;
    const pointer = gesture?.pointer;
    gesture = null;
    if (pointer !== undefined && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer);
  }

  function clear() {
    cancelGesture();
    update(null);
  }

  function flip() {
    if (!enabled || !frame) return;
    cancelGesture();
    update({ ...frame, head: frame.rump, rump: frame.head });
  }

  function setEnabled(value) {
    if (enabled && !value) cancelGesture();
    enabled = value;
    canvas.setAttribute('aria-disabled', String(!enabled));
    canvas.tabIndex = enabled ? 0 : -1;
  }

  function position(event) {
    const bounds = canvas.getBoundingClientRect();
    return [(event.clientX - bounds.left) * canvas.width / bounds.width,
      (event.clientY - bounds.top) * canvas.height / bounds.height];
  }

  function handleAt(point) {
    if (!frame) return 'new';
    const { center } = geometry(frame.head, frame.rump);
    const radius = 18 * canvas.width / canvas.clientWidth;
    let closest = null, distance = radius;
    for (const [name, value] of Object.entries({ ...points(), center })) {
      const gap = Math.hypot(point[0] - value[0], point[1] - value[1]);
      if (gap < distance) {
        closest = name;
        distance = gap;
      }
    }
    return closest;
  }

  function move(point) {
    const { start, original, handle } = gesture;
    if (handle === 'new') {
      const { length } = geometry(start, point);
      if (length >= 4) update({ head: start, rump: point, halfShort: 0.45 * length / 2 });
      return;
    }
    const delta = point.map((value, i) => value - start[i]);
    if (handle === 'center') {
      update({ ...original, head: offset(original.head, delta, 1), rump: offset(original.rump, delta, 1) });
    } else if (handle === 'head' || handle === 'rump') {
      const edited = { ...original, [handle]: offset(original[handle], delta, 1) };
      if (geometry(edited.head, edited.rump).length >= 4) update(edited);
    } else {
      const { normal } = geometry(original.head, original.rump);
      const distance = delta[0] * normal[0] + delta[1] * normal[1];
      update({ ...original, halfShort: Math.max(2, original.halfShort + (handle === 'sideA' ? distance : -distance)) });
    }
  }

  async function propose(point) {
    const request = ++revision;
    try {
      const result = await suggest(point);
      if (!enabled || request !== revision) return;
      if (result) {
        const { box: { cx, cy, angle, halfLong, halfShort }, headSign } = result;
        const center = [cx, cy], axis = [Math.cos(angle), Math.sin(angle)];
        const reach = (headSign || 1) * halfLong;
        update({ head: offset(center, axis, reach), rump: offset(center, axis, -reach), halfShort });
      } else onSuggestError();
    } catch {
      if (enabled && request === revision) onSuggestError();
    }
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (!enabled || gesture || event.button !== 0) return;
    const start = position(event);
    const handle = handleAt(start);
    if (!handle) return;
    revision++;
    gesture = { pointer: event.pointerId, start, handle, original: frame, moved: false };
    canvas.setPointerCapture(event.pointerId);
  });
  function drag(event) {
    const point = position(event);
    const distance = Math.hypot(point[0] - gesture.start[0], point[1] - gesture.start[1]);
    if (distance >= 4 || gesture.moved) {
      gesture.moved = true;
      move(point);
    }
    return point;
  }
  canvas.addEventListener('pointermove', (event) => {
    if (event.pointerId === gesture?.pointer) drag(event);
  });
  canvas.addEventListener('pointerup', (event) => {
    if (event.pointerId !== gesture?.pointer) return;
    const point = drag(event);
    const shouldSuggest = !gesture.moved && gesture.handle === 'new';
    cancelGesture();
    if (shouldSuggest) void propose(point);
  });
  canvas.addEventListener('lostpointercapture', (event) => {
    if (event.pointerId !== gesture?.pointer) return;
    const original = gesture.original;
    cancelGesture();
    update(original);
  });
  canvas.addEventListener('keydown', (event) => {
    if (!enabled || frame || !['Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    void propose([canvas.width / 2, canvas.height / 2]);
  });

  return { points, clear, flip, setEnabled, render };
}
