import dotenv from 'dotenv';
import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

interface StripPayload {
  uploadIndex: number;
  fileName?: string;
  dataUrl: string;
}

function parseDataUrl(dataUrl: string): { mimeType: string; data: string } | null {
  const match = /^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/.exec(dataUrl);
  if (!match) return null;
  return { mimeType: match[1], data: match[2] };
}

async function generateWithRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (err: unknown) {
      lastError = err;
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? Number((err as { status?: unknown }).status)
          : 0;
      const retryable = status === 429 || status === 503 || status === 500;
      if (!retryable || attempt === maxRetries) {
        throw err;
      }
      const delayMs = 900 * Math.pow(2, attempt);
      await new Promise((r) => setTimeout(r, delayMs));
    }
  }
  throw lastError;
}

const reconstructionSchema = {
  type: Type.OBJECT,
  properties: {
    typographySummary: {
      type: Type.OBJECT,
      properties: {
        dominantFontFamily: {
          type: Type.STRING,
          description: 'Detected printed font classification (e.g., serif, sans-serif, monospace).',
        },
        alignmentStyle: {
          type: Type.STRING,
          description: 'Page alignment (e.g., left-aligned, justified, mixed with centered header).',
        },
        lineSpacingConsistency: {
          type: Type.STRING,
          description: 'Observation of horizontal line heights and baseline spacing across the 8 strips.',
        },
        pageLayoutNotes: {
          type: Type.STRING,
          description: 'Layout observations including margins, headers, footers, and paragraph breaks.',
        },
      },
      required: [
        'dominantFontFamily',
        'alignmentStyle',
        'lineSpacingConsistency',
        'pageLayoutNotes',
      ],
    },
    stripsOcr: {
      type: Type.ARRAY,
      description: 'OCR transcription for each of the 8 strips (stripIndex 0 through 7).',
      items: {
        type: Type.OBJECT,
        properties: {
          stripIndex: { type: Type.INTEGER },
          detectedFontStyle: { type: Type.STRING },
          estimatedLineCount: { type: Type.INTEGER },
          hasLeftMargin: {
            type: Type.BOOLEAN,
            description: 'True if this strip clearly contains the left outer page margin.',
          },
          hasRightMargin: {
            type: Type.BOOLEAN,
            description: 'True if this strip clearly contains the right outer page margin.',
          },
          lines: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                lineNumber: { type: Type.INTEGER },
                text: {
                  type: Type.STRING,
                  description: 'Exact printed text visible on this line within this strip only. Do NOT guess or fill in text from other strips.',
                },
                leftBoundaryFragment: {
                  type: Type.STRING,
                  description: 'Partial word or characters touching the left cut edge of this strip.',
                },
                rightBoundaryFragment: {
                  type: Type.STRING,
                  description: 'Partial word or characters touching the right cut edge of this strip.',
                },
              },
              required: [
                'lineNumber',
                'text',
                'leftBoundaryFragment',
                'rightBoundaryFragment',
              ],
            },
          },
        },
        required: [
          'stripIndex',
          'detectedFontStyle',
          'estimatedLineCount',
          'hasLeftMargin',
          'hasRightMargin',
          'lines',
        ],
      },
    },
    boundaryPairs: {
      type: Type.ARRAY,
      description:
        'Top plausible adjacent strip pairs (leftStripIndex immediately followed on the right by rightStripIndex). Include at least the 14 strongest candidate pairs.',
      items: {
        type: Type.OBJECT,
        properties: {
          leftStripIndex: { type: Type.INTEGER },
          rightStripIndex: { type: Type.INTEGER },
          characterBoundaryScore: {
            type: Type.NUMBER,
            description: '0.0 to 1.0 score for partial character/glyph and split-word boundary matching.',
          },
          textContinuityScore: {
            type: Type.NUMBER,
            description: '0.0 to 1.0 score for multi-line grammatical and semantic printed text continuity.',
          },
          evidence: {
            type: Type.STRING,
            description: 'Concise factual evidence citing specific line numbers and boundary characters.',
          },
          exampleJoin: {
            type: Type.STRING,
            description: 'Exact joined word or phrase observed across the seam, e.g. "docu|ment -> document".',
          },
        },
        required: [
          'leftStripIndex',
          'rightStripIndex',
          'characterBoundaryScore',
          'textContinuityScore',
          'evidence',
          'exampleJoin',
        ],
      },
    },
    predictedSequences: {
      type: Type.ARRAY,
      description:
        'Top 1 to 3 complete left-to-right permutations of strip indices [0..7] ranked by confidence.',
      items: {
        type: Type.OBJECT,
        properties: {
          sequence: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
            description: 'Permutation of exactly 8 unique integers from 0 to 7.',
          },
          confidence: {
            type: Type.NUMBER,
            description: '0.0 to 1.0 confidence score.',
          },
          rationale: {
            type: Type.STRING,
            description: 'Explanation of how multi-line text continuity, split words, and margins confirm this order.',
          },
        },
        required: ['sequence', 'confidence', 'rationale'],
      },
    },
  },
  required: [
    'typographySummary',
    'stripsOcr',
    'boundaryPairs',
    'predictedSequences',
  ],
};

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '50mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  app.post('/api/reconstruct', async (req, res) => {
    try {
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(500).json({
          error:
            'GEMINI_API_KEY is not configured. Add a valid key in the Settings > Secrets panel.',
        });
        return;
      }

      const body = req.body as { strips?: StripPayload[] };
      if (!body || !Array.isArray(body.strips) || body.strips.length !== 8) {
        res.status(400).json({
          error: 'Exactly 8 vertical printed text strips are required.',
        });
        return;
      }

      const parts: Array<
        | { text: string }
        | { inlineData: { mimeType: string; data: string } }
      > = [];

      parts.push({
        text: [
          'You are a forensic document reconstruction specialist.',
          'You are given exactly 8 vertical strips (indexed 0 to 7) cut from ONE original printed text page in random left-to-right order.',
          'There is NO handwritten text — only printed text.',
          '',
          'TASKS:',
          '1. Perform exact printed-text OCR per strip per line. Record ONLY characters visibly present on each strip; NEVER invent, autocomplete, or rewrite missing/cut characters inside a strip transcription.',
          '2. Carefully examine characters and words split vertically at the right edge of one strip and the left edge of another strip (e.g. partial glyphs, split serifs, cut words like "recon-" + "struction").',
          '3. Analyze multi-line text continuity across ALL printed lines simultaneously (headers, body paragraphs, footers, line alignment, font size, margins).',
          '4. Identify which strips contain the left outer page margin (hasLeftMargin=true) and right outer page margin (hasRightMargin=true).',
          '5. Score the strongest adjacent candidate pairs (leftStripIndex -> rightStripIndex) for characterBoundaryScore and textContinuityScore.',
          '6. Predict the exact left-to-right permutation of [0,1,2,3,4,5,6,7] (and up to 2 alternative sequences if any genuine ambiguity exists).',
          '',
          'Here are the 8 vertical strips in their current shuffled order:',
        ].join('\n'),
      });

      for (let i = 0; i < 8; i++) {
        const strip = body.strips[i];
        const parsed = strip?.dataUrl ? parseDataUrl(strip.dataUrl) : null;
        if (!parsed) {
          res.status(400).json({
            error: `Strip ${i} is missing valid base64 image data.`,
          });
          return;
        }
        parts.push({ text: `\n--- STRIP ${i} ---` });
        parts.push({
          inlineData: {
            mimeType: parsed.mimeType,
            data: parsed.data,
          },
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const response = await generateWithRetry(() =>
        ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: { parts },
          config: {
            systemInstruction:
              'Analyze printed-text vertical strips with forensic precision. Never invent text that is not visible in a strip. Output strictly valid JSON matching the schema.',
            responseMimeType: 'application/json',
            responseSchema: reconstructionSchema,
            thinkingConfig: {
              thinkingLevel: ThinkingLevel.HIGH,
            },
          },
        })
      );

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({
          error: 'Model returned an empty response. Please retry reconstruction.',
        });
        return;
      }

      const parsedResult = JSON.parse(rawText);
      res.json(parsedResult);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unexpected server error during reconstruction.';
      console.error('Reconstruction API error:', err);
      res.status(500).json({ error: message });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`StripMatch Lab server running on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
