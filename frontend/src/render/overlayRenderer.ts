import type { CaptionEvent, CaptionStyle, OverlayRule, VisionGroundingEvent } from '../types';
import { applyOverlayRules } from '../logic/overlays';
import { bboxToRect, pickPrimarySubject, placeCaption } from '../logic/layout';

export function drawOverlay(
  canvas: HTMLCanvasElement,
  caption: CaptionEvent | undefined,
  captionStyle: CaptionStyle,
  vision: VisionGroundingEvent | undefined,
  overlayRules: OverlayRule[],
  debugBoxes: boolean,
  showCaption: boolean,
): void {
  const context = canvas.getContext('2d');
  if (!context) return;
  context.clearRect(0, 0, canvas.width, canvas.height);

  const subject = vision ? pickPrimarySubject(vision.subjects) : undefined;
  if (debugBoxes && subject) {
    const rect = bboxToRect(subject.bbox, canvas.width, canvas.height);
    context.save();
    context.strokeStyle = '#78f3c6';
    context.lineWidth = 6;
    context.shadowColor = 'rgba(120, 243, 198, 0.45)';
    context.shadowBlur = 18;
    context.strokeRect(rect.x, rect.y, rect.width, rect.height);
    context.shadowBlur = 0;
    context.fillStyle = 'rgba(11, 13, 13, 0.78)';
    context.fillRect(rect.x, Math.max(0, rect.y - 38), 156, 38);
    context.fillStyle = '#78f3c6';
    context.font = '700 24px "IBM Plex Mono", "Courier New", monospace';
    context.textAlign = 'left';
    context.textBaseline = 'middle';
    context.fillText('LFM PERSON', rect.x + 14, Math.max(19, rect.y - 19));
    context.restore();
  }

  if (!showCaption || !caption?.text) return;

  const applied = applyOverlayRules(caption.text, overlayRules);
  const rect = placeCaption(captionStyle, subject, canvas.width, canvas.height);
  const lines = wrapLines(context, applied.text, rect.width - 64, captionStyle);

  context.save();
  context.fillStyle = captionStyle.backgroundColor;
  roundRect(context, rect.x, rect.y, rect.width, rect.height, 6);
  context.fill();

  context.font = `${captionStyle.fontWeight} ${captionStyle.fontSize}px ${captionStyle.fontFamily}`;
  context.textAlign = captionStyle.align;
  context.textBaseline = 'middle';
  context.lineJoin = 'round';
  const x = rect.x + rect.width / 2;
  const firstY = rect.y + rect.height / 2 - ((lines.length - 1) * captionStyle.fontSize * 1.18) / 2;
  lines.forEach((line, index) => {
    const y = firstY + index * captionStyle.fontSize * 1.18;
    context.strokeStyle = captionStyle.strokeColor;
    context.lineWidth = captionStyle.strokeWidth;
    context.strokeText(line, x, y);
    context.fillStyle = captionStyle.textColor;
    context.fillText(line, x, y);
  });

  applied.triggeredAssets.forEach((asset, index) => {
    drawAssetBadge(context, asset, x, rect.y - 74 - index * 86, captionStyle);
  });
  context.restore();
}

const assetCache = new Map<string, HTMLImageElement>();

function drawAssetBadge(
  context: CanvasRenderingContext2D,
  asset: { assetId: string; phrase: string; url?: string },
  centerX: number,
  y: number,
  captionStyle: CaptionStyle,
): void {
  const width = 260;
  const height = 64;
  const x = centerX - width / 2;
  context.save();
  context.fillStyle = 'rgba(11, 13, 13, 0.82)';
  roundRect(context, x, y, width, height, 6);
  context.fill();
  context.strokeStyle = 'rgba(120, 243, 198, 0.56)';
  context.lineWidth = 2;
  context.stroke();

  const image = asset.url ? getAssetImage(asset.url) : undefined;
  if (image?.complete && image.naturalWidth > 0) {
    context.drawImage(image, x + 18, y + 12, 40, 40);
  }

  context.fillStyle = '#f4f1e8';
  context.font = `700 28px ${captionStyle.fontFamily}`;
  context.textAlign = 'left';
  context.textBaseline = 'middle';
  context.fillText(asset.assetId, x + 72, y + height / 2);
  context.restore();
}

function getAssetImage(url: string): HTMLImageElement {
  const cached = assetCache.get(url);
  if (cached) return cached;
  const image = new Image();
  image.src = url;
  assetCache.set(url, image);
  return image;
}

function wrapLines(context: CanvasRenderingContext2D, text: string, maxWidth: number, style: CaptionStyle): string[] {
  context.font = `${style.fontWeight} ${style.fontSize}px ${style.fontFamily}`;
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (context.measureText(candidate).width <= maxWidth || !line) {
      line = candidate;
    } else {
      lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  return lines.slice(-style.maxLines);
}

function roundRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number): void {
  context.beginPath();
  context.moveTo(x + radius, y);
  context.arcTo(x + width, y, x + width, y + height, radius);
  context.arcTo(x + width, y + height, x, y + height, radius);
  context.arcTo(x, y + height, x, y, radius);
  context.arcTo(x, y, x + width, y, radius);
  context.closePath();
}
