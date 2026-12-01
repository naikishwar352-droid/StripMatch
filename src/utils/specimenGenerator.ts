import type { StripItem } from '../types/strips';

export interface SpecimenPreset {
  id: string;
  title: string;
  subtitle: string;
  paperTint: string;
  accentTint: string;
  fontFamily: string;
  headerText: string;
  documentTitle: string;
  paragraphs: string[];
  footerText: string;
}

export const SPECIMEN_PRESETS: SpecimenPreset[] = [
  {
    id: 'archival-essay',
    title: 'Archival Typography Essay',
    subtitle: 'Serif prose · 19 lines · Warm rag paper',
    paperTint: '#FAF7F0',
    accentTint: '#F2ECE0',
    fontFamily: 'Georgia, "Times New Roman", serif',
    headerText: 'JOURNAL OF DOCUMENTARY FORENSICS  ·  VOL. XLII',
    documentTitle: 'On the Reconstruction of Vertically Divided Printed Folios',
    paragraphs: [
      'When a printed sheet is severed along parallel vertical axes, conventional optical character recognition frequently fails at the boundary planes. Individual letterforms such as ligatures, serifs, and wide glyphs are bisected across adjacent fragments, producing spurious characters when read in isolation.',
      'Reliable reassembly therefore requires evaluating multiple independent physical and linguistic observables simultaneously. Horizontal ink projection profiles establish the vertical coordinate system of baselines, ascenders, and inter-line leading across the entire height of the folio.',
      'Along each cut seam, pixel luminance continuity and paper fiber gradients constrain candidate pairings prior to lexical verification. Where stroke edges intersect the boundary plane, cross-seam morphological matching resolves partial glyphs back into intact printed words.',
      'Finally, multi-line semantic continuity across consecutive paragraphs validates the global left-to-right permutation, ensuring that syntactic structures and typographic margins align seamlessly from the opening header through the closing colophon.',
    ],
    footerText: 'Page 114  —  Archival Press Reproduction Study',
  },
  {
    id: 'legal-clause',
    title: 'Commercial Agreement Clause',
    subtitle: 'Dense sans-serif · Numbered clauses · Bright bond',
    paperTint: '#FBFBFD',
    accentTint: '#F0F2F7',
    fontFamily: '"Helvetica Neue", Arial, sans-serif',
    headerText: 'MASTER SERVICES & ESCROW AGREEMENT  |  SCHEDULE B',
    documentTitle: 'Section 7. Intellectual Property, Confidentiality, and Archival Retention',
    paragraphs: [
      '7.1 Ownership of Deliverables. All physical manuscripts, photomechanical plates, and digitized facsimile records delivered under Statement of Work No. 409 shall remain the exclusive property of the Commissioning Institution upon settlement of the final milestone invoice.',
      '7.2 Preservation of Typographic Integrity. Neither party shall alter, paraphrase, or obscure original printed notations when compiling certified archival copies. Every reconstructed folio must preserve exact kerning, line spacing, marginalia coordinates, and optical resolution.',
      '7.3 Audit & Verification Protocol. In the event that original documents are divided for secure transit or dual-custody storage, the Receiving Custodian shall verify sequence alignment across all eight vertical partitions prior to signing the Certificate of Completeness.',
      '7.4 Governing Jurisdiction. This Schedule shall be construed in accordance with the commercial statutes of the Commonwealth, without regard to conflict-of-law principles.',
    ],
    footerText: 'CONFIDENTIAL  ·  RECORD REF: MSA-2026-07B  ·  FOLIO 3 OF 12',
  },
  {
    id: 'technical-spec',
    title: 'Optical Metrology Specification',
    subtitle: 'Mixed technical prose · Calibration notes · Lab stock',
    paperTint: '#F7F9FB',
    accentTint: '#EBF0F5',
    fontFamily: '"Palatino Linotype", Georgia, serif',
    headerText: 'TECHNICAL MEMORANDUM TM-884  //  OPTICAL SCANNING LAB',
    documentTitle: 'Sub-Pixel Seam Registration for High-Density Printed Substrates',
    paragraphs: [
      'Abstract. High-throughput document digitization pipelines encounter mechanical slitting artifacts when continuous forms are separated into narrow vertical bands. At 300 dots per inch, an average 10-point serif character spans roughly 26 vertical scanlines and 18 horizontal pixels.',
      '1. Baseline Projection. Summing inverted grayscale luminance across horizontal scanlines isolates text line centroids within 0.4 pixels. Comparing cross-correlation coefficients between strip boundaries eliminates false pairings even across wide inter-word whitespace gaps.',
      '2. Paper Substrate Gradient. Uncoated rag and coated laser stocks exhibit measurable background illumination gradients caused by platen illumination falloff. Modeling the local RGB envelope across a 6-pixel collar provides robust discrimination in blank margins.',
      '3. Global Permutation Search. Because eight partitions yield exactly 40,320 candidate orderings, exhaustive exact search guarantees a mathematically optimal sequence rather than a greedy local minimum.',
    ],
    footerText: 'DOCUMENT ID: LAB-SPEC-884  |  CALIBRATED 600 DPI EQUIVALENT',
  },
];

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export interface GeneratedSpecimen {
  shuffledStrips: StripItem[];
  trueOrderInShuffled: number[]; // index sequence that reconstructs the original page
}

