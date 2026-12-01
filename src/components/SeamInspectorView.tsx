import React, { useEffect, useRef, useState } from 'react';
import type { CandidateSolution, StripItem } from '../types/strips';

interface SeamInspectorViewProps {
  strips: StripItem[];
  sequence: number[];
  activeSolution: CandidateSolution | null;
}

export const SeamInspectorView: React.FC<SeamInspectorViewProps> = ({
  strips,
  sequence,
  activeSolution,
}) => {
  const [selectedSeamPos, setSelectedSeamPos] = useState(0);
  const [showCenterLine, setShowCenterLine] = useState(true);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (strips.length !== 8 || !canvasRef.current) return;
    const leftIdx = sequence[selectedSeamPos];
    const rightIdx = sequence[selectedSeamPos + 1];
    const leftStrip = strips[leftIdx];
    const rightStrip = strips[rightIdx];
    if (!leftStrip || !rightStrip) return;

    let cancelled = false;
    const imgL = new Image();
    const imgR = new Image();

    Promise.all([
      new Promise<void>((res) => {
        imgL.onload = () => res();
        imgL.src = leftStrip.dataUrl;
      }),
      new Promise<void>((res) => {
        imgR.onload = () => res();
        imgR.src = rightStrip.dataUrl;
      }),
    ]).then(() => {
      if (cancelled || !canvasRef.current) return;
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const sliceWidth = Math.min(48, Math.floor(imgL.naturalWidth * 0.45));
      const h = Math.min(imgL.naturalHeight, imgR.naturalHeight);
      const zoom = 2;

      canvas.width = sliceWidth * 2 * zoom;
      canvas.height = h * zoom;

      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // Draw right edge of left strip
      ctx.drawImage(
        imgL,
        imgL.naturalWidth - sliceWidth,
        0,
        sliceWidth,
        h,
        0,
        0,
        sliceWidth * zoom,
        h * zoom
      );

      // Draw left edge of right strip
      ctx.drawImage(
        imgR,
        0,
        0,
        sliceWidth,
        h,
        sliceWidth * zoom,
        0,
        sliceWidth * zoom,
        h * zoom
      );

      if (showCenterLine) {
        ctx.strokeStyle = 'rgba(37, 99, 235, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(sliceWidth * zoom, 0);
        ctx.lineTo(sliceWidth * zoom, canvas.height);
        ctx.stroke();
      }
    });

    return () => {
      cancelled = true;
    };
  }, [strips, sequence, selectedSeamPos, showCenterLine]);

  if (strips.length !== 8 || !activeSolution) {
    return (
      <div className="border border-slate-200 bg-white rounded-lg p-10 text-center text-sm text-slate-600">
        Load 8 strips and run analysis to inspect boundary seams at pixel resolution.
      </div>
    );
  }

  const seam = activeSolution.seamDetails[selectedSeamPos];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Left list of 7 seams */}
      <div className="lg:col-span-5 bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900">
            7 Cut Seams in Current Sequence
          </h3>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            0px gap
          </span>
        </div>
        <div className="divide-y divide-slate-200">
          {activeSolution.seamDetails.map((item, idx) => {
            const active = idx === selectedSeamPos;
            return (
              <button
                key={idx}
                type="button"
                onClick={() => setSelectedSeamPos(idx)}
                className={`w-full text-left px-4 py-3 transition-colors ${
                  active ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
                    Seam {idx + 1}: S{item.leftStripIdx + 1} → S{item.rightStripIdx + 1}
                  </span>
                  <span
                    className={`text-xs font-mono font-semibold tabular-nums ${
                      item.combinedScore >= 0.7
                        ? 'text-emerald-700'
                        : item.combinedScore >= 0.45
                        ? 'text-amber-700'
                        : 'text-rose-700'
                    }`}
                  >
                    {(item.combinedScore * 100).toFixed(1)}%
                  </span>
                </div>
                <div className="text-xs text-slate-600 mt-1 truncate">
                  {item.exampleJoin && item.exampleJoin !== '—'
                    ? `Boundary join: ${item.exampleJoin}`
                    : item.evidence}
                </div>
                <div className="grid grid-cols-5 gap-2 mt-2 text-[11px] font-mono text-slate-500 tabular-nums">
                  <span>Edge {(item.edgeScore * 100).toFixed(0)}</span>
                  <span>Bg {(item.bgScore * 100).toFixed(0)}</span>
                  <span>Line {(item.layoutScore * 100).toFixed(0)}</span>
                  <span>Char {(item.boundaryScore * 100).toFixed(0)}</span>
                  <span>Text {(item.continuityScore * 100).toFixed(0)}</span>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Right magnified seam canvas */}
      <div className="lg:col-span-7 bg-white border border-slate-200 rounded-lg flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 font-mono tabular-nums">
              Magnified Seam {selectedSeamPos + 1} · S{seam.leftStripIdx + 1} right edge | S{seam.rightStripIdx + 1} left edge
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              {seam.evidence}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowCenterLine((v) => !v)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${
              showCenterLine
                ? 'bg-blue-600 text-white border-blue-600'
                : 'bg-white text-slate-700 border-slate-200'
            }`}
          >
            {showCenterLine ? 'Hide Cut Axis' : 'Show Cut Axis'}
          </button>
        </div>

        <div className="p-4 bg-slate-100 flex-1 overflow-auto max-h-[680px] flex justify-center">
          <canvas
            ref={canvasRef}
            className="bg-white border border-slate-300 shadow-xs max-w-full h-auto"
          />
        </div>
      </div>
    </div>
  );
};
