import { formatShortDate } from './date';
import { CROWD_SIZE, scoreTitle } from './crowd';
import type { DayResult } from './history';
import { shareUrl } from './share';

/**
 * Draws the shareable result card on a canvas (1600×900, 16:9) and returns a PNG blob.
 * No network is needed: only canvas text and shapes.
 */

const W = 1600;
const H = 900;
const PAPER = '#f2ecdd';
const PAPER_2 = '#fbf7ee';
const INK = '#1d1b17';
const INK_SOFT = '#55503f';
const VERMILION = '#cf4520';

const DISPLAY = '"Fraunces Variable", "Fraunces", Georgia, "Times New Roman", serif';
const SANS = '"Inter Variable", "Inter", system-ui, "Segoe UI", Arial, sans-serif';
const MONO = 'ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let low = 0;
  let high = text.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (ctx.measureText(`${text.slice(0, mid)}…`).width <= maxWidth) low = mid;
    else high = mid - 1;
  }
  return `${text.slice(0, Math.max(1, low)).trimEnd()}…`;
}

function drawFeatherMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  const s = size / 48;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  // Tile
  ctx.fillStyle = VERMILION;
  roundRect(ctx, 0, 0, 48, 48, 13);
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = INK;
  ctx.stroke();
  // Feather
  ctx.fillStyle = PAPER;
  ctx.beginPath();
  ctx.moveTo(38, 9);
  ctx.bezierCurveTo(26, 8, 15, 17, 13, 31);
  ctx.lineTo(10, 39);
  ctx.lineTo(16, 36);
  ctx.bezierCurveTo(29, 35, 39, 25, 38, 9);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();
  // Quill line and notches
  ctx.beginPath();
  ctx.moveTo(12, 38);
  ctx.quadraticCurveTo(22, 27, 35, 13);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(22, 27);
  ctx.lineTo(21, 21);
  ctx.moveTo(28, 21);
  ctx.lineTo(27, 15);
  ctx.stroke();
  ctx.restore();
}

function drawDots(ctx: CanvasRenderingContext2D, cx: number, cy: number, matches: number, valid: boolean): void {
  const r = 7;
  const gap = 21;
  const startX = cx - ((CROWD_SIZE - 1) * gap) / 2;
  for (let i = 0; i < CROWD_SIZE; i += 1) {
    ctx.beginPath();
    ctx.arc(startX + i * gap, cy, r, 0, Math.PI * 2);
    if (!valid) {
      ctx.fillStyle = 'rgba(29,27,23,0.10)';
      ctx.fill();
    } else if (i < matches) {
      ctx.fillStyle = INK;
      ctx.fill();
    } else {
      ctx.fillStyle = PAPER_2;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = INK;
      ctx.stroke();
    }
  }
}

