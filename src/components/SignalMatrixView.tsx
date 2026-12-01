import React, { useMemo, useState } from 'react';
import type {
  CVAnalysisResult,
  GeminiAnalysisResult,
  SignalWeights,
} from '../types/strips';

interface SignalMatrixViewProps {
  cvResult: CVAnalysisResult | null;
  geminiResult: GeminiAnalysisResult | null;
  weights: SignalWeights;
}

type MatrixLayer =
  | 'combined'
  | 'edge'
  | 'bg'
  | 'layout'
  | 'boundary'
  | 'continuity';

export const SignalMatrixView: React.FC<SignalMatrixViewProps> = ({
  cvResult,
  geminiResult,
  weights,
}) => {
  const [layer, setLayer] = useState<MatrixLayer>('combined');

  const matrixValues = useMemo(() => {
    if (!cvResult) return null;
    const n = 8;
    const boundaryMat = Array.from({ length: n }, () => new Array<number>(n).fill(0.15));
    const continuityMat = Array.from({ length: n }, () => new Array<number>(n).fill(0.15));

    if (geminiResult) {
      for (const p of geminiResult.boundaryPairs) {
        if (
          p.leftStripIndex >= 0 &&
          p.leftStripIndex < n &&
          p.rightStripIndex >= 0 &&
          p.rightStripIndex < n &&
          p.leftStripIndex !== p.rightStripIndex
        ) {
          boundaryMat[p.leftStripIndex][p.rightStripIndex] = Math.max(
            boundaryMat[p.leftStripIndex][p.rightStripIndex],
            p.characterBoundaryScore
          );
          continuityMat[p.leftStripIndex][p.rightStripIndex] = Math.max(
            continuityMat[p.leftStripIndex][p.rightStripIndex],
            p.textContinuityScore
          );
        }
      }
    }

    const wSum =
      weights.imageEdgeMatch +
        weights.backgroundContinuity +
        weights.fontLineAlignment +
        (geminiResult ? weights.characterWordBoundary : 0) +
        (geminiResult ? weights.ocrTextContinuity : 0) || 1;

    return Array.from({ length: n }, (_, i) =>
      Array.from({ length: n }, (_, j) => {
        if (i === j) return null;
        const cv = cvResult.matrix[i][j];
        const layoutVal = 0.7 * cv.lineAlignment + 0.3 * cv.fontSpacingMatch;
        if (layer === 'edge') return cv.edgeMatch;
        if (layer === 'bg') return cv.bgContinuity;
        if (layer === 'layout') return layoutVal;
        if (layer === 'boundary') return boundaryMat[i][j];
        if (layer === 'continuity') return continuityMat[i][j];
        return (
          (weights.imageEdgeMatch * cv.edgeMatch +
            weights.backgroundContinuity * cv.bgContinuity +
            weights.fontLineAlignment * layoutVal +
            (geminiResult
              ? weights.characterWordBoundary * boundaryMat[i][j] +
                weights.ocrTextContinuity * continuityMat[i][j]
              : 0)) /
          wSum
        );
      })
    );
  }, [cvResult, geminiResult, weights, layer]);

  if (!cvResult || !matrixValues) {
    return (
      <div className="border border-slate-200 bg-white rounded-lg p-10 text-center text-sm text-slate-600">
        Load 8 strips to inspect the 8×8 pairwise compatibility matrix and OCR transcription table.
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* 8x8 Pairwise Matrix */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              8 × 8 Pairwise Adjacency Compatibility Matrix (Row Right Edge → Column Left Edge)
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              CV feature extraction completed in {cvResult.processingTimeMs} ms
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-md border border-slate-200">
            {(
              [
                ['combined', 'Combined'],
                ['edge', 'Edge'],
                ['bg', 'Background'],
                ['layout', 'Lines & Font'],
                ['boundary', 'Char Boundary'],
                ['continuity', 'Text Flow'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setLayer(key)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  layer === key
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="p-4 overflow-x-auto">
          <table className="w-full border-collapse text-xs font-mono tabular-nums">
            <thead>
              <tr>
                <th className="p-2 text-left text-slate-500 font-medium border-b border-slate-200">
                  Left \ Right
                </th>
                {Array.from({ length: 8 }, (_, j) => (
                  <th
                    key={j}
                    className="p-2 text-center text-slate-700 font-semibold border-b border-slate-200"
                  >
                    S{j + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {matrixValues.map((row, i) => (
                <tr key={i} className="border-b border-slate-100 last:border-b-0">
                  <td className="p-2 font-semibold text-slate-700">S{i + 1}</td>
                  {row.map((val, j) => {
                    if (val === null) {
                      return (
                        <td
                          key={j}
                          className="p-2 text-center text-slate-300 bg-slate-50"
                        >
                          —
                        </td>
                      );
                    }
                    const pct = Math.round(val * 100);
                    const bgOpacity = Math.max(0.04, Math.min(0.32, val * 0.34));
                    return (
                      <td
                        key={j}
                        className="p-2 text-center border border-white text-slate-900"
                        style={{
                          backgroundColor:
                            val >= 0.65
                              ? `rgba(29, 78, 216, ${bgOpacity})`
                              : `rgba(100, 116, 139, ${bgOpacity * 0.55})`,
                        }}
                      >
                        {pct}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Per-Strip OCR & Typographic Layout Table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Printed Text OCR, Margin Priors &amp; Line Spacing Telemetry
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Literal strip fragments preserved without inventing or altering cut words
            </p>
          </div>
          {geminiResult?.typographySummary && (
            <div className="text-xs text-slate-600">
              {geminiResult.typographySummary.dominantFontFamily} ·{' '}
              {geminiResult.typographySummary.alignmentStyle}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <th className="py-2.5 px-4 font-medium">Strip</th>
                <th className="py-2.5 px-4 font-medium">Lines</th>
                <th className="py-2.5 px-4 font-medium">Line H / Gap</th>
                <th className="py-2.5 px-4 font-medium">Margins (L / R)</th>
                <th className="py-2.5 px-4 font-medium">Sample OCR Lines &amp; Cut Fragments</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {cvResult.features.map((feat, idx) => {
                const ocr = geminiResult?.stripsOcr.find(
                  (s) => s.stripIndex === idx
                );
                const sampleLines = ocr?.lines.slice(0, 4) ?? [];
                return (
                  <tr key={idx} className="hover:bg-slate-50/60 align-top">
                    <td className="py-3 px-4 font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      S{idx + 1}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {ocr?.estimatedLineCount ?? feat.lineCount}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {feat.medianLineHeight.toFixed(1)}px / {feat.medianLineSpacing.toFixed(1)}px
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {(feat.leftMarginScore * 100).toFixed(0)}% / {(feat.rightMarginScore * 100).toFixed(0)}%
                    </td>
                    <td className="py-3 px-4 text-slate-700">
                      {sampleLines.length > 0 ? (
                        <div className="space-y-1 font-mono text-[11px]">
                          {sampleLines.map((l) => (
                            <div key={l.lineNumber} className="truncate max-w-2xl">
                              <span className="text-slate-400 mr-2">
                                L{l.lineNumber}:
                              </span>
                              <span>{l.text}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <span className="text-slate-400">
                          Run OCR &amp; Deep Learning analysis to populate strip fragments.
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
