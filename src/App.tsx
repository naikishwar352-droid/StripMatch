import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Layers,
  RotateCcw,
  Shuffle,
  Trash2,
  Upload,
} from 'lucide-react';
import { ReconstructedPageView } from './components/ReconstructedPageView';
import { SeamInspectorView } from './components/SeamInspectorView';
import { SignalMatrixView } from './components/SignalMatrixView';
import {
  DEFAULT_SIGNAL_WEIGHTS,
  type CVAnalysisResult,
  type CandidateSolution,
  type GeminiAnalysisResult,
  type SignalWeights,
  type StripItem,
} from './types/strips';
import { analyzeStripsCV } from './utils/cvAnalysis';
import { evaluateCustomSequence, solveStripSequence } from './utils/solver';
import {
  SPECIMEN_PRESETS,
  generateShuffledSpecimen,
} from './utils/specimenGenerator';

type ActiveView = 'page' | 'seams' | 'matrix' | 'method';

function readFileAsStrip(file: File, uploadIndex: number): Promise<StripItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        resolve({
          id: `${file.name}-${uploadIndex}-${Date.now()}`,
          uploadIndex,
          fileName: file.name,
          dataUrl,
          width: img.naturalWidth,
          height: img.naturalHeight,
          mimeType: file.type || 'image/png',
        });
      };
      img.onerror = () =>
        reject(new Error(`Unable to decode image file: ${file.name}`));
      img.src = dataUrl;
    };
    reader.onerror = () =>
      reject(new Error(`Failed to read file: ${file.name}`));
    reader.readAsDataURL(file);
  });
}

