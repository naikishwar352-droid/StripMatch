export interface StripItem {
  id: string;
  uploadIndex: number;
  fileName: string;
  dataUrl: string;
  width: number;
  height: number;
  mimeType: string;
}

export interface LineBand {
  top: number;
  bottom: number;
  baseline: number;
  height: number;
  density: number;
}

export interface StripCVFeatures {
  stripIndex: number;
  width: number;
  height: number;
  leftMarginScore: number;
  rightMarginScore: number;
  avgBgRgb: [number, number, number];
  inkDensity: number;
  lineCount: number;
  medianLineHeight: number;
  medianLineSpacing: number;
  lineBands: LineBand[];
  horizontalProfile: Float32Array;
  leftEdgeInk: Float32Array;
  rightEdgeInk: Float32Array;
  leftEdgeBg: Float32Array;
  rightEdgeBg: Float32Array;
}

export interface PairwiseCVMetrics {
  leftIdx: number;
  rightIdx: number;
  edgeMatch: number;
  inkStrokeContinuity: number;
  bgContinuity: number;
  lineAlignment: number;
  fontSpacingMatch: number;
  combinedCvScore: number;
  seamInkHits: number;
}

export interface CVAnalysisResult {
  features: StripCVFeatures[];
  matrix: PairwiseCVMetrics[][];
  processingTimeMs: number;
}

export interface GeminiLineOCR {
  lineNumber: number;
  text: string;
  leftBoundaryFragment: string;
  rightBoundaryFragment: string;
}

export interface GeminiStripOCR {
  stripIndex: number;
  detectedFontStyle: string;
  estimatedLineCount: number;
  hasLeftMargin: boolean;
  hasRightMargin: boolean;
  lines: GeminiLineOCR[];
}

export interface GeminiBoundaryPair {
  leftStripIndex: number;
  rightStripIndex: number;
  characterBoundaryScore: number;
  textContinuityScore: number;
  evidence: string;
  exampleJoin: string;
}

export interface GeminiCandidateSequence {
  sequence: number[];
  confidence: number;
  rationale: string;
}

export interface GeminiAnalysisResult {
  stripsOcr: GeminiStripOCR[];
  boundaryPairs: GeminiBoundaryPair[];
  predictedSequences: GeminiCandidateSequence[];
  typographySummary: {
    dominantFontFamily: string;
    alignmentStyle: string;
    lineSpacingConsistency: string;
    pageLayoutNotes: string;
  };
}

export interface SignalWeights {
  imageEdgeMatch: number;
  backgroundContinuity: number;
  fontLineAlignment: number;
  characterWordBoundary: number;
  ocrTextContinuity: number;
  deepLearningPrior: number;
  marginPriors: number;
}

export const DEFAULT_SIGNAL_WEIGHTS: SignalWeights = {
  imageEdgeMatch: 0.18,
  backgroundContinuity: 0.12,
  fontLineAlignment: 0.18,
  characterWordBoundary: 0.22,
  ocrTextContinuity: 0.18,
  deepLearningPrior: 0.08,
  marginPriors: 0.04,
};

export interface SeamDiagnostic {
  position: number;
  leftStripIdx: number;
  rightStripIdx: number;
  edgeScore: number;
  bgScore: number;
  layoutScore: number;
  boundaryScore: number;
  continuityScore: number;
  combinedScore: number;
  seamInkHits: number;
  evidence: string;
  exampleJoin: string;
}

export interface CandidateSolution {
  rank: number;
  sequence: number[];
  totalScore: number;
  confidencePct: number;
  breakdown: {
    edgeAvg: number;
    bgAvg: number;
    layoutAvg: number;
    boundaryAvg: number;
    continuityAvg: number;
    dlPrior: number;
    marginScore: number;
  };
  seamDetails: SeamDiagnostic[];
}
