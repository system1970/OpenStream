import { describe, expect, it } from 'vitest';
import type { CaptionStyle } from '../types';
import { bboxToRect, pickPrimarySubject, placeCaption } from './layout';

const style: CaptionStyle = {
  fontFamily: 'monospace',
  fontSize: 50,
  fontWeight: 700,
  textColor: '#fff',
  strokeColor: '#000',
  strokeWidth: 8,
  backgroundColor: '#111',
  maxLines: 2,
  align: 'center',
  safeArea: 72,
};

describe('layout', () => {
  it('converts normalized bboxes into stage rectangles', () => {
    expect(bboxToRect([0.25, 0.1, 0.75, 0.9], 1000, 500)).toEqual({
      x: 250,
      y: 50,
      width: 500,
      height: 400,
    });
  });

  it('selects the largest detected subject', () => {
    const subject = pickPrimarySubject([
      { label: 'small', bbox: [0.1, 0.1, 0.2, 0.2] },
      { label: 'large', bbox: [0.2, 0.2, 0.8, 0.9] },
    ]);

    expect(subject?.label).toBe('large');
  });

  it('places captions above a subject when there is no room below', () => {
    const rect = placeCaption(style, { label: 'person', bbox: [0.3, 0.45, 0.7, 0.98] }, 1920, 1080);

    expect(rect.y).toBeLessThan(486);
  });
});
