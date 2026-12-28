// Draws a guilloche seal: the woven line pattern engraved on certificates and banknotes.
// The inner weave comes from the certificate's fingerprint, the outer ring from its issuer.

const TAU = Math.PI * 2;

/** 32 bytes from a SHA-256 fingerprint, or a stable stand-in made from any other text. */
export function bytesFrom(text) {
  const hex = text.replaceAll(":", "");
  if (/^[0-9a-f]{64}$/i.test(hex)) return Uint8Array.from(hex.match(/../g), pair => parseInt(pair, 16));
  let state = 2166136261;
  for (const char of text) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return Uint8Array.from({ length: 32 }, () => {
    state = Math.imul(state ^ (state >>> 15), 2246822507) + 0x9e3779b9;
    return (state >>> 13) & 255;
  });
}

const pick = (byte, low, high) => low + (byte % (high - low + 1));

function weave(ctx, { mid, amp, waves, lobes, depth, strands, turn = 0 }, radius, steps, tilt, amount) {
  const shown = Math.ceil(strands * amount);
  for (let s = 0; s < shown; s += 1) {
    const shift = (s / strands) * TAU + turn;
    ctx.beginPath();
    for (let i = 0; i <= steps; i += 1) {
      const angle = (i / steps) * TAU;
      const swell = 1 + depth * Math.cos(lobes * angle + tilt.x);
      const r = radius * (mid + amp * swell * Math.cos(waves * angle + shift + tilt.y));
      const x = r * Math.cos(angle);
      const y = r * Math.sin(angle);
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    }
    ctx.stroke();
  }
}

function core(ctx, b, radius, scale, steps, tilt, amount) {
  const strands = Math.round(14 * scale);
  // Bands overlap so their lines cross and build the woven texture.
  const bands = [
    { mid: 0.17, amp: 0.13, waves: pick(b[0], 3, 7), lobes: pick(b[1], 2, 5), depth: 0.2 },
    { mid: 0.38, amp: 0.1, waves: pick(b[2], 7, 13), lobes: pick(b[3], 3, 7), depth: 0.45 },
    { mid: 0.58, amp: 0.11, waves: pick(b[4], 9, 18), lobes: pick(b[5], 4, 9), depth: 0.5 },
    { mid: 0.72, amp: 0.055, waves: pick(b[6], 16, 30), lobes: pick(b[7], 5, 12), depth: 0.4 },
  ];
  bands.forEach((band, i) => {
    ctx.globalAlpha = 0.5 + (b[8 + i] % 5) * 0.1;
    weave(ctx, { ...band, strands: strands + pick(b[12 + i], 0, 4), turn: (b[16 + i] / 255) * TAU }, radius, steps, tilt, amount);
  });
  ctx.globalAlpha = 1;
}

function issuerRing(ctx, b, radius, scale, steps, tilt, amount) {
  ctx.globalAlpha = 0.85;
  weave(ctx, { mid: 0.86, amp: 0.045, waves: pick(b[0], 24, 44), lobes: pick(b[1], 3, 8), depth: 0.25, strands: Math.round(6 * scale) + 2 }, radius, steps, tilt, amount);
  ctx.globalAlpha = 1;
}

/** Tick marks for the certificate's lifetime. Bright ticks are the time still left. */
function lifeRing(ctx, radius, lifeLeft, line) {
  const ticks = 120;
  ctx.lineWidth = line * 1.6;
  for (let i = 0; i < ticks; i += 1) {
    const angle = -Math.PI / 2 - (i / ticks) * TAU;
    const left = i / ticks < lifeLeft;
    ctx.globalAlpha = left ? 1 : 0.28;
    ctx.beginPath();
    ctx.moveTo(radius * (left ? 0.945 : 0.965) * Math.cos(angle), radius * (left ? 0.945 : 0.965) * Math.sin(angle));
    ctx.lineTo(radius * 0.99 * Math.cos(angle), radius * 0.99 * Math.sin(angle));
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function clipped(ctx, path, draw) {
  ctx.save();
  ctx.beginPath();
  path();
  ctx.clip();
  draw();
  ctx.restore();
}

/**
 * @param {CanvasRenderingContext2D} ctx
 * @param {number} size CSS pixels
 * @param {{domain: string, reason: string|null, lifeLeft: number|null, result: object|null}} row
 */
export function drawSeal(ctx, size, row, { color, amount = 1, tilt = { x: 0, y: 0 }, small = false }) {
  const radius = size / 2;
  const tiny = size < 80;
  const scale = tiny ? 0.25 : small ? 0.5 : 1;
  const steps = tiny ? 180 : small ? 260 : 620;
  const line = small ? 0.65 : Math.max(0.7, size / 620);
  const { reason, result } = row;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.translate(radius, radius);
  ctx.strokeStyle = color;
  ctx.lineWidth = line;
  ctx.lineJoin = "round";

  // No answer means no certificate to draw, only the space where one should be.
  if (!result?.ok) {
    ctx.globalAlpha = reason ? 0.9 : 0.45;
    ctx.setLineDash([size / 90, size / 45]);
    for (const r of [0.3, 0.5, 0.7, 0.86, 0.97]) {
      ctx.beginPath();
      ctx.arc(0, 0, radius * r, 0, TAU * amount);
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  const print = bytesFrom(result.fingerprint);
  const issuer = bytesFrom(`issuer ${result.issuer}`);
  const inner = bytes => core(ctx, bytes, radius, scale, steps, tilt, amount);
  const outer = () => issuerRing(ctx, issuer, radius, scale, steps, tilt, amount);

  if (reason === "expired") {
    // Cut through, the way a cancelled document is.
    const slip = radius * 0.13;
    ctx.scale(0.93, 0.93);
    ctx.rotate(-0.42);
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * slip, side * slip * 0.28);
      clipped(ctx, () => ctx.rect(-size, side < 0 ? -size : 0, size * 2, size), () => { inner(print); outer(); });
      ctx.restore();
    }
  } else if (reason === "wrong-host") {
    // Two halves that belong to different documents.
    const other = bytesFrom(`not ${row.domain}`);
    clipped(ctx, () => ctx.rect(-size, -size, size, size * 2), () => { inner(print); outer(); });
    ctx.save();
    ctx.translate(0, radius * 0.09);
    ctx.scale(0.88, 0.88);
    clipped(ctx, () => ctx.rect(radius * 0.05, -size, size, size * 2), () => inner(other));
    ctx.restore();
  } else if (reason === "untrusted") {
    // The issuer's ring doesn't line up with the seal.
    inner(print);
    ctx.save();
    ctx.translate(radius * 0.1, -radius * 0.08);
    ctx.scale(0.9, 0.9);
    ctx.setLineDash([size / 26, size / 40]);
    outer();
    ctx.restore();
  } else if (reason === "self-signed" || reason === "incomplete-chain") {
    // Nobody vouched for it, so the issuer's ring is missing.
    inner(print);
  } else {
    inner(print);
    outer();
  }

  if (reason !== "expired") lifeRing(ctx, radius, (row.lifeLeft ?? 0) * amount, line);
  ctx.restore();
}
