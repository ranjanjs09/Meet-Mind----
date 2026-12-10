import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';

export const ActionItemSchema = z.object({
  task: z.string().min(1),
  owner: z.string().nullable(),
  deadline: z.string().nullable(),
  priority: z.enum(['High', 'Medium', 'Low']),
  status: z.enum(['Pending', 'Completed']).default('Pending'),
  confidence: z.number().min(0).max(1),
});

export const DecisionSchema = z.object({
  description: z.string().min(1),
  rationale: z.string().nullable().default(null),
});

export const ParticipantDetailSchema = z.object({
  name: z.string().min(1),
  responsibilities: z.string().default(''),
});

export const FollowUpSchema = z.object({
  required: z.boolean(),
  meeting_title: z.string().nullable(),
  date: z.string().nullable(),
  time: z.string().nullable(),
  unresolved_topics: z.array(z.string()).default([]),
});

export const MeetingAnalysisSchema = z.object({
  meeting_title: z.string().min(1),
  summary: z.string().min(1),
  key_topics: z.array(z.string()).default([]),
  important_discussions: z.array(z.string()).default([]),
  key_highlights: z.array(z.string()).default([]),
  decisions: z.array(DecisionSchema).default([]),
  action_items: z.array(ActionItemSchema).default([]),
  participants: z.array(z.string()).default([]),
  participant_details: z.array(ParticipantDetailSchema).default([]),
  follow_up: FollowUpSchema,
  requires_review: z.boolean(),
  missing_info_warnings: z.array(z.string()).default([]),
});

export type MeetingAnalysisResult = z.infer<typeof MeetingAnalysisSchema>;

export class AiServiceError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 502) {
    super(message);
    this.name = 'AiServiceError';
    this.statusCode = statusCode;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseUpstreamAiError(err: unknown): {
  statusCode: number;
  message: string;
  isTransient: boolean;
  isTimeout: boolean;
} {
  const rawMessage = err instanceof Error ? err.message : String(err ?? 'AI analysis failed.');
  let statusCode =
    typeof (err as { status?: number })?.status === 'number'
      ? (err as { status: number }).status
      : typeof (err as { statusCode?: number })?.statusCode === 'number'
        ? (err as { statusCode: number }).statusCode
        : 500;
  let cleanMessage = rawMessage;

  // Extract nested JSON payloads like {"error":{"code":503,"message":"...","status":"UNAVAILABLE"}}
  const jsonMatch = rawMessage.match(/\{[\s\S]*\}/);
  if (jsonMatch) {
    try {
      const parsed = JSON.parse(jsonMatch[0]) as {
        error?: { code?: number; message?: string; status?: string };
        code?: number;
        message?: string;
        status?: string;
      };
      const inner = parsed.error ?? parsed;
      if (typeof inner.code === 'number') {
        statusCode = inner.code;
      }
      if (typeof inner.message === 'string' && inner.message.trim()) {
        cleanMessage = inner.message.trim();
      }
    } catch {
      // Keep raw message if not JSON
    }
  }

  const lower = `${rawMessage} ${cleanMessage}`.toLowerCase();
  const isTimeout = /timed out|timeout|abort|headers timeout|etimedout/.test(lower);
  const isTransient =
    isTimeout ||
    statusCode === 429 ||
    statusCode === 502 ||
    statusCode === 503 ||
    statusCode === 504 ||
    /unavailable|high demand|overloaded|resource_exhausted|rate limit|quota|temporarily|try again|econnreset|fetch failed/.test(
      lower
    );

  if (statusCode === 503 || /unavailable|high demand|overloaded/.test(lower)) {
    statusCode = 503;
  } else if (isTimeout) {
    statusCode = 504;
  } else if (statusCode === 429 || /resource_exhausted|rate limit/.test(lower)) {
    statusCode = 429;
  }

  return { statusCode, message: cleanMessage, isTransient, isTimeout };
}

async function retryWithBackoff<T>(
  operation: () => Promise<T>,
  _label: string,
  maxAttempts = 2
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await operation();
    } catch (err) {
      lastErr = err;
      const info = parseUpstreamAiError(err);
      if (!info.isTransient || info.isTimeout || attempt === maxAttempts) {
        throw err;
      }
      const delayMs = 450 * Math.pow(2, attempt - 1) + Math.floor(Math.random() * 150);
      await sleep(delayMs);
    }
  }
  throw lastErr;
}

