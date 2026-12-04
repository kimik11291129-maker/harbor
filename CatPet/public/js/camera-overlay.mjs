export function drawTrackingOverlay(ctx, { box, headSign, status }, landmarks) {
  if (box) {
    const { cx, cy, halfLong, halfShort, angle } = box;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angle);
    ctx.strokeStyle = status === 'lost' ? '#aaa' : '#52f49a';
    ctx.lineWidth = 4;
    ctx.strokeRect(-halfLong, -halfShort, 2 * halfLong, 2 * halfShort);
    ctx.beginPath();
    ctx.moveTo(-halfLong, 0);
    ctx.lineTo(halfLong, 0);
    ctx.stroke();
    if (headSign) {
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath();
      ctx.arc(headSign * halfLong, 0, 8, 0, 2 * Math.PI);
      ctx.fill();
    }
    ctx.restore();
  }
  ctx.fillStyle = '#ff8dc2';
  for (const { x, y } of landmarks) {
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, 2 * Math.PI);
    ctx.fill();
  }
}
