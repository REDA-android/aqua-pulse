import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildChromaticFilterConfig,
  computeDisplacementMapBuffer,
  computeSnellRefractionMagnitude,
  computeSpecularHighlightBuffer,
  convexBezelHeight,
  quantizeSurfaceSize,
  resolveLiquidGlassOpticalPreset,
  roundedBoxNormal,
  roundedBoxSdf,
} from './liquidGlassOptics.ts';

describe('liquidGlassOptics — Pure SDF, Snell Refraction & Fresnel Specular Math', () => {
  it('computes exact rounded-box SDF (negative inside, 0 on edge, positive outside)', () => {
    const halfW = 100;
    const halfH = 50;
    const r = 16;

    assert.ok(roundedBoxSdf(0, 0, halfW, halfH, r) < -40, 'center is deep inside');
    assert.equal(roundedBoxSdf(halfW, 0, halfW, halfH, r), 0, 'right midpoint is on edge');
    assert.equal(roundedBoxSdf(0, halfH, halfW, halfH, r), 0, 'bottom midpoint is on edge');
    assert.ok(roundedBoxSdf(halfW + 10, 0, halfW, halfH, r) > 9.9, 'outside right edge is positive');
    assert.ok(
      roundedBoxSdf(halfW, halfH, halfW, halfH, r) > 0,
      'bounding-box corner lies outside rounded corner'
    );
  });

  it('computes unit outward normals along edges and corners', () => {
    const right = roundedBoxNormal(95, 0, 100, 50, 16);
    assert.ok(right.nx > 0.99 && Math.abs(right.ny) < 0.01);

    const top = roundedBoxNormal(0, -45, 100, 50, 16);
    assert.ok(top.ny < -0.99 && Math.abs(top.nx) < 0.01);

    const corner = roundedBoxNormal(92, 42, 100, 50, 16);
    assert.ok(corner.nx > 0.5 && corner.ny > 0.5);
    assert.ok(Math.abs(Math.hypot(corner.nx, corner.ny) - 1) < 1e-4);
  });

  it('produces a monotonic convex squircle bezel profile from 0 at edge to 1 in plateau', () => {
    assert.equal(convexBezelHeight(0), 0);
    assert.equal(convexBezelHeight(1), 1);
    assert.ok(convexBezelHeight(0.25) > 0.5, 'steep edge rise for lens curvature');
    assert.ok(convexBezelHeight(0.75) > convexBezelHeight(0.25));
  });

  it('keeps flat interior refraction strictly zero so text remains razor sharp', () => {
    const bezel = 18;
    assert.equal(computeSnellRefractionMagnitude(bezel, bezel), 0);
    assert.equal(computeSnellRefractionMagnitude(bezel + 20, bezel), 0);
    assert.equal(computeSnellRefractionMagnitude(-1, bezel), 0);

    const edgeRefraction = computeSnellRefractionMagnitude(2.5, bezel);
    assert.ok(edgeRefraction > 0.15, 'strong optical bending near outer bezel');
    assert.ok(edgeRefraction <= 1, 'clamped to unit range');
  });

  it('encodes neutral 128/128 in the flat interior and opposing bezel vectors on left/right edges', () => {
    const buf = computeDisplacementMapBuffer({
      width: 120,
      height: 60,
      cornerRadius: 16,
      bezelWidth: 14,
    });

    assert.equal(buf.data.length, 120 * 60 * 4);
    assert.ok(buf.maxMagnitude > 0.05, 'bezel produces non-zero refraction');

    // Center pixel must be strictly neutral (128, 128, 128, 255)
    const centerIdx = (30 * 120 + 60) * 4;
    assert.equal(buf.data[centerIdx], 128);
    assert.equal(buf.data[centerIdx + 1], 128);
    assert.equal(buf.data[centerIdx + 2], 128);
    assert.equal(buf.data[centerIdx + 3], 255);

    // Left bezel pulls inward (+x -> R > 128); right bezel pulls inward (-x -> R < 128)
    const leftIdx = (30 * 120 + 2) * 4;
    const rightIdx = (30 * 120 + 117) * 4;
    assert.ok(buf.data[leftIdx] > 140, `expected left bezel R > 140, got ${buf.data[leftIdx]}`);
    assert.ok(buf.data[rightIdx] < 116, `expected right bezel R < 116, got ${buf.data[rightIdx]}`);
  });

  it('generates dual-light Fresnel specular caustic rim with transparent interior', () => {
    const spec = computeSpecularHighlightBuffer({
      width: 120,
      height: 60,
      cornerRadius: 16,
      bezelWidth: 16,
    });

    assert.equal(spec.data.length, 120 * 60 * 4);
    assert.ok(spec.peakAlpha > 140, `expected crisp specular rim alpha > 140, got ${spec.peakAlpha}`);

    // Center must stay strictly transparent so text is never washed out
    const centerIdx = (30 * 120 + 60) * 4;
    assert.equal(spec.data[centerIdx + 3], 0);

    // Top-left rim catches bright studio key light; top-right neutral edge is dimmer
    const topEdgeIdx = (1 * 120 + 60) * 4;
    const bottomEdgeIdx = (58 * 120 + 60) * 4;
    assert.ok(
      spec.data[topEdgeIdx + 3] > spec.data[bottomEdgeIdx + 3],
      'top key-light edge should shine brighter than bottom bounce edge'
    );
    assert.ok(
      spec.data[bottomEdgeIdx + 3] > 20,
      'bottom-right caustic bounce should still illuminate lower rim'
    );
  });

  it('builds valid chromatic aberration R/G/B channel dispersion parameters', () => {
    const cfg = buildChromaticFilterConfig(30, 2);
    assert.ok(cfg.redScale > cfg.greenScale);
    assert.ok(cfg.greenScale > cfg.blueScale);
    assert.equal(cfg.greenScale, 30);
    assert.ok(cfg.redMatrix.startsWith('1 0 0'));
    assert.ok(cfg.greenMatrix.includes('0 1 0'));
    assert.ok(cfg.blueMatrix.includes('0 0 1'));
  });

  it('resolves optical presets for clear/regular/elevated tones and disables refraction in lite tier', () => {
    const clearPreset = resolveLiquidGlassOpticalPreset({ tone: 'clear', perfTier: 'high' });
    const elevatedPreset = resolveLiquidGlassOpticalPreset({ tone: 'elevated', perfTier: 'high' });
    const litePreset = resolveLiquidGlassOpticalPreset({ tone: 'regular', perfTier: 'lite' });
    const reducedPreset = resolveLiquidGlassOpticalPreset({
      tone: 'regular',
      perfTier: 'high',
      reducedMotion: true,
    });

    assert.equal(clearPreset.enableRefraction, true);
    assert.ok(clearPreset.backdropBlurPx < elevatedPreset.backdropBlurPx);
    assert.ok(clearPreset.saturation >= 1.9);
    assert.equal(litePreset.enableRefraction, false);
    assert.equal(litePreset.displacementScale, 0);
    assert.ok(reducedPreset.displacementScale < clearPreset.displacementScale);
  });

  it('quantizes container sizes into stable buckets to avoid ResizeObserver thrashing', () => {
    assert.deepEqual(quantizeSurfaceSize(389.4, 51.2), { width: 400, height: 64 });
    assert.deepEqual(quantizeSurfaceSize(392.1, 55.8), { width: 400, height: 64 });
    assert.deepEqual(quantizeSurfaceSize(12, 8), { width: 48, height: 32 });
  });
});