export function parseVttTranscript(rawContent: string): string {
  const normalized = rawContent.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = normalized.split('\n');
  const cleanedLines: string[] = [];

  const timestampRegex = /^\d{2}:\d{2}(:\d{2})?\.\d{3}\s*-->\s*\d{2}:\d{2}(:\d{2})?\.\d{3}/;
  const cueIndexRegex = /^\d+$/;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line) continue;
    if (line === 'WEBVTT' || line.startsWith('NOTE') || line.startsWith('STYLE') || line.startsWith('Kind:') || line.startsWith('Language:')) {
      continue;
    }
    if (timestampRegex.test(line)) {
      continue;
    }
    if (cueIndexRegex.test(line) && i + 1 < lines.length && timestampRegex.test(lines[i + 1].trim())) {
      continue;
    }

    // Convert <v Speaker Name>Text</v> into "Speaker Name: Text"
    const voiceMatch = line.match(/^<v\s+([^>]+)>(.*)$/i);
    if (voiceMatch) {
      const speaker = voiceMatch[1].trim();
      const text = voiceMatch[2].replace(/<\/v>/gi, '').replace(/<[^>]+>/g, '').trim();
      if (text) {
        cleanedLines.push(`${speaker}: ${text}`);
      }
      continue;
    }

    const stripped = line.replace(/<[^>]+>/g, '').trim();
    if (stripped) {
      cleanedLines.push(stripped);
    }
  }

  return cleanedLines.join('\n');
}

function buildAnalysisPrompt(params: {
  title: string;
  meetingDate: string;
  participantsHint: string;
  description: string;
  transcript: string;
}): string {
  return `You are MeetMind, a precision AI Meeting Intelligence Engine.
Analyze the following meeting transcript and metadata, and return ONLY valid structured JSON matching the exact schema required.

CRITICAL GROUNDING RULES:
1. NEVER invent, guess, or fabricate task owners, deadlines, decisions, or follow-up dates/times.
2. If an action item's owner is NOT explicitly named in the transcript or metadata, set "owner": null.
3. If a deadline is NOT explicitly stated or reliably determinable relative to Meeting Date (${params.meetingDate}), set "deadline": null. Only output YYYY-MM-DD dates when reliably known.
4. For every decision, include the rationale ONLY if stated in the discussion; otherwise set "rationale": null.
5. Set "confidence" on each action item between 0.0 and 1.0 based on how explicit the task, owner, and deadline are.
6. If any action item has a null owner, null deadline, low confidence (< 0.75), or if follow-up date/time is missing/ambiguous when a follow-up is discussed, set "requires_review": true and add clear plain-English explanations to "missing_info_warnings".
7. Preserve the true meaning of all discussions without exaggeration.

MEETING METADATA:
- Title Hint: ${params.title || 'Untitled Meeting'}
- Meeting Date: ${params.meetingDate}
- Participants Hint: ${params.participantsHint || 'Not specified'}
- Description: ${params.description || 'None'}

TRANSCRIPT:
${params.transcript}`;
}

const GROQ_MODEL_PRIORITY = [
  'llama-3.3-70b-versatile',
  'meta-llama/llama-4-maverick-17b-128e-instruct',
  'meta-llama/llama-4-scout-17b-16e-instruct',
  'llama-3.3-70b-specdec',
  'llama-3.1-70b-versatile',
  'llama-3.1-8b-instant',
  'llama3-70b-8192',
  'llama3-8b-8192',
];

let cachedGroqModel: { keyPrefix: string; model: string } | null = null;

async function resolveGroqModel(apiKey: string): Promise<string> {
  const keyPrefix = apiKey.slice(0, 10);
  if (cachedGroqModel && cachedGroqModel.keyPrefix === keyPrefix) {
    return cachedGroqModel.model;
  }

  const modelsRes = await fetch('https://api.groq.com/openai/v1/models', {
    headers: { Authorization: `Bearer ${apiKey}` },
  });

  if (!modelsRes.ok) {
    const errText = await modelsRes.text();
    throw new Error(`Groq models lookup failed (${modelsRes.status}): ${errText}`);
  }

  const modelsRaw = await modelsRes.text();
  let modelsJson: { data?: Array<{ id?: string; active?: boolean }> };
  try {
    modelsJson = JSON.parse(modelsRaw) as { data?: Array<{ id?: string; active?: boolean }> };
  } catch {
    throw new Error('Groq models API returned a non-JSON response.');
  }
  const availableIds = (modelsJson.data ?? [])
    .filter((m) => m.id && m.active !== false)
    .map((m) => String(m.id))
    .filter(
      (id) =>
        !/whisper|tts|guard|embed|rerank|orpheus|playai/i.test(id)
    );

  if (availableIds.length === 0) {
    throw new Error('No active Groq chat models available for the configured GROQ_API_KEY.');
  }

  let chosen = GROQ_MODEL_PRIORITY.find((candidate) => availableIds.includes(candidate));
  if (!chosen) {
    chosen = availableIds.find((id) => /llama/i.test(id)) || availableIds[0];
  }

  cachedGroqModel = { keyPrefix, model: chosen };
  return chosen;
}

