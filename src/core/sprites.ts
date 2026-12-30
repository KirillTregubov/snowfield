import { MAX_SIZE, MIN_SIZE, SHAPES } from "./model.ts";
import type { ResolvedSettings } from "./settings.ts";

/**
 * Snowflake sprites, drawn as vectors at the exact sizes this screen needs
 * instead of scaled down from one image. Each row is a shape and each column a
 * size. Cells are drawn at twice their size on screen, so a rotated flake
 * averages four texels per pixel and its thin arms stay even.
 */
export interface Sprites {
  canvas: HTMLCanvasElement | OffscreenCanvas;
  /** Cell width and height in texels. */
  cell: number;
  /** Flake diameter in device px that the first column is drawn for. */
  smallest: number;
  /** How much larger each next column is, as the logarithm of the ratio. */
  step: number;
}

export const COLUMNS = 8;
export const OVERSAMPLE = 2;
/** Clear texels around a sprite, so neighbouring ones never bleed in. */
export const BORDER = 4;
/** Largest flake in device px. Bigger ones are scaled up. */
const LARGEST = 120;

type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** One arm pointing up from (0, 0) to (0, -1); `v(at, length)` adds a branch. */
function drawArm(ctx: Context, shape: number, size: number) {
  const detailed = size >= 15;
  const v = (at: number, length: number) => {
    const dx = length * Math.sin(Math.PI / 3);
    const dy = length * Math.cos(Math.PI / 3);
    ctx.moveTo(-dx, -at - dy);
    ctx.lineTo(0, -at);
    ctx.lineTo(dx, -at - dy);
  };
  ctx.moveTo(0, 0);
  ctx.lineTo(0, -1);
  if (shape === 0) {
    // Feathered tips. Longer branches would meet and look like a wheel.
    if (detailed) {
      v(0.56, 0.26);
      v(0.8, 0.2);
    } else {
      v(0.66, 0.28);
    }
  } else if (shape === 1) {
    v(0.62, 0.3);
    if (detailed) v(0.32, 0.26);
  } else if (shape === 2) {
    v(0.42, 0.42);
    if (detailed) v(0.72, 0.22);
  } else {
    v(0.68, 0.26);
    if (detailed) {
      // Hexagonal plate in the middle.
      ctx.moveTo(0, -0.42);
      ctx.lineTo(0.42 * Math.sin(Math.PI / 3), -0.21);
    }
  }
}

/**
 * Draw one flake around (0, 0). `size` is its diameter in device px, which
 * sets the detail, and `scale` enlarges the drawing itself.
 */
function drawFlake(ctx: Context, shape: number, size: number, scale: number) {
  // Arms are never thinner than about a device pixel, or they'd shimmer. On
  // sharp screens they stay fine, or they'd fill the gaps between branches.
  const line = Math.min(Math.max(Math.min(size * 0.085, 1.7), 1.05), size / 2) * scale;
  const radius = (size * scale - line) / 2;
  ctx.save();
  ctx.scale(radius, radius);
  ctx.lineWidth = line / radius;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.beginPath();
  for (let arm = 0; arm < 6; arm++) {
    drawArm(ctx, shape, size);
    ctx.rotate(Math.PI / 3);
  }
  ctx.stroke();
  ctx.restore();
}

export function createSprites(
  { shape: look, color, size: [min, max] }: ResolvedSettings,
  dpr: number,
): Sprites {
  const largest = Math.min(MAX_SIZE * max * dpr, LARGEST);
  const smallest = Math.min(MIN_SIZE * min * dpr, (largest * MIN_SIZE) / MAX_SIZE);
  // Even ratios, so no flake is scaled much, however wide the range.
  const step = Math.log(largest / smallest) / (COLUMNS - 1);
  const cell = Math.ceil(largest * OVERSAMPLE) + BORDER;
  const width = cell * COLUMNS;
  const height = cell * SHAPES;
  const canvas =
    typeof OffscreenCanvas === "undefined"
      ? Object.assign(document.createElement("canvas"), { width, height })
      : new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d") as Context;
  ctx.strokeStyle = "#fff";
  // Keeps white if this isn't a colour.
  ctx.strokeStyle = color;
  ctx.fillStyle = ctx.strokeStyle;

  for (let column = 0; column < COLUMNS; column++) {
    const size = smallest * Math.exp(step * column);
    for (let shape = 0; shape < SHAPES; shape++) {
      ctx.save();
      ctx.translate((column + 0.5) * cell, (shape + 0.5) * cell);
      if (look === "dot") {
        // Half as wide as a flake, as a solid dot looks much heavier.
        ctx.beginPath();
        ctx.arc(0, 0, (size * OVERSAMPLE) / 4, 0, Math.PI * 2);
        ctx.fill();
      } else {
        drawFlake(ctx, shape, size, OVERSAMPLE);
      }
      ctx.restore();
    }
  }
  return { canvas, cell, smallest, step };
}