export async function generateShuffledSpecimen(
  preset: SpecimenPreset
): Promise<GeneratedSpecimen> {
  const pageWidth = 1040;
  const pageHeight = 1400;

  const canvas = document.createElement('canvas');
  canvas.width = pageWidth;
  canvas.height = pageHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  // 1. Paper substrate with subtle natural directional illumination gradient
  const grad = ctx.createLinearGradient(0, 0, pageWidth, pageHeight);
  grad.addColorStop(0, preset.paperTint);
  grad.addColorStop(0.55, '#FFFFFF');
  grad.addColorStop(1, preset.accentTint);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, pageWidth, pageHeight);

  // Subtle deterministic paper grain (lightweight)
  ctx.fillStyle = 'rgba(15, 23, 42, 0.014)';
  for (let y = 0; y < pageHeight; y += 6) {
    for (let x = (y * 7) % 13; x < pageWidth; x += 17) {
      ctx.fillRect(x, y, 2, 1);
    }
  }

  const marginX = 92;
  const contentWidth = pageWidth - marginX * 2;

  // Running header
  ctx.fillStyle = '#475569';
  ctx.font = `600 15px ${preset.fontFamily}`;
  ctx.fillText(preset.headerText, marginX, 86);

  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(marginX, 104);
  ctx.lineTo(pageWidth - marginX, 104);
  ctx.stroke();

  // Document Title
  ctx.fillStyle = '#0F172A';
  ctx.font = `700 32px ${preset.fontFamily}`;
  const titleLines = wrapText(ctx, preset.documentTitle, contentWidth);
  let cursorY = 172;
  for (const tl of titleLines) {
    ctx.fillText(tl, marginX, cursorY);
    cursorY += 42;
  }

  cursorY += 22;
  ctx.strokeStyle = '#94A3B8';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(marginX, cursorY);
  ctx.lineTo(marginX + 180, cursorY);
  ctx.stroke();
  cursorY += 44;

  // Body paragraphs
  ctx.fillStyle = '#1E293B';
  ctx.font = `400 22px ${preset.fontFamily}`;
  const lineHeight = 35;

  for (const para of preset.paragraphs) {
    const lines = wrapText(ctx, para, contentWidth);
    for (const line of lines) {
      ctx.fillText(line, marginX, cursorY);
      cursorY += lineHeight;
    }
    cursorY += 22;
  }

  // Footer
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(marginX, pageHeight - 102);
  ctx.lineTo(pageWidth - marginX, pageHeight - 102);
  ctx.stroke();

  ctx.fillStyle = '#64748B';
  ctx.font = `500 15px ${preset.fontFamily}`;
  ctx.fillText(preset.footerText, marginX, pageHeight - 72);

  // Slice into exactly 8 vertical strips
  const stripCount = 8;
  const stripWidth = pageWidth / stripCount; // 130px each
  const orderedStrips: { originalCol: number; dataUrl: string }[] = [];

  for (let i = 0; i < stripCount; i++) {
    const sc = document.createElement('canvas');
    sc.width = stripWidth;
    sc.height = pageHeight;
    const sctx = sc.getContext('2d');
    if (!sctx) throw new Error('Strip canvas unavailable.');
    sctx.drawImage(
      canvas,
      i * stripWidth,
      0,
      stripWidth,
      pageHeight,
      0,
      0,
      stripWidth,
      pageHeight
    );
    orderedStrips.push({
      originalCol: i,
      dataUrl: sc.toDataURL('image/png'),
    });
  }

  // Fisher-Yates shuffle (guarantee non-identity permutation)
  const indices = [0, 1, 2, 3, 4, 5, 6, 7];
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }
  if (indices.every((v, idx) => v === idx)) {
    [indices[0], indices[1]] = [indices[1], indices[0]];
  }

  const shuffledStrips: StripItem[] = indices.map((origIdx, uploadIdx) => ({
    id: `${preset.id}-strip-${uploadIdx}-${Date.now()}`,
    uploadIndex: uploadIdx,
    fileName: `${preset.id}_part_${String.fromCharCode(65 + uploadIdx)}.png`,
    dataUrl: orderedStrips[origIdx].dataUrl,
    width: stripWidth,
    height: pageHeight,
    mimeType: 'image/png',
  }));

  // trueOrderInShuffled[pos] = uploadIdx where originalCol === pos
  const trueOrderInShuffled = Array.from({ length: 8 }, (_, col) =>
    indices.indexOf(col)
  );

  return { shuffledStrips, trueOrderInShuffled };
}

export async function stitchStripsToPng(
  strips: StripItem[],
  sequence: number[]
): Promise<string> {
  const loaded = await Promise.all(
    sequence.map(
      (idx) =>
        new Promise<HTMLImageElement>((resolve, reject) => {
          const img = new Image();
          img.onload = () => resolve(img);
          img.onerror = () => reject(new Error('Failed to load strip for export.'));
          img.src = strips[idx].dataUrl;
        })
    )
  );

  const totalWidth = loaded.reduce((acc, img) => acc + img.naturalWidth, 0);
  const maxHeight = Math.max(...loaded.map((img) => img.naturalHeight));

  const canvas = document.createElement('canvas');
  canvas.width = totalWidth;
  canvas.height = maxHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable.');

  let x = 0;
  for (const img of loaded) {
    ctx.drawImage(img, x, 0);
    x += img.naturalWidth;
  }

  return canvas.toDataURL('image/png');
}