function extractJsonString(raw: string): string {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

async function analyzeWithGroq(prompt: string): Promise<{ result: MeetingAnalysisResult; modelName: string }> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) {
    throw new AiServiceError('GROQ_API_KEY is not configured in server secrets.', 400);
  }

  const systemInstruction = `You are a structured meeting intelligence JSON extractor. Output ONLY a JSON object with these exact keys:
{
  "meeting_title": string,
  "summary": string,
  "key_topics": string[],
  "important_discussions": string[],
  "key_highlights": string[],
  "decisions": [{ "description": string, "rationale": string | null }],
  "action_items": [{ "task": string, "owner": string | null, "deadline": string | null, "priority": "High" | "Medium" | "Low", "status": "Pending", "confidence": number }],
  "participants": string[],
  "participant_details": [{ "name": string, "responsibilities": string }],
  "follow_up": { "required": boolean, "meeting_title": string | null, "date": string | null, "time": string | null, "unresolved_topics": string[] },
  "requires_review": boolean,
  "missing_info_warnings": string[]
}`;

  try {
    return await retryWithBackoff(async () => {
      const modelId = await resolveGroqModel(apiKey);

      const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          temperature: 0.1,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: systemInstruction },
            { role: 'user', content: prompt },
          ],
        }),
      });

      if (!response.ok) {
        cachedGroqModel = null;
        const errText = await response.text();
        throw new AiServiceError(`Groq API error (${response.status}): ${errText}`, response.status);
      }

      const rawBody = await response.text();
      let data: { choices?: Array<{ message?: { content?: string } }> };
      try {
        data = JSON.parse(rawBody) as { choices?: Array<{ message?: { content?: string } }> };
      } catch {
        throw new AiServiceError('Groq API returned a non-JSON response.', 502);
      }
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new AiServiceError('Groq API returned an empty response.', 502);
      }

      const parsed = MeetingAnalysisSchema.parse(JSON.parse(extractJsonString(content)));
      return { result: parsed, modelName: `${modelId} (Groq)` };
    }, 'Groq');
  } catch (err) {
    const info = parseUpstreamAiError(err);
    throw new AiServiceError(info.message, info.statusCode);
  }
}

