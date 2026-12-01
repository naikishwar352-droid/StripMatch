import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Download,
  Eye,
  EyeOff,
  FileImage,
  GripVertical,
  RotateCcw,
  ZoomIn,
} from 'lucide-react';
import type {
  CVAnalysisResult,
  CandidateSolution,
  StripItem,
} from '../types/strips';
import { stitchStripsToPng } from '../utils/specimenGenerator';

interface ReconstructedPageViewProps {
  strips: StripItem[];
  sequence: number[];
  activeSolution: CandidateSolution | null;
  cvResult: CVAnalysisResult | null;
  isManualOrder: boolean;
  trueOrderInShuffled: number[] | null;
  isReconstructing: boolean;
  onSequenceChange: (nextSequence: number[]) => void;
  onResetToTopSolution: () => void;
  onLoadSamplePreset: (presetId: string) => void;
}

export const ReconstructedPageView: React.FC<ReconstructedPageViewProps> = ({
  strips,
  sequence,
  activeSolution,
  cvResult,
  isManualOrder,
  trueOrderInShuffled,
  isReconstructing,
  onSequenceChange,
  onResetToTopSolution,
  onLoadSamplePreset,
}) => {
  const [showSeamGuides, setShowSeamGuides] = useState(false);
  const [showBaselines, setShowBaselines] = useState(false);
  const [zoomMode, setZoomMode] = useState<'fit' | '100' | '135'>('fit');
  const [dragFromPos, setDragFromPos] = useState<number | null>(null);
  const [swapSelectionPos, setSwapSelectionPos] = useState<number | null>(null);
  const [verifyTruth, setVerifyTruth] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    setVerifyTruth(false);
    setSwapSelectionPos(null);
  }, [strips]);

  const handleMove = (fromPos: number, toPos: number) => {
    if (toPos < 0 || toPos >= sequence.length || fromPos === toPos) return;
    const next = [...sequence];
    const [moved] = next.splice(fromPos, 1);
    next.splice(toPos, 0, moved);
    onSequenceChange(next);
  };

  const handleSwapClick = (pos: number) => {
    if (swapSelectionPos === null) {
      setSwapSelectionPos(pos);
    } else if (swapSelectionPos === pos) {
      setSwapSelectionPos(null);
    } else {
      const next = [...sequence];
      const tmp = next[swapSelectionPos];
      next[swapSelectionPos] = next[pos];
      next[pos] = tmp;
      onSequenceChange(next);
      setSwapSelectionPos(null);
    }
  };

  const handleExportPng = async () => {
    if (strips.length !== 8) return;
    setExporting(true);
    try {
      const pngUrl = await stitchStripsToPng(strips, sequence);
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = `reconstructed_page_${Date.now()}.png`;
      a.click();
    } finally {
      setExporting(false);
    }
  };

  if (strips.length !== 8) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[600px] border border-slate-200 bg-white rounded-lg p-10 text-center">
        <div className="w-12 h-12 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-600 mb-5">
          <FileImage className="w-6 h-6" />
        </div>
        <h2 className="font-display text-xl font-semibold text-slate-900 text-balance max-w-md mb-2">
          Upload 8 vertical printed text strips to reconstruct the original page
        </h2>
        <p className="text-sm text-slate-600 max-w-lg mb-8 leading-relaxed">
          Provide 8 randomly ordered strips cut from a single printed document. The solver fuses printed OCR, cut-word boundary matching, horizontal line baselines, edge stroke continuity, and paper background gradients across all 40,320 permutations.
        </p>

        <div className="w-full max-w-xl border-t border-slate-200 pt-6">
          <div className="text-xs font-medium text-slate-500 mb-3">
            Or generate 8 shuffled PNG strips from a printed test document
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <button
              type="button"
              onClick={() => onLoadSamplePreset('archival-essay')}
              className="px-4 py-2.5 text-left border border-slate-200 rounded-lg hover:border-blue-600 hover:bg-blue-50/40 transition-colors"
            >
              <div className="text-sm font-semibold text-slate-900">Archival Essay</div>
              <div className="text-xs text-slate-500 mt-0.5">Serif · Warm rag</div>
            </button>
            <button
              type="button"
              onClick={() => onLoadSamplePreset('legal-clause')}
              className="px-4 py-2.5 text-left border border-slate-200 rounded-lg hover:border-blue-600 hover:bg-blue-50/40 transition-colors"
            >
              <div className="text-sm font-semibold text-slate-900">Legal Clause</div>
              <div className="text-xs text-slate-500 mt-0.5">Dense sans · Bond</div>
            </button>
            <button
              type="button"
              onClick={() => onLoadSamplePreset('technical-spec')}
              className="px-4 py-2.5 text-left border border-slate-200 rounded-lg hover:border-blue-600 hover:bg-blue-50/40 transition-colors"
            >
              <div className="text-sm font-semibold text-slate-900">Optical Spec</div>
              <div className="text-xs text-slate-500 mt-0.5">Technical · Lab stock</div>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const matchedPositions =
    trueOrderInShuffled && trueOrderInShuffled.length === 8
      ? sequence.filter((sIdx, pos) => sIdx === trueOrderInShuffled[pos]).length
      : null;

  const firstCvFeature = cvResult?.features[sequence[0]];

  return (
    <div className="flex flex-col gap-4">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 bg-white border border-slate-200 rounded-lg">
        <div className="flex items-center gap-3 text-xs text-slate-600 font-mono tabular-nums">
          <span>
            Order: [{sequence.map((s) => `S${s + 1}`).join(' · ')}]
          </span>
          {activeSolution && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                /
              </span>
              <span className="text-slate-900 font-semibold">
                {isManualOrder
                  ? `Manual score ${(activeSolution.totalScore * 100).toFixed(1)}%`
                  : `Confidence ${activeSolution.confidencePct.toFixed(1)}%`}
              </span>
            </>
          )}
          {verifyTruth && matchedPositions !== null && (
            <>
              <span aria-hidden="true" className="text-slate-300">
                /
              </span>
              <span
                className={
                  matchedPositions === 8
                    ? 'text-emerald-700 font-semibold'
                    : 'text-amber-700 font-semibold'
                }
              >
                Ground Truth: {matchedPositions}/8 Exact
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isManualOrder && (
            <button
              type="button"
              onClick={onResetToTopSolution}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 border border-blue-200 rounded-md hover:bg-blue-100 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Restore Best Order
            </button>
          )}

          {trueOrderInShuffled && (
            <button
              type="button"
              onClick={() => setVerifyTruth((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                verifyTruth
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              <Check className="w-3.5 h-3.5" />
              {verifyTruth ? 'Hide Truth' : 'Verify Truth'}
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowSeamGuides((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
              showSeamGuides
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
            }`}
          >
            {showSeamGuides ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            Seam Guides
          </button>

          {cvResult && (
            <button
              type="button"
              onClick={() => setShowBaselines((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showBaselines
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Baselines
            </button>
          )}

          <div className="flex items-center bg-slate-100 p-0.5 rounded-md border border-slate-200">
            <ZoomIn className="w-3.5 h-3.5 text-slate-500 mx-1.5" />
            {(['fit', '100', '135'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setZoomMode(mode)}
                className={`px-2 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap ${
                  zoomMode === mode
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {mode === 'fit' ? 'Fit' : `${mode}%`}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={handleExportPng}
            disabled={exporting}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            {exporting ? 'Stitching...' : 'Export PNG'}
          </button>
        </div>
      </div>

      {/* Interactive Manual Correction Strip Rail */}
      <div className="bg-white border border-slate-200 rounded-lg p-3">
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-medium text-slate-700">
            Left-to-Right Sequence Rail — Drag to reorder, click two slots to swap, or use arrows
          </span>
          {swapSelectionPos !== null && (
            <span className="text-xs font-medium text-blue-700">
              Select second slot to swap with Pos {swapSelectionPos + 1}
            </span>
          )}
        </div>
        <div className="grid grid-cols-8 gap-1.5">
          {sequence.map((stripIdx, pos) => {
            const strip = strips[stripIdx];
            const seam = activeSolution?.seamDetails[pos];
            const isCorrectTruth =
              verifyTruth && trueOrderInShuffled
                ? trueOrderInShuffled[pos] === stripIdx
                : null;
            const isSelectedSwap = swapSelectionPos === pos;

            return (
              <div
                key={`slot-${pos}-${strip.id}`}
                draggable
                onDragStart={() => setDragFromPos(pos)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragFromPos !== null) {
                    handleMove(dragFromPos, pos);
                    setDragFromPos(null);
                  }
                }}
                onClick={() => handleSwapClick(pos)}
                className={`group relative flex flex-col justify-between p-2 rounded-md border cursor-pointer select-none transition-colors ${
                  isSelectedSwap
                    ? 'border-blue-600 bg-blue-50'
                    : isCorrectTruth === true
                    ? 'border-emerald-500 bg-emerald-50/40'
                    : isCorrectTruth === false
                    ? 'border-rose-400 bg-rose-50/40'
                    : 'border-slate-200 bg-slate-50/60 hover:border-slate-300 hover:bg-slate-100/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[11px] font-mono font-semibold text-slate-900 tabular-nums">
                    S{stripIdx + 1}
                  </span>
                  <GripVertical className="w-3 h-3 text-slate-400" />
                </div>
                <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                  Pos {pos + 1}
                </div>
                <div className="flex items-center justify-between mt-1.5 pt-1 border-t border-slate-200/80">
                  <button
                    type="button"
                    aria-label={`Move strip S${stripIdx + 1} left`}
                    disabled={pos === 0}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMove(pos, pos - 1);
                    }}
                    className="p-0.5 text-slate-500 hover:text-slate-900 disabled:opacity-25"
                  >
                    <ArrowLeft className="w-3 h-3" />
                  </button>
                  {seam ? (
                    <span
                      className={`text-[10px] font-mono tabular-nums ${
                        seam.combinedScore >= 0.7
                          ? 'text-emerald-700'
                          : seam.combinedScore >= 0.45
                          ? 'text-amber-700'
                          : 'text-rose-700'
                      }`}
                      title={`Seam ${pos + 1}-${pos + 2} score`}
                    >
                      {(seam.combinedScore * 100).toFixed(0)}%
                    </span>
                  ) : (
                    <span className="text-[10px] text-slate-400 font-mono">
                      end
                    </span>
                  )}
                  <button
                    type="button"
                    aria-label={`Move strip S${stripIdx + 1} right`}
                    disabled={pos === 7}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleMove(pos, pos + 1);
                    }}
                    className="p-0.5 text-slate-500 hover:text-slate-900 disabled:opacity-25"
                  >
                    <ArrowRight className="w-3 h-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Reconstructed Full Page Viewport */}
      <div className="relative bg-slate-200/70 border border-slate-200 rounded-lg p-6 overflow-auto min-h-[640px] flex justify-center items-start">
        {isReconstructing && (
          <div className="absolute inset-0 z-20 bg-white/80 backdrop-blur-[1px] flex flex-col items-center justify-center p-6 text-center">
            <div className="w-7 h-7 border-2 border-blue-600 border-t-transparent rounded-full animate-spin mb-3" />
            <div className="text-sm font-semibold text-slate-900">
              Analyzing printed OCR, word boundaries &amp; pixel continuity
            </div>
            <div className="text-xs text-slate-600 mt-1">
              Evaluating all 40,320 strip permutations across 7 forensic signals
            </div>
          </div>
        )}

        <div
          className="relative bg-white shadow-sm border border-slate-300 flex flex-row shrink-0"
          style={{
            width:
              zoomMode === 'fit'
                ? 'min(100%, 780px)'
                : zoomMode === '100'
                ? '960px'
                : '1296px',
          }}
        >
          {sequence.map((stripIdx, pos) => {
            const strip = strips[stripIdx];
            return (
              <div
                key={`render-${pos}-${strip.id}`}
                className="relative flex-1 min-w-0"
              >
                <img
                  src={strip.dataUrl}
                  alt={`Reconstructed strip position ${pos + 1} (S${stripIdx + 1})`}
                  referrerPolicy="no-referrer"
                  className="block w-full h-auto select-none pointer-events-none"
                />
                {showSeamGuides && (
                  <>
                    {pos < 7 && (
                      <div className="absolute top-0 right-0 bottom-0 w-px bg-blue-600/70 pointer-events-none" />
                    )}
                    <div className="absolute top-2 left-1.5 px-1.5 py-0.5 bg-slate-900/80 text-white text-[10px] font-mono tabular-nums rounded pointer-events-none">
                      S{stripIdx + 1}
                    </div>
                  </>
                )}
              </div>
            );
          })}

          {/* Horizontal baseline projection overlay */}
          {showBaselines && firstCvFeature && (
            <div className="absolute inset-0 pointer-events-none overflow-hidden">
              {firstCvFeature.lineBands.map((band, idx) => (
                <div
                  key={idx}
                  className="absolute left-0 right-0 border-t border-cyan-500/45"
                  style={{
                    top: `${(band.baseline / 720) * 100}%`,
                  }}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
