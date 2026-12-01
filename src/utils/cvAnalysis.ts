import type {
  CVAnalysisResult,
  LineBand,
  PairwiseCVMetrics,
  StripCVFeatures,
  StripItem,
} from '../types/strips';

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode strip image.'));
    img.src = dataUrl;
  });
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function clamp01(val: number): number {
  return Math.max(0, Math.min(1, val));
}

function extractLineBands(profile: Float32Array, height: number): {
  bands: LineBand[];
  medianLineHeight: number;
  medianLineSpacing: number;
} {
  const threshold = 0.018;
  const bands: LineBand[] = [];
  let inLine = false;
  let start = 0;
  let sumDensity = 0;

  for (let y = 0; y < height; y++) {
    const val = profile[y];
    if (!inLine && val > threshold) {
      inLine = true;
      start = y;
      sumDensity = val;
    } else if (inLine && val > threshold) {
      sumDensity += val;
    } else if (inLine && val <= threshold) {
      // Allow 1-2px gap inside broken serifs/descenders
      const next1 = y + 1 < height ? profile[y + 1] : 0;
      const next2 = y + 2 < height ? profile[y + 2] : 0;
      if (next1 <= threshold && next2 <= threshold) {
        const lineHeight = y - start;
        if (lineHeight >= 4) {
          bands.push({
            top: start,
            bottom: y - 1,
            baseline: start + Math.round(lineHeight * 0.78),
            height: lineHeight,
            density: sumDensity / lineHeight,
          });
        }
        inLine = false;
      }
    }
  }
  if (inLine && height - start >= 4) {
    const lineHeight = height - start;
    bands.push({
      top: start,
      bottom: height - 1,
      baseline: start + Math.round(lineHeight * 0.78),
      height: lineHeight,
      density: sumDensity / lineHeight,
    });
  }

  const heights = bands.map((b) => b.height);
  const spacings: number[] = [];
  for (let i = 1; i < bands.length; i++) {
    const gap = bands[i].baseline - bands[i - 1].baseline;
    if (gap > 0 && gap < height * 0.15) {
      spacings.push(gap);
    }
  }

  return {
    bands,
    medianLineHeight: median(heights),
    medianLineSpacing: median(spacings),
  };
}