async function analyzeWithGeminiModel(
  ai: GoogleGenAI,
  modelId: string,
  modelLabel: string,
  prompt: string,
  useLowThinking: boolean
): Promise<{ result: MeetingAnalysisResult; modelName: string }> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let raceTimer: ReturnType<typeof setTimeout> | undefined;

  let response;
  try {
    timer = setTimeout(() => controller.abort(), 20000);
    response = await Promise.race([
      ai.models.generateContent({
        model: modelId,
        contents: prompt,
        config: {
          abortSignal: controller.signal,
          ...(useLowThinking ? { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } } : {}),
          systemInstruction:
            'You extract factual, grounded structured meeting intelligence JSON from transcripts. Never fabricate owners, deadlines, or decisions.',
          responseMimeType: 'application/json',
          responseSchema: {
        type: Type.OBJECT,
        properties: {
          meeting_title: { type: Type.STRING },
          summary: { type: Type.STRING },
          key_topics: { type: Type.ARRAY, items: { type: Type.STRING } },
          important_discussions: { type: Type.ARRAY, items: { type: Type.STRING } },
          key_highlights: { type: Type.ARRAY, items: { type: Type.STRING } },
          decisions: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                description: { type: Type.STRING },
                rationale: { type: Type.STRING, nullable: true },
              },
              required: ['description'],
            },
          },
          action_items: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                task: { type: Type.STRING },
                owner: { type: Type.STRING, nullable: true },
                deadline: { type: Type.STRING, nullable: true },
                priority: { type: Type.STRING, enum: ['High', 'Medium', 'Low'] },
                status: { type: Type.STRING, enum: ['Pending', 'Completed'] },
                confidence: { type: Type.NUMBER },
              },
              required: ['task', 'priority', 'status', 'confidence'],
            },
          },
          participants: { type: Type.ARRAY, items: { type: Type.STRING } },
          participant_details: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                name: { type: Type.STRING },
                responsibilities: { type: Type.STRING },
              },
              required: ['name', 'responsibilities'],
            },
          },
          follow_up: {
            type: Type.OBJECT,
            properties: {
              required: { type: Type.BOOLEAN },
              meeting_title: { type: Type.STRING, nullable: true },
              date: { type: Type.STRING, nullable: true },
              time: { type: Type.STRING, nullable: true },
              unresolved_topics: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['required', 'unresolved_topics'],
          },
          requires_review: { type: Type.BOOLEAN },
          missing_info_warnings: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          'meeting_title',
          'summary',
          'key_topics',
          'important_discussions',
          'key_highlights',
          'decisions',
          'action_items',
          'participants',
          'participant_details',
          'follow_up',
          'requires_review',
          'missing_info_warnings',
        ],
      },
        },
      }),
      new Promise<never>((_, reject) => {
        raceTimer = setTimeout(
          () => reject(new AiServiceError(`${modelLabel} request timed out.`, 504)),
          20000
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (raceTimer) clearTimeout(raceTimer);
  }

  const text = (response.text ?? '').trim();
  if (!text) {
    throw new AiServiceError('AI model returned empty JSON output.', 502);
  }

  const parsed = MeetingAnalysisSchema.parse(JSON.parse(text));
  return { result: parsed, modelName: modelLabel };
}

async function analyzeWithGemini(prompt: string): Promise<{ result: MeetingAnalysisResult; modelName: string }> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new AiServiceError('GEMINI_API_KEY is not configured.', 400);
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      timeout: 20000,
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const geminiCandidates: Array<{ id: string; label: string; attempts: number; lowThinking: boolean }> = [
    { id: 'gemini-4-hydrogen', label: 'Gemini 4 Hydrogen', attempts: 2, lowThinking: true },
    { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash Lite', attempts: 2, lowThinking: false },
  ];

  let lastErr: unknown;
  for (let i = 0; i < geminiCandidates.length; i++) {
    const candidate = geminiCandidates[i];
    try {
      return await retryWithBackoff(
        () => analyzeWithGeminiModel(ai, candidate.id, candidate.label, prompt, candidate.lowThinking),
        candidate.label,
        candidate.attempts
      );
    } catch (err) {
      lastErr = err;
      const info = parseUpstreamAiError(err);
      const hasNext = i < geminiCandidates.length - 1;
      if (hasNext && info.isTransient) {
        continue;
      }
      break;
    }
  }

  const finalInfo = parseUpstreamAiError(lastErr);
  if (finalInfo.statusCode === 503 || finalInfo.statusCode === 504) {
    throw new AiServiceError(
      'Gemini AI models are temporarily experiencing high demand. Please wait a few seconds and try again, or switch AI Extraction Engine to Auto / Groq Cloud AI.',
      503
    );
  }
  if (finalInfo.statusCode === 429) {
    throw new AiServiceError(
      'Gemini API rate limit reached temporarily. Please wait a moment and try again.',
      429
    );
  }
  throw new AiServiceError(finalInfo.message, finalInfo.statusCode);
}

export async function runMeetingIntelligence(params: {
  title: string;
  meetingDate: string;
  participantsHint: string;
  description: string;
  transcript: string;
  preferredEngine?: 'auto' | 'groq' | 'gemini';
}): Promise<{ result: MeetingAnalysisResult; modelName: string }> {
  const prompt = buildAnalysisPrompt(params);
  const hasGroq = Boolean(process.env.GROQ_API_KEY?.trim());
  const hasGemini = Boolean(process.env.GEMINI_API_KEY?.trim() && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY');

  if (params.preferredEngine === 'groq') {
    if (!hasGroq) {
      throw new AiServiceError('GROQ_API_KEY is not configured in server secrets.', 400);
    }
    return analyzeWithGroq(prompt);
  }

  if (params.preferredEngine === 'gemini') {
    return analyzeWithGemini(prompt);
  }

  // Auto: Prefer Groq if configured, otherwise Gemini; if Groq fails and Gemini is available, fall back to Gemini
  if (hasGroq) {
    try {
      return await analyzeWithGroq(prompt);
    } catch (err) {
      if (hasGemini) {
        return analyzeWithGemini(prompt);
      }
      throw err;
    }
  }

  return analyzeWithGemini(prompt);
}