export default function App() {
  const [activeView, setActiveView] = useState<ActiveView>('page');
  const [strips, setStrips] = useState<StripItem[]>([]);
  const [trueOrderInShuffled, setTrueOrderInShuffled] = useState<number[] | null>(
    null
  );

  const [cvResult, setCvResult] = useState<CVAnalysisResult | null>(null);
  const [geminiResult, setGeminiResult] = useState<GeminiAnalysisResult | null>(
    null
  );
  const [weights, setWeights] = useState<SignalWeights>(DEFAULT_SIGNAL_WEIGHTS);

  const [selectedCandidateIdx, setSelectedCandidateIdx] = useState<number>(0);
  const [manualSequence, setManualSequence] = useState<number[] | null>(null);

  const [isReconstructing, setIsReconstructing] = useState(false);
  const [isGeneratingSpecimen, setIsGeneratingSpecimen] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Instant exact 8! permutation solver whenever CV, Gemini, or weights change
  const candidates: CandidateSolution[] = useMemo(() => {
    if (!cvResult || strips.length !== 8) return [];
    return solveStripSequence(cvResult, geminiResult, weights, 5);
  }, [cvResult, geminiResult, weights, strips.length]);

  const activeSequence = useMemo(() => {
    if (manualSequence && manualSequence.length === 8) return manualSequence;
    if (candidates[selectedCandidateIdx]) {
      return candidates[selectedCandidateIdx].sequence;
    }
    return [0, 1, 2, 3, 4, 5, 6, 7];
  }, [manualSequence, candidates, selectedCandidateIdx]);

  const activeSolution: CandidateSolution | null = useMemo(() => {
    if (!cvResult || strips.length !== 8) return null;
    if (manualSequence) {
      return evaluateCustomSequence(manualSequence, cvResult, geminiResult, weights);
    }
    return candidates[selectedCandidateIdx] ?? null;
  }, [
    cvResult,
    strips.length,
    manualSequence,
    geminiResult,
    weights,
    candidates,
    selectedCandidateIdx,
  ]);

  const runFullPipeline = useCallback(async (loadedStrips: StripItem[]) => {
    if (loadedStrips.length !== 8) return;
    setErrorMsg(null);
    setIsReconstructing(true);
    setManualSequence(null);
    setSelectedCandidateIdx(0);

    try {
      // 1. Run deterministic pixel/layout CV analysis in parallel with Gemini multimodal OCR/sequence prediction
      const cvPromise = analyzeStripsCV(loadedStrips);
      const apiPromise = fetch('/api/reconstruct', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          strips: loadedStrips.map((s, idx) => ({
            uploadIndex: idx,
            fileName: s.fileName,
            dataUrl: s.dataUrl,
          })),
        }),
      });

      const [cvData, apiRes] = await Promise.all([cvPromise, apiPromise]);
      setCvResult(cvData);

      const payload = (await apiRes.json()) as GeminiAnalysisResult & {
        error?: string;
      };
      if (!apiRes.ok) {
        throw new Error(
          payload.error || `Reconstruction API failed with status ${apiRes.status}`
        );
      }
      setGeminiResult(payload);
    } catch (err: unknown) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Failed to reconstruct strip order.';
      setErrorMsg(msg);
      setGeminiResult(null);
    } finally {
      setIsReconstructing(false);
    }
  }, []);

  const handleFilesSelected = async (files: FileList | File[]) => {
    const imageFiles = Array.from(files).filter((f) =>
      f.type.startsWith('image/')
    );
    if (imageFiles.length === 0) {
      setErrorMsg('Please select PNG, JPG, or WebP strip image files.');
      return;
    }

    setErrorMsg(null);
    try {
      // If user uploads 8 files at once, replace batch; if <8 and current batch <8, append up to 8
      if (imageFiles.length === 8) {
        const items = await Promise.all(
          imageFiles.map((file, idx) => readFileAsStrip(file, idx))
        );
        setStrips(items);
        setTrueOrderInShuffled(null);
        setGeminiResult(null);
        setCvResult(null);
        await runFullPipeline(items);
      } else if (strips.length + imageFiles.length <= 8 && strips.length < 8) {
        const startIdx = strips.length;
        const added = await Promise.all(
          imageFiles.map((file, idx) => readFileAsStrip(file, startIdx + idx))
        );
        const combined = [...strips, ...added];
        setStrips(combined);
        setTrueOrderInShuffled(null);
        setGeminiResult(null);
        setCvResult(null);
        if (combined.length === 8) {
          await runFullPipeline(combined);
        }
      } else {
        setErrorMsg(
          `Expected exactly 8 strips. You provided ${imageFiles.length} image(s) while ${strips.length} were already loaded. Clear first or select all 8 strips together.`
        );
      }
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Image loading failed.');
    }
  };

  const handleLoadSamplePreset = async (presetId: string) => {
    const preset =
      SPECIMEN_PRESETS.find((p) => p.id === presetId) ?? SPECIMEN_PRESETS[0];
    setErrorMsg(null);
    setIsGeneratingSpecimen(true);
    try {
      const { shuffledStrips, trueOrderInShuffled: truth } =
        await generateShuffledSpecimen(preset);
      setStrips(shuffledStrips);
      setTrueOrderInShuffled(truth);
      setGeminiResult(null);
      setCvResult(null);
      setActiveView('page');
      await runFullPipeline(shuffledStrips);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to generate test strips.'
      );
    } finally {
      setIsGeneratingSpecimen(false);
    }
  };

  const handleShuffleExisting = async () => {
    if (strips.length !== 8) return;
    const indices = [0, 1, 2, 3, 4, 5, 6, 7];
    for (let i = indices.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [indices[i], indices[j]] = [indices[j], indices[i]];
    }
    const reshuffled = indices.map((origIdx, newIdx) => ({
      ...strips[origIdx],
      uploadIndex: newIdx,
    }));
    const newTruth = trueOrderInShuffled
      ? trueOrderInShuffled.map((oldIdx) => indices.indexOf(oldIdx))
      : null;

    setStrips(reshuffled);
    setTrueOrderInShuffled(newTruth);
    setGeminiResult(null);
    setCvResult(null);
    await runFullPipeline(reshuffled);
  };

  const handleClear = () => {
    setStrips([]);
    setTrueOrderInShuffled(null);
    setCvResult(null);
    setGeminiResult(null);
    setManualSequence(null);
    setSelectedCandidateIdx(0);
    setErrorMsg(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const weightEntries: Array<{
    key: keyof SignalWeights;
    label: string;
  }> = [
    { key: 'characterWordBoundary', label: 'Character & word boundary' },
    { key: 'ocrTextContinuity', label: 'Printed text & OCR continuity' },
    { key: 'imageEdgeMatch', label: 'Image edge & ink stroke match' },
    { key: 'fontLineAlignment', label: 'Font, size & line alignment' },
    { key: 'backgroundContinuity', label: 'Background & pixel continuity' },
    { key: 'deepLearningPrior', label: 'Deep learning sequence prior' },
    { key: 'marginPriors', label: 'Outer margin detection' },
  ];

  const isAmbiguous =
    candidates.length >= 2 &&
    candidates[0].confidencePct - candidates[1].confidencePct < 25;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
      {/* Top Bar Contract: 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-30 bg-white border-b border-slate-200 px-6 h-14 flex items-center justify-between gap-8">
        {/* Zone 1: Single text element wordmark */}
        <button
          type="button"
          onClick={() => setActiveView('page')}
          className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          StripMatch Lab
        </button>

        {/* Zone 2: Concise single-line navigation links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
          {(
            [
              ['page', 'Reconstructed Page'],
              ['seams', 'Seam Inspector'],
              ['matrix', 'Signal Matrix'],
              ['method', 'Methodology'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setActiveView(id)}
              className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                activeView === id
                  ? 'border-blue-600 text-slate-900 font-semibold'
                  : 'border-transparent hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 primary action */}
        <div className="flex items-center shrink-0">
          {strips.length === 8 ? (
            <button
              type="button"
              onClick={() => runFullPipeline(strips)}
              disabled={isReconstructing}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-600 rounded-md hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
            >
              {isReconstructing ? 'Analyzing...' : 'Reconstruct Order'}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-md hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Upload 8 Strips
            </button>
          )}
        </div>
      </header>

      {/* Mobile View Switcher */}
      <div className="md:hidden flex items-center gap-1 px-4 py-2 bg-white border-b border-slate-200 overflow-x-auto">
        {(
          [
            ['page', 'Page'],
            ['seams', 'Seams'],
            ['matrix', 'Matrix & OCR'],
            ['method', 'Method'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setActiveView(id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap ${
              activeView === id
                ? 'bg-slate-900 text-white'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Main Split Workspace */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Control Column */}
        <aside className="lg:col-span-4 xl:col-span-3 flex flex-col gap-5">
          {/* 01. Strip Upload & Tray */}
          <section className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                01. Input Strips ({strips.length}/8)
              </h2>
              {strips.length > 0 && (
                <div className="flex items-center gap-2">
                  {strips.length === 8 && (
                    <button
                      type="button"
                      onClick={handleShuffleExisting}
                      disabled={isReconstructing}
                      title="Reshuffle 8 strips and re-solve"
                      className="text-xs text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
                    >
                      <Shuffle className="w-3.5 h-3.5" />
                      Shuffle
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleClear}
                    className="text-xs text-slate-500 hover:text-rose-700 inline-flex items-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear
                  </button>
                </div>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files && e.target.files.length > 0) {
                  void handleFilesSelected(e.target.files);
                }
              }}
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingFiles(true);
              }}
              onDragLeave={() => setIsDraggingFiles(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingFiles(false);
                if (e.dataTransfer.files.length > 0) {
                  void handleFilesSelected(e.dataTransfer.files);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              className={`border border-dashed rounded-md p-4 text-center cursor-pointer transition-colors ${
                isDraggingFiles
                  ? 'border-blue-600 bg-blue-50/50'
                  : 'border-slate-300 hover:border-slate-400 bg-slate-50/60'
              }`}
            >
              <Upload className="w-4 h-4 text-slate-500 mx-auto mb-1.5" />
              <div className="text-xs font-medium text-slate-800">
                Drop 8 printed strip images or click to browse
              </div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                PNG, JPG, or WebP · Printed text only
              </div>
            </div>

            {strips.length > 0 && (
              <div className="grid grid-cols-4 gap-2 mt-3">
                {strips.map((strip, idx) => (
                  <div
                    key={strip.id}
                    className="border border-slate-200 rounded bg-slate-50 overflow-hidden flex flex-col"
                  >
                    <div className="h-16 bg-white flex items-center justify-center overflow-hidden p-0.5">
                      <img
                        src={strip.dataUrl}
                        alt={`Uploaded strip S${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="h-full w-auto object-contain"
                      />
                    </div>
                    <div className="px-1.5 py-1 border-t border-slate-200 flex items-center justify-between text-[10px] font-mono text-slate-600 tabular-nums">
                      <span className="font-semibold text-slate-900">
                        S{idx + 1}
                      </span>
                      <span>{strip.width}px</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Built-in Specimen Generator */}
            <div className="mt-4 pt-3 border-t border-slate-200">
              <div className="text-[11px] font-medium text-slate-500 mb-2">
                Generate &amp; shuffle 8-strip specimen
              </div>
              <div className="flex flex-wrap gap-1.5">
                {SPECIMEN_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={isGeneratingSpecimen || isReconstructing}
                    onClick={() => handleLoadSamplePreset(preset.id)}
                    className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded border border-slate-200 disabled:opacity-50 transition-colors whitespace-nowrap"
                  >
                    {preset.title.split(' ')[0]}
                  </button>
                ))}
              </div>
            </div>
          </section>

          {/* 02. Candidate Sequences & Confidence */}
          <section className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-slate-900">
                02. Candidate Sequences
              </h2>
              {candidates.length > 0 && (
                <span className="text-[11px] font-mono text-slate-500 tabular-nums">
                  40,320 evaluated
                </span>
              )}
            </div>

            {candidates.length === 0 ? (
              <p className="text-xs text-slate-500 leading-relaxed">
                Top-ranked permutations and posterior confidence scores appear here once 8 strips are analyzed.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {isAmbiguous && (
                  <div className="p-2.5 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-md">
                    Multiple plausible sequences detected. Compare candidates below or adjust strips manually on the rail.
                  </div>
                )}

                {candidates.slice(0, 4).map((cand, idx) => {
                  const isActive =
                    manualSequence === null && selectedCandidateIdx === idx;
                  return (
                    <button
                      key={cand.rank}
                      type="button"
                      onClick={() => {
                        setManualSequence(null);
                        setSelectedCandidateIdx(idx);
                      }}
                      className={`w-full text-left p-2.5 rounded-md border transition-colors ${
                        isActive
                          ? 'border-blue-600 bg-blue-50/60'
                          : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-900">
                          Candidate #{cand.rank}
                        </span>
                        <span className="font-mono font-semibold text-blue-700 tabular-nums">
                          {cand.confidencePct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-slate-600 tabular-nums mt-1">
                        {cand.sequence.map((s) => `S${s + 1}`).join(' → ')}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* 03. Signal Fusion Calibration */}
          <section className="bg-white border border-slate-200 rounded-lg p-4">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-semibold text-slate-900">
                03. Signal Weights
              </h2>
              <button
                type="button"
                onClick={() => setWeights(DEFAULT_SIGNAL_WEIGHTS)}
                className="text-xs text-slate-500 hover:text-slate-900 inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            </div>
            <div className="space-y-2.5">
              {weightEntries.map(({ key, label }) => (
                <div key={key} className="flex flex-col gap-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-700">{label}</span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {Math.round(weights[key] * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.5}
                    step={0.02}
                    value={weights[key]}
                    onChange={(e) =>
                      setWeights((prev) => ({
                        ...prev,
                        [key]: Number(e.target.value),
                      }))
                    }
                    className="w-full accent-blue-600 h-1.5 bg-slate-200 rounded-lg cursor-pointer"
                  />
                </div>
              ))}
            </div>
          </section>
        </aside>

        {/* Right Primary Viewport */}
        <section className="lg:col-span-8 xl:col-span-9 flex flex-col gap-4">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-3 p-4 bg-rose-50 border border-rose-200 rounded-lg text-sm text-rose-900"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="font-semibold">Reconstruction Notice</div>
                <div className="text-xs text-rose-800 mt-0.5">{errorMsg}</div>
              </div>
              {strips.length === 8 && (
                <button
                  type="button"
                  onClick={() => runFullPipeline(strips)}
                  className="px-3 py-1.5 text-xs font-medium bg-white border border-rose-300 rounded hover:bg-rose-100 whitespace-nowrap shrink-0"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Active Solution Summary Metrics Strip */}
          {activeSolution && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              {[
                ['Edge Match', activeSolution.breakdown.edgeAvg],
                ['Background', activeSolution.breakdown.bgAvg],
                ['Line Alignment', activeSolution.breakdown.layoutAvg],
                ['Char Boundary', activeSolution.breakdown.boundaryAvg],
                ['Text Flow', activeSolution.breakdown.continuityAvg],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="bg-white border border-slate-200 rounded-lg px-3.5 py-2.5"
                >
                  <div className="text-[11px] font-medium text-slate-500">
                    {label}
                  </div>
                  <div className="text-lg font-mono font-semibold text-slate-900 tabular-nums mt-0.5">
                    {(Number(val) * 100).toFixed(1)}%
                  </div>
                </div>
              ))}
            </div>
          )}

          {activeView === 'page' && (
            <ReconstructedPageView
              strips={strips}
              sequence={activeSequence}
              activeSolution={activeSolution}
              cvResult={cvResult}
              isManualOrder={manualSequence !== null}
              trueOrderInShuffled={trueOrderInShuffled}
              isReconstructing={isReconstructing}
              onSequenceChange={(next) => setManualSequence(next)}
              onResetToTopSolution={() => setManualSequence(null)}
              onLoadSamplePreset={handleLoadSamplePreset}
            />
          )}

          {activeView === 'seams' && (
            <SeamInspectorView
              strips={strips}
              sequence={activeSequence}
              activeSolution={activeSolution}
            />
          )}

          {activeView === 'matrix' && (
            <SignalMatrixView
              cvResult={cvResult}
              geminiResult={geminiResult}
              weights={weights}
            />
          )}

          {activeView === 'method' && (
            <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
              <div className="flex items-start gap-3 border-b border-slate-200 pb-4">
                <Layers className="w-5 h-5 text-blue-600 shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-900">
                    Seven-Signal Printed Document Reconstruction Architecture
                  </h2>
                  <p className="text-sm text-slate-600 mt-1">
                    Designed strictly for vertically divided printed-text pages without rewriting or fabricating missing glyphs.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm">
                {[
                  [
                    '01. Printed Text OCR',
                    'Extracts visible characters per line within each isolated strip while preserving cut fragments verbatim.',
                  ],
                  [
                    '02. Multi-Line Text Continuity',
                    'Evaluates grammatical and semantic flow across all printed lines simultaneously, preventing single-line false positives.',
                  ],
                  [
                    '03. Character & Word Boundary Matching',
                    'Pairs split glyphs and divided words across adjacent vertical cut edges (e.g., partial serifs and hyphenated/split stems).',
                  ],
                  [
                    '04. Font, Size & Line Alignment',
                    'Computes horizontal ink projection profiles and normalized cross-correlation to match baselines, x-heights, and inter-line spacing.',
                  ],
                  [
                    '05. Image Edge Matching',
                    'Scores column-to-column ink stroke intersections and intensity continuity across the exact boundary pixels.',
                  ],
                  [
                    '06. Background & Pixel Continuity',
                    'Models RGB substrate tint, illumination gradients, and outer left/right page margins across a multi-pixel boundary collar.',
                  ],
                  [
                    '07. Deep Learning & Exact 8! Search',
                    'Fuses multimodal transformer sequence predictions with deterministic CV matrices and evaluates all 40,320 permutations to rank top candidates with calibrated confidence.',
                  ],
                ].map(([title, desc]) => (
                  <div
                    key={title}
                    className="p-4 border border-slate-200 rounded-lg bg-slate-50/50"
                  >
                    <h3 className="font-semibold text-slate-900">{title}</h3>
                    <p className="text-xs text-slate-600 mt-1.5 leading-relaxed">
                      {desc}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