export async function analyzeStripsCV(
  strips: StripItem[],
  targetSampleHeight = 720
): Promise<CVAnalysisResult> {
  const t0 = performance.now();
  const images = await Promise.all(strips.map((s) => loadImage(s.dataUrl)));

  const features: StripCVFeatures[] = [];

  for (let idx = 0; idx < images.length; idx++) {
    const img = images[idx];
    const scale = targetSampleHeight / img.height;
    const w = Math.max(24, Math.round(img.width * scale));
    const h = targetSampleHeight;

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Unable to allocate 2D canvas context.');

    ctx.drawImage(img, 0, 0, w, h);
    const { data } = ctx.getImageData(0, 0, w, h);

    // Estimate paper luminance (90th percentile of sampled pixels)
    const lumSamples: number[] = [];
    const rBg: number[] = [];
    const gBg: number[] = [];
    const bBg: number[] = [];

    for (let y = 0; y < h; y += 4) {
      for (let x = 0; x < w; x += 4) {
        const p = (y * w + x) * 4;
        const r = data[p];
        const g = data[p + 1];
        const b = data[p + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        lumSamples.push(lum);
        if (lum > 185) {
          rBg.push(r);
          gBg.push(g);
          bBg.push(b);
        }
      }
    }

    lumSamples.sort((a, b) => a - b);
    const paperLum =
      lumSamples[Math.floor(lumSamples.length * 0.9)] ?? 245;
    const inkThreshold = Math.max(40, paperLum - 38);

    const avgBgRgb: [number, number, number] = [
      rBg.length > 0 ? median(rBg) : 248,
      gBg.length > 0 ? median(gBg) : 248,
      bBg.length > 0 ? median(bBg) : 248,
    ];

    const horizontalProfile = new Float32Array(h);
    const leftEdgeInk = new Float32Array(h);
    const rightEdgeInk = new Float32Array(h);
    const leftEdgeBg = new Float32Array(h);
    const rightEdgeBg = new Float32Array(h);

    let totalInkPixels = 0;
    const verticalColInk = new Float32Array(w);

    for (let y = 0; y < h; y++) {
      let rowInkSum = 0;
      for (let x = 0; x < w; x++) {
        const p = (y * w + x) * 4;
        const lum =
          0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2];
        const inkStrength =
          lum < inkThreshold
            ? clamp01((paperLum - lum) / Math.max(40, paperLum))
            : 0;
        if (inkStrength > 0.1) {
          rowInkSum += inkStrength;
          verticalColInk[x] += inkStrength;
          totalInkPixels++;
        }
      }
      horizontalProfile[y] = rowInkSum / w;

      // Leftmost 2 columns ink & leftmost 4 columns background luminance
      let lInk = 0;
      let rInk = 0;
      let lBg = 0;
      let rBgSum = 0;
      const bgCols = Math.min(5, Math.floor(w / 4));

      for (let k = 0; k < 2; k++) {
        const pl = (y * w + k) * 4;
        const lumL =
          0.299 * data[pl] + 0.587 * data[pl + 1] + 0.114 * data[pl + 2];
        lInk += clamp01((paperLum - lumL) / Math.max(40, paperLum)) * (k === 0 ? 0.65 : 0.35);

        const pr = (y * w + (w - 1 - k)) * 4;
        const lumR =
          0.299 * data[pr] + 0.587 * data[pr + 1] + 0.114 * data[pr + 2];
        rInk += clamp01((paperLum - lumR) / Math.max(40, paperLum)) * (k === 0 ? 0.65 : 0.35);
      }

      for (let k = 0; k < bgCols; k++) {
        const pl = (y * w + k) * 4;
        lBg += 0.299 * data[pl] + 0.587 * data[pl + 1] + 0.114 * data[pl + 2];
        const pr = (y * w + (w - 1 - k)) * 4;
        rBgSum +=
          0.299 * data[pr] + 0.587 * data[pr + 1] + 0.114 * data[pr + 2];
      }

      leftEdgeInk[y] = lInk;
      rightEdgeInk[y] = rInk;
      leftEdgeBg[y] = lBg / bgCols / 255;
      rightEdgeBg[y] = rBgSum / bgCols / 255;
    }

    // Detect clean left/right outer page margin (columns with near-zero ink at left/right sides)
    let leftBlankCols = 0;
    for (let x = 0; x < Math.floor(w * 0.55); x++) {
      if (verticalColInk[x] / h < 0.008) leftBlankCols++;
      else break;
    }
    let rightBlankCols = 0;
    for (let x = w - 1; x >= Math.floor(w * 0.45); x--) {
      if (verticalColInk[x] / h < 0.008) rightBlankCols++;
      else break;
    }

    const leftMarginScore = clamp01(leftBlankCols / (w * 0.28));
    const rightMarginScore = clamp01(rightBlankCols / (w * 0.28));

    const { bands, medianLineHeight, medianLineSpacing } = extractLineBands(
      horizontalProfile,
      h
    );

    features.push({
      stripIndex: idx,
      width: img.width,
      height: img.height,
      leftMarginScore,
      rightMarginScore,
      avgBgRgb,
      inkDensity: totalInkPixels / (w * h),
      lineCount: bands.length,
      medianLineHeight,
      medianLineSpacing,
      lineBands: bands,
      horizontalProfile,
      leftEdgeInk,
      rightEdgeInk,
      leftEdgeBg,
      rightEdgeBg,
    });
  }

  const n = features.length;
  const matrix: PairwiseCVMetrics[][] = Array.from({ length: n }, () =>
    new Array<PairwiseCVMetrics>(n)
  );

  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) {
        matrix[i][j] = {
          leftIdx: i,
          rightIdx: j,
          edgeMatch: 0,
          inkStrokeContinuity: 0,
          bgContinuity: 0,
          lineAlignment: 0,
          fontSpacingMatch: 0,
          combinedCvScore: 0,
          seamInkHits: 0,
        };
        continue;
      }

      const fi = features[i];
      const fj = features[j];
      const h = targetSampleHeight;

      // 1. Edge & Ink Stroke Continuity across cut boundary (right edge of i -> left edge of j)
      let l1Diff = 0;
      let inkIntersect = 0;
      let inkUnion = 0;
      let seamInkHits = 0;

      for (let y = 0; y < h; y++) {
        const a = fi.rightEdgeInk[y];
        const b = fj.leftEdgeInk[y];
        l1Diff += Math.abs(a - b);

        // Allow 1px vertical tolerance for slight aliasing
        const bPrev = y > 0 ? fj.leftEdgeInk[y - 1] : 0;
        const bNext = y + 1 < h ? fj.leftEdgeInk[y + 1] : 0;
        const bSoft = Math.max(b, 0.7 * bPrev, 0.7 * bNext);

        const aPrev = y > 0 ? fi.rightEdgeInk[y - 1] : 0;
        const aNext = y + 1 < h ? fi.rightEdgeInk[y + 1] : 0;
        const aSoft = Math.max(a, 0.7 * aPrev, 0.7 * aNext);

        if (a > 0.16 && bSoft > 0.16) {
          inkIntersect += Math.min(a, bSoft);
          seamInkHits++;
        } else if (b > 0.16 && aSoft > 0.16) {
          inkIntersect += Math.min(b, aSoft);
          seamInkHits++;
        }
        inkUnion += Math.max(a, b);
      }

      const rawEdgeColSim = clamp01(1 - (l1Diff / h) * 4.5);
      const inkStrokeContinuity =
        inkUnion > 0.5 ? clamp01((inkIntersect / inkUnion) * 1.45) : 0.45;
      const edgeMatch = clamp01(0.45 * rawEdgeColSim + 0.55 * inkStrokeContinuity);

      // 2. Background & Pixel Continuity Analysis
      const rgbDist =
        Math.sqrt(
          Math.pow(fi.avgBgRgb[0] - fj.avgBgRgb[0], 2) +
            Math.pow(fi.avgBgRgb[1] - fj.avgBgRgb[1], 2) +
            Math.pow(fi.avgBgRgb[2] - fj.avgBgRgb[2], 2)
        ) / 441.67;

      let bgProfileDiff = 0;
      for (let y = 0; y < h; y++) {
        bgProfileDiff += Math.abs(fi.rightEdgeBg[y] - fj.leftEdgeBg[y]);
      }
      const bgStripSim = clamp01(1 - (bgProfileDiff / h) * 5.0);
      const bgContinuity = clamp01(0.65 * bgStripSim + 0.35 * (1 - rgbDist * 4));

      // 3. Font, Text Size, Line Alignment & Spacing Analysis (NCC of horizontal ink projection)
      let dot = 0;
      let normA = 0;
      let normB = 0;
      for (let y = 0; y < h; y++) {
        const pa = fi.horizontalProfile[y];
        const pb = fj.horizontalProfile[y];
        dot += pa * pb;
        normA += pa * pa;
        normB += pb * pb;
      }
      const ncc =
        normA > 1e-6 && normB > 1e-6
          ? dot / (Math.sqrt(normA) * Math.sqrt(normB))
          : 0.3;
      const lineAlignment = clamp01(ncc);

      const lineHeightSim =
        fi.medianLineHeight > 0 && fj.medianLineHeight > 0
          ? 1 -
            Math.abs(fi.medianLineHeight - fj.medianLineHeight) /
              Math.max(fi.medianLineHeight, fj.medianLineHeight)
          : 0.6;
      const spacingSim =
        fi.medianLineSpacing > 0 && fj.medianLineSpacing > 0
          ? 1 -
            Math.abs(fi.medianLineSpacing - fj.medianLineSpacing) /
              Math.max(fi.medianLineSpacing, fj.medianLineSpacing)
          : 0.6;
      const fontSpacingMatch = clamp01(0.5 * lineHeightSim + 0.5 * spacingSim);

      const combinedCvScore = clamp01(
        0.38 * edgeMatch +
          0.22 * bgContinuity +
          0.28 * lineAlignment +
          0.12 * fontSpacingMatch
      );

      matrix[i][j] = {
        leftIdx: i,
        rightIdx: j,
        edgeMatch,
        inkStrokeContinuity,
        bgContinuity,
        lineAlignment,
        fontSpacingMatch,
        combinedCvScore,
        seamInkHits,
      };
    }
  }

  return {
    features,
    matrix,
    processingTimeMs: Math.round(performance.now() - t0),
  };
}
