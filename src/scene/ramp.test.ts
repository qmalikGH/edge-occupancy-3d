import { describe, expect, it } from 'vitest';
import { legendGradient, type Rgb, rampAt } from './ramp';

/** Relative luminance: what is left of a colour without colour. */
const grey = (c: Rgb) => c.map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((s, v, i) => s + v * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;

describe('the colours of temperature', () => {
  it('gives the colours of its stops and stays with the last one beyond them', () => {
    expect([20, 24.5, 25.5, 26, 27, 28, 35].map((t) => hex(rampAt(t)))).toEqual(['#d7dce3', '#d7dce3', '#e6e0d3', '#f3d488', '#dd5f2c', '#b3261c', '#b3261c']);
    expect(hex(rampAt(25))).toBe('#dfdedb'); // half way from 24.5 to 25.5
  });

  it('jumps above 26°, far enough to be told apart without colour, and gets darker from there', () => {
    expect(hex(rampAt(26.001))).toBe('#f09a46');
    expect(grey(rampAt(26)) / grey(rampAt(26.001))).toBeGreaterThan(1.4);
    const hot = [26.001, 26.5, 27, 27.5, 28].map((t) => grey(rampAt(t)));
    expect([...hot].sort((a, b) => b - a)).toEqual(hot);
  });

  it('shows the same colours in the legend, from 24° to 28°', () => {
    expect(legendGradient()).toBe('linear-gradient(90deg, #d7dce3 12.5%, #e6e0d3 37.5%, #f3d488 50%, #f09a46 50%, #dd5f2c 75%, #b3261c 100%)');
  });
});
