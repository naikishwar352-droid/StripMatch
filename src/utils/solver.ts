import type {
  CVAnalysisResult,
  CandidateSolution,
  GeminiAnalysisResult,
  GeminiBoundaryPair,
  SeamDiagnostic,
  SignalWeights,
} from '../types/strips';

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

/**
 * Exact global optimization over all 8! = 40,320 permutations of 8 strips.
 * Combines CV pixel/layout matrices with Gemini multimodal OCR/boundary/deep-learning priors.
 */
export function solveStripSequence(
  cv: CVAnalysisResult,
  gemini: GeminiAnalysisResult | null,
  weights: SignalWeights,
  topK = 5
): CandidateSolution[] {
  const n = cv.features.length;
  if (n !== 8) {
    throw new Error(`Expected exactly 8 strips, got ${n}.`);
  }

  // Build 8x8 boundary & continuity matrices from Gemini boundaryPairs
  const boundaryMat: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0.15)
  );
  const continuityMat: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0.15)
  );
  const pairMetaMap = new Map<string, GeminiBoundaryPair>();

  if (gemini) {
    for (const pair of gemini.boundaryPairs) {
      const i = pair.leftStripIndex;
      const j = pair.rightStripIndex;
      if (i >= 0 && i < n && j >= 0 && j < n && i !== j) {
        boundaryMat[i][j] = Math.max(
          boundaryMat[i][j],
          clamp01(pair.characterBoundaryScore)
        );
        continuityMat[i][j] = Math.max(
          continuityMat[i][j],
          clamp01(pair.textContinuityScore)
        );
        pairMetaMap.set(`${i}-${j}`, pair);
      }
    }
  }

  // Deep-learning predicted transition priors from Gemini predictedSequences
  const dlTransitionMat: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0)
  );
  const dlLeftPrior = new Array<number>(n).fill(0);
  const dlRightPrior = new Array<number>(n).fill(0);

  if (gemini && gemini.predictedSequences.length > 0) {
    for (const pred of gemini.predictedSequences) {
      const seq = pred.sequence;
      if (
        Array.isArray(seq) &&
        seq.length === n &&
        new Set(seq).size === n &&
        seq.every((x) => x >= 0 && x < n)
      ) {
        const w = clamp01(pred.confidence);
        dlLeftPrior[seq[0]] = Math.max(dlLeftPrior[seq[0]], w);
        dlRightPrior[seq[n - 1]] = Math.max(dlRightPrior[seq[n - 1]], w);
        for (let k = 0; k < n - 1; k++) {
          const u = seq[k];
          const v = seq[k + 1];
          dlTransitionMat[u][v] = Math.max(dlTransitionMat[u][v], w);
        }
      }
    }
  }

  // Margin priors (leftmost and rightmost strip likelihood)
  const leftMarginPrior = new Array<number>(n).fill(0);
  const rightMarginPrior = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    const cvLeft = cv.features[i].leftMarginScore;
    const cvRight = cv.features[i].rightMarginScore;
    const ocrInfo = gemini?.stripsOcr.find((s) => s.stripIndex === i);
    const geminiLeft = ocrInfo?.hasLeftMargin ? 1 : 0;
    const geminiRight = ocrInfo?.hasRightMargin ? 1 : 0;
    leftMarginPrior[i] = gemini
      ? 0.5 * cvLeft + 0.5 * geminiLeft
      : cvLeft;
    rightMarginPrior[i] = gemini
      ? 0.5 * cvRight + 0.5 * geminiRight
      : cvRight;
  }

  // Normalize weights to sum to 1 (excluding marginPriors which is applied to endpoints)
  const edgeWeight = weights.imageEdgeMatch;
  const bgWeight = weights.backgroundContinuity;
  const layoutWeight = weights.fontLineAlignment;
  const boundaryWeight = gemini ? weights.characterWordBoundary : 0;
  const continuityWeight = gemini ? weights.ocrTextContinuity : 0;
  const dlWeight = gemini ? weights.deepLearningPrior : 0;
  const marginWeight = weights.marginPriors;

  const seamWeightSum =
    edgeWeight +
      bgWeight +
      layoutWeight +
      boundaryWeight +
      continuityWeight +
      dlWeight || 1;

  // Precompute 8x8 combined seam matrix for ultra-fast 8! search
  const seamScore = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const cvPair = cv.matrix[i][j];
      const layoutCombined =
        0.7 * cvPair.lineAlignment + 0.3 * cvPair.fontSpacingMatch;
      const raw =
        (edgeWeight * cvPair.edgeMatch +
          bgWeight * cvPair.bgContinuity +
          layoutWeight * layoutCombined +
          boundaryWeight * boundaryMat[i][j] +
          continuityWeight * continuityMat[i][j] +
          dlWeight * dlTransitionMat[i][j]) /
        seamWeightSum;
      seamScore[i * n + j] = raw;
    }
  }

  // Enumerate all 8! = 40,320 permutations via Heap's algorithm
  const perm = [0, 1, 2, 3, 4, 5, 6, 7];
  const c = new Int32Array(n);

  const topResults: { seq: number[]; score: number }[] = [];
  const allScores: number[] = [];

  const recordPerm = () => {
    let s = 0;
    for (let k = 0; k < 7; k++) {
      s += seamScore[perm[k] * 8 + perm[k + 1]];
    }
    const avgSeam = s / 7;
    const mScore =
      0.5 * leftMarginPrior[perm[0]] +
      0.5 * rightMarginPrior[perm[7]] +
      0.25 * (dlLeftPrior[perm[0]] + dlRightPrior[perm[7]]);
    const total = (1 - marginWeight) * avgSeam + marginWeight * clamp01(mScore);

    allScores.push(total);

    if (topResults.length < topK) {
      topResults.push({ seq: perm.slice(), score: total });
      topResults.sort((a, b) => b.score - a.score);
    } else if (total > topResults[topResults.length - 1].score) {
      topResults[topResults.length - 1] = { seq: perm.slice(), score: total };
      topResults.sort((a, b) => b.score - a.score);
    }
  };

  recordPerm();
  let idx = 0;
  while (idx < n) {
    if (c[idx] < idx) {
      const swapIdx = idx % 2 === 0 ? 0 : c[idx];
      const tmp = perm[swapIdx];
      perm[swapIdx] = perm[idx];
      perm[idx] = tmp;
      recordPerm();
      c[idx]++;
      idx = 0;
    } else {
      c[idx] = 0;
      idx++;
    }
  }

  // Compute Softmax posterior probability over top-50 candidates to capture realistic ambiguity
  const sortedScores = allScores.slice().sort((a, b) => b - a).slice(0, 60);
  const maxScore = sortedScores[0];
  const temperature = 0.045;
  let expSum = 0;
  for (const sc of sortedScores) {
    expSum += Math.exp((sc - maxScore) / temperature);
  }

  return topResults.map((cand, rankIdx) => {
    const seq = cand.seq;
    const conf = (Math.exp((cand.score - maxScore) / temperature) / expSum) * 100;

    let edgeSum = 0;
    let bgSum = 0;
    let layoutSum = 0;
    let boundarySum = 0;
    let continuitySum = 0;
    let dlSum = 0;

    const seamDetails: SeamDiagnostic[] = [];

    for (let k = 0; k < 7; k++) {
      const u = seq[k];
      const v = seq[k + 1];
      const cvPair = cv.matrix[u][v];
      const layoutVal =
        0.7 * cvPair.lineAlignment + 0.3 * cvPair.fontSpacingMatch;
      const bVal = boundaryMat[u][v];
      const contVal = continuityMat[u][v];
      const meta = pairMetaMap.get(`${u}-${v}`);

      edgeSum += cvPair.edgeMatch;
      bgSum += cvPair.bgContinuity;
      layoutSum += layoutVal;
      boundarySum += bVal;
      continuitySum += contVal;
      dlSum += dlTransitionMat[u][v];

      seamDetails.push({
        position: k,
        leftStripIdx: u,
        rightStripIdx: v,
        edgeScore: cvPair.edgeMatch,
        bgScore: cvPair.bgContinuity,
        layoutScore: layoutVal,
        boundaryScore: bVal,
        continuityScore: contVal,
        combinedScore: seamScore[u * 8 + v],
        seamInkHits: cvPair.seamInkHits,
        evidence:
          meta?.evidence ??
          (cvPair.seamInkHits > 8
            ? `${cvPair.seamInkHits} aligned stroke intersections across cut boundary`
            : 'Line projection & paper background continuity'),
        exampleJoin: meta?.exampleJoin ?? '—',
      });
    }

    const marginScore = clamp01(
      0.5 * leftMarginPrior[seq[0]] + 0.5 * rightMarginPrior[seq[7]]
    );

    return {
      rank: rankIdx + 1,
      sequence: seq,
      totalScore: cand.score,
      confidencePct: Math.max(0.1, Math.min(99.9, conf)),
      breakdown: {
        edgeAvg: edgeSum / 7,
        bgAvg: bgSum / 7,
        layoutAvg: layoutSum / 7,
        boundaryAvg: boundarySum / 7,
        continuityAvg: continuitySum / 7,
        dlPrior: dlSum / 7,
        marginScore,
      },
      seamDetails,
    };
  });
}