export async function renderResultCard(result: DayResult): Promise<Blob> {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    try {
      await document.fonts.ready;
    } catch {
      // Fall back to system fonts.
    }
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available in this browser.');

  // Paper background with a dot grid.
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(29,27,23,0.06)';
  for (let y = 18; y < H; y += 26) {
    for (let x = 18; x < W; x += 26) {
      ctx.beginPath();
      ctx.arc(x, y, 1.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Frame + offset shadow
  ctx.fillStyle = INK;
  roundRect(ctx, 40, 44, W - 72, H - 72, 30);
  ctx.fill();
  ctx.fillStyle = PAPER_2;
  roundRect(ctx, 32, 32, W - 72, H - 72, 30);
  ctx.fill();
  ctx.lineWidth = 5;
  ctx.strokeStyle = INK;
  ctx.stroke();

  // Header
  drawFeatherMark(ctx, 88, 78, 74);
  ctx.fillStyle = INK;
  ctx.textBaseline = 'alphabetic';
  ctx.font = `900 50px ${DISPLAY}`;
  ctx.fillText('Rarebird', 182, 122);
  ctx.font = `600 20px ${MONO}`;
  ctx.fillStyle = INK_SOFT;
  ctx.fillText(`DAILY PUZZLE · ${formatShortDate(result.date).toUpperCase()}`, 184, 150);

  // Score tier stamp, top right
  ctx.save();
  ctx.translate(W - 230, 112);
  ctx.rotate(-0.06);
  ctx.strokeStyle = VERMILION;
  ctx.lineWidth = 4;
  roundRect(ctx, -170, -40, 340, 80, 12);
  ctx.stroke();
  ctx.fillStyle = VERMILION;
  ctx.font = `700 25px ${SANS}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const { title } = scoreTitle(result.score);
  ctx.fillText(fitText(ctx, title.toUpperCase(), 300), 0, 2);
  ctx.restore();

  // Big score block (left)
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = INK;
  ctx.font = `900 210px ${DISPLAY}`;
  const scoreText = String(result.score);
  ctx.fillText(scoreText, 84, 420);
  const scoreWidth = ctx.measureText(scoreText).width;
  ctx.font = `700 52px ${DISPLAY}`;
  ctx.fillStyle = INK_SOFT;
  ctx.fillText(`/ ${result.max}`, 84 + scoreWidth + 18, 420);

  ctx.fillStyle = INK;
  ctx.font = `700 38px ${DISPLAY}`;
  ctx.fillText(fitText(ctx, title, 580), 88, 482);
  ctx.font = `400 23px ${SANS}`;
  ctx.fillStyle = INK_SOFT;
  const note = scoreTitle(result.score).note;
  ctx.fillText(fitText(ctx, note, 560), 88, 520);

  // Divider under the score block
  ctx.strokeStyle = 'rgba(29,27,23,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(88, 556);
  ctx.lineTo(640, 556);
  ctx.stroke();

  ctx.font = `600 19px ${MONO}`;
  ctx.fillStyle = INK_SOFT;
  ctx.fillText('SIMULATED CROWD · 8 AI CHARACTERS', 88, 598);
  ctx.font = `400 21px ${SANS}`;
  ctx.fillText(fitText(ctx, 'No live players. Crowd generated by Pollinations AI.', 580), 88, 630);

  // Question rows (right column)
  const colX = 700;
  const colW = W - colX - 92;
  const rowH = 148;
  const firstRowY = 164;
  result.records.forEach((record, i) => {
    const y = firstRowY + i * rowH;
    ctx.fillStyle = 'rgba(29,27,23,0.04)';
    roundRect(ctx, colX, y, colW, rowH - 16, 16);
    ctx.fill();
    ctx.strokeStyle = 'rgba(29,27,23,0.16)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Position badge
    ctx.fillStyle = INK;
    roundRect(ctx, colX + 20, y + 22, 54, 54, 12);
    ctx.fill();
    ctx.fillStyle = PAPER_2;
    ctx.font = `800 26px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`Q${i + 1}`, colX + 47, y + 50);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = INK_SOFT;
    ctx.font = `600 18px ${MONO}`;
    ctx.fillText(fitText(ctx, record.category.toUpperCase(), colW - 220), colX + 92, y + 36);

    ctx.fillStyle = INK;
    ctx.font = `600 25px ${SANS}`;
    ctx.fillText(fitText(ctx, record.question, colW - 220), colX + 92, y + 70);

    ctx.fillStyle = INK_SOFT;
    ctx.font = `400 21px ${SANS}`;
    const status = record.valid
      ? `“${record.answer}” · ${record.matches === 0 ? 'nobody in the crowd said it' : `${record.matches} of ${CROWD_SIZE} agreed`}`
      : `“${record.answer}” · not a valid answer`;
    ctx.fillText(fitText(ctx, status, colW - 200), colX + 92, y + 100);

    // Score at right, with one dot per matched crowd member underneath.
    ctx.textAlign = 'right';
    ctx.fillStyle = record.valid ? VERMILION : INK_SOFT;
    ctx.font = `900 56px ${DISPLAY}`;
    ctx.fillText(String(record.score), colX + colW - 24, y + 68);
    ctx.textAlign = 'left';
    drawDots(ctx, colX + colW - 102, y + 96, record.matches, record.valid);
  });

  // Footer
  ctx.strokeStyle = 'rgba(29,27,23,0.25)';
  ctx.beginPath();
  ctx.moveTo(88, H - 116);
  ctx.lineTo(W - 88, H - 116);
  ctx.stroke();
  ctx.fillStyle = INK;
  ctx.font = `700 24px ${DISPLAY}`;
  ctx.fillText('The rarest right answer wins.', 88, H - 72);
  ctx.font = `500 20px ${MONO}`;
  ctx.fillStyle = VERMILION;
  const url = shareUrl().replace(/^https?:\/\//, '');
  ctx.textAlign = 'right';
  ctx.fillText(fitText(ctx, url, 620), W - 88, H - 72);
  ctx.textAlign = 'left';

  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not create the image.'));
    }, 'image/png');
  });
}

/** Renders the card and starts a PNG download. */
export async function downloadResultCard(result: DayResult): Promise<void> {
  const blob = await renderResultCard(result);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `rarebird-${result.date}.png`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
