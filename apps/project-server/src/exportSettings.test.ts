import { describe, expect, it } from 'vitest';
import { exportSettings } from './exportSettings.js';

const source = (width: number, height: number, fps = 30) => ({ width, height, fps });

describe('exportSettings', () => {
  it('never goes below 1080p, even for small sources', () => {
    expect(exportSettings('9:16', [source(720, 1280)], 30)).toMatchObject({
      width: 1080,
      height: 1920,
      fps: 30,
    });
  });

  it('follows the sharpest source up to 4K', () => {
    expect(exportSettings('9:16', [source(1440, 2560)], 30).width).toBe(1440);
    expect(exportSettings('16:9', [source(1280, 720), source(3840, 2160)], 30).width).toBe(3840);
    expect(exportSettings('1:1', [source(8000, 8000)], 30).width).toBe(2160);
  });

  it('judges a landscape source by what is left after cropping it to vertical', () => {
    expect(exportSettings('9:16', [source(1920, 1080)], 30).width).toBe(1080);
    expect(exportSettings('9:16', [source(3840, 2160)], 30).width).toBe(1440);
  });

  it('asks less of an enlarged clip, and no more of a shrunken one', () => {
    const shown = (width: number, height: number, zoom: number) =>
      exportSettings('9:16', [{ ...source(width, height), zoom }], 30).width;
    expect(shown(2160, 3840, 1)).toBe(2160);
    expect(shown(2160, 3840, 2)).toBe(1080);
    expect(shown(1080, 1920, 0.5)).toBe(1080);
  });

  it('keeps 60 fps footage smooth', () => {
    expect(exportSettings('9:16', [source(1080, 1920, 59.94)], 30)).toMatchObject({
      fpsFactor: 2,
      fps: 60,
    });
  });
});