export function evaluateCustomSequence(
  sequence: number[],
  cv: CVAnalysisResult,
  gemini: GeminiAnalysisResult | null,
  weights: SignalWeights
): CandidateSolution {
  const n = 8;
  const boundaryMat: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0.15)
  );
  const continuityMat: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0.15)
  );
  const pairMetaMap = new Map<string, GeminiBoundaryPair>();

  if (gemini) {
    for (const pair of gemini.boundaryPairs) {
      const i = pair.leftStripIndex;
      const j = pair.rightStripIndex;
      if (i >= 0 && i < n && j >= 0 && j < n && i !== j) {
        boundaryMat[i][j] = Math.max(
          boundaryMat[i][j],
          clamp01(pair.characterBoundaryScore)
        );
        continuityMat[i][j] = Math.max(
          continuityMat[i][j],
          clamp01(pair.textContinuityScore)
        );
        pairMetaMap.set(`${i}-${j}`, pair);
      }
    }
  }

  const dlTransitionMat: number[][] = Array.from({ length: n }, () =>
    new Array<number>(n).fill(0)
  );
  if (gemini && gemini.predictedSequences.length > 0) {
    for (const pred of gemini.predictedSequences) {
      if (pred.sequence.length === n) {
        const w = clamp01(pred.confidence);
        for (let k = 0; k < n - 1; k++) {
          const u = pred.sequence[k];
          const v = pred.sequence[k + 1];
          dlTransitionMat[u][v] = Math.max(dlTransitionMat[u][v], w);
        }
      }
    }
  }

  const seamWeightSum =
    weights.imageEdgeMatch +
      weights.backgroundContinuity +
      weights.fontLineAlignment +
      (gemini ? weights.characterWordBoundary : 0) +
      (gemini ? weights.ocrTextContinuity : 0) +
      (gemini ? weights.deepLearningPrior : 0) || 1;

  let edgeSum = 0;
  let bgSum = 0;
  let layoutSum = 0;
  let boundarySum = 0;
  let continuitySum = 0;
  let dlSum = 0;
  let seamTotal = 0;

  const seamDetails: SeamDiagnostic[] = [];

  for (let k = 0; k < 7; k++) {
    const u = sequence[k];
    const v = sequence[k + 1];
    const cvPair = cv.matrix[u][v];
    const layoutVal =
      0.7 * cvPair.lineAlignment + 0.3 * cvPair.fontSpacingMatch;
    const bVal = boundaryMat[u][v];
    const contVal = continuityMat[u][v];
    const dlVal = dlTransitionMat[u][v];
    const meta = pairMetaMap.get(`${u}-${v}`);

    const comb =
      (weights.imageEdgeMatch * cvPair.edgeMatch +
        weights.backgroundContinuity * cvPair.bgContinuity +
        weights.fontLineAlignment * layoutVal +
        (gemini ? weights.characterWordBoundary * bVal : 0) +
        (gemini ? weights.ocrTextContinuity * contVal : 0) +
        (gemini ? weights.deepLearningPrior * dlVal : 0)) /
      seamWeightSum;

    edgeSum += cvPair.edgeMatch;
    bgSum += cvPair.bgContinuity;
    layoutSum += layoutVal;
    boundarySum += bVal;
    continuitySum += contVal;
    dlSum += dlVal;
    seamTotal += comb;

    seamDetails.push({
      position: k,
      leftStripIdx: u,
      rightStripIdx: v,
      edgeScore: cvPair.edgeMatch,
      bgScore: cvPair.bgContinuity,
      layoutScore: layoutVal,
      boundaryScore: bVal,
      continuityScore: contVal,
      combinedScore: comb,
      seamInkHits: cvPair.seamInkHits,
      evidence:
        meta?.evidence ??
        (cvPair.seamInkHits > 8
          ? `${cvPair.seamInkHits} aligned stroke intersections across seam`
          : 'Pixel edge & line projection analysis'),
      exampleJoin: meta?.exampleJoin ?? '—',
    });
  }

  const marginScore = clamp01(
    0.5 * cv.features[sequence[0]].leftMarginScore +
      0.5 * cv.features[sequence[7]].rightMarginScore
  );

  return {
    rank: 0,
    sequence: [...sequence],
    totalScore:
      (1 - weights.marginPriors) * (seamTotal / 7) +
      weights.marginPriors * marginScore,
    confidencePct: 0,
    breakdown: {
      edgeAvg: edgeSum / 7,
      bgAvg: bgSum / 7,
      layoutAvg: layoutSum / 7,
      boundaryAvg: boundarySum / 7,
      continuityAvg: continuitySum / 7,
      dlPrior: dlSum / 7,
      marginScore,
    },
    seamDetails,
  };
}
