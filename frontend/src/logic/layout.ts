import type { BBox, CaptionStyle, VisionSubject } from '../types';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;

export function bboxToRect(bbox: BBox, stageWidth = STAGE_WIDTH, stageHeight = STAGE_HEIGHT): Rect {
  const [x1, y1, x2, y2] = bbox;
  return {
    x: x1 * stageWidth,
    y: y1 * stageHeight,
    width: Math.max(0, (x2 - x1) * stageWidth),
    height: Math.max(0, (y2 - y1) * stageHeight),
  };
}

export function pickPrimarySubject(subjects: VisionSubject[]): VisionSubject | undefined {
  return [...subjects].sort((a, b) => {
    const areaA = (a.bbox[2] - a.bbox[0]) * (a.bbox[3] - a.bbox[1]);
    const areaB = (b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1]);
    return areaB - areaA;
  })[0];
}

export function placeCaption(
  style: CaptionStyle,
  subject?: VisionSubject,
  stageWidth = STAGE_WIDTH,
  stageHeight = STAGE_HEIGHT,
): Rect {
  const width = Math.min(stageWidth - style.safeArea * 2, 1180);
  const lineHeight = style.fontSize * 1.18;
  const height = lineHeight * style.maxLines + 36;
  const defaultRect = {
    x: (stageWidth - width) / 2,
    y: stageHeight - style.safeArea - height,
    width,
    height,
  };

  if (!subject) return defaultRect;

  const subjectRect = bboxToRect(subject.bbox, stageWidth, stageHeight);
  const belowY = subjectRect.y + subjectRect.height + 34;
  const aboveY = subjectRect.y - height - 34;
  const centeredX = Math.min(Math.max(subjectRect.x + subjectRect.width / 2 - width / 2, style.safeArea), stageWidth - style.safeArea - width);

  if (belowY + height <= stageHeight - style.safeArea) {
    return { x: centeredX, y: belowY, width, height };
  }

  if (aboveY >= style.safeArea) {
    return { x: centeredX, y: aboveY, width, height };
  }

  const sideWidth = Math.min(720, stageWidth - subjectRect.x - subjectRect.width - style.safeArea * 2);
  if (sideWidth >= 520) {
    return {
      x: subjectRect.x + subjectRect.width + style.safeArea,
      y: Math.min(Math.max(subjectRect.y + subjectRect.height / 2 - height / 2, style.safeArea), stageHeight - style.safeArea - height),
      width: sideWidth,
      height,
    };
  }

  return defaultRect;
}
