import { GoogleGenAI } from '@google/genai';
import {
  DECISION_MODEL_ID,
  type UpdateEvaluationResult,
} from './update-suggester';

const DECISION_PASS_THRESHOLD = 0.6;

export type GeminiDecisionEvaluationResult =
  | {
      ok: true;
      evaluation: UpdateEvaluationResult;
    }
  | {
      ok: false;
      error: string;
      statusCode?: number;
    };

function createDecisionsClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    apiVersion: 'v1beta',
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function formatPct(value: number): string {
  return `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%`;
}

export async function evaluateSuggestionWithGeminiDecision(
  suggestion: string
): Promise<GeminiDecisionEvaluationResult> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      ok: false,
      error:
        'GEMINI_API_KEY is not configured on the server. Set GEMINI_API_KEY to evaluate update suggestions with Gemini Decision.',
      statusCode: 503,
    };
  }

  try {
    const decisionsAi = createDecisionsClient(apiKey);
    const result = await decisionsAi.decisions.create({
      model: DECISION_MODEL_ID,
      input: [
        {
          type: 'text',
          text: JSON.stringify({
            application:
              'FreeRouter — OpenAI/Anthropic-compatible passthrough proxy at /api/v1 with AES-256-GCM encrypted Key Vault',
            suggestion,
          }),
        },
      ],
      questions: {
        serious: {
          type: 'noul',
          instructions:
            'Is `suggestion` a serious, constructive product or engineering update request with NO pop culture references (no memes, jokes, movies, TV shows, anime, video games, celebrities, fandoms, viral slang, spam, trolling, profanity, or malicious intent)?',
          criteria: {
            true_description:
              'Serious, respectful, constructive software, UI, API, documentation, performance, or security improvement with zero pop culture references.',
            false_description:
              'Contains jokes, memes, trolling, spam, profanity, malicious intent, or any pop culture reference (movies, TV, anime, games, celebrities, fandoms, viral slang).',
          },
        },
        lossless: {
          type: 'noul',
          instructions:
            'Does `suggestion` preserve the core idea of FreeRouter (a passthrough API proxy with an encrypted Key Vault) without deleting existing features, breaking /api/v1 compatibility, weakening encryption/auth/SSRF security, or losing user data?',
          criteria: {
            true_description:
              'Additive, refining, or bug-fixing change that preserves the core FreeRouter idea, existing features, data, API compatibility, encryption, authentication, and security safeguards.',
            false_description:
              'Destructive, breaking, or off-mission change that deletes/wipes features or data, breaks /api/v1 compatibility, disables encryption/auth/security, exposes secrets, or abandons the core FreeRouter idea.',
          },
        },
      },
    });

    const seriousAns = result.answers?.serious;
    const losslessAns = result.answers?.lossless;

    if (
      !seriousAns ||
      seriousAns.type !== 'noul' ||
      !losslessAns ||
      losslessAns.type !== 'noul'
    ) {
      const blockedReason = result.prompt_feedback?.block_reason;
      return {
        ok: false,
        error: blockedReason
          ? `Gemini Decision could not evaluate this suggestion (blocked: ${blockedReason}).`
          : 'Gemini Decision returned an incomplete response without calibrated rule probabilities.',
        statusCode: blockedReason ? 400 : 502,
      };
    }

    const seriousProb = seriousAns.noul;
    const seriousConf = seriousAns.confidence;
    const seriousPassed = seriousProb >= DECISION_PASS_THRESHOLD;

    const losslessProb = losslessAns.noul;
    const losslessConf = losslessAns.confidence;
    const losslessPassed = losslessProb >= DECISION_PASS_THRESHOLD;

    const allowed = seriousPassed && losslessPassed;
    const failedLabels: string[] = [];
    if (!seriousPassed) failedLabels.push('Serious (no pop culture)');
    if (!losslessPassed) failedLabels.push('Lossless (preserving the core idea)');

    return {
      ok: true,
      evaluation: {
        allowed,
        bypassed: false,
        rules: {
          serious: {
            passed: seriousPassed,
            reason: seriousPassed
              ? `Passed ${DECISION_MODEL_ID} (${formatPct(seriousProb)} pass probability, ${formatPct(seriousConf)} confidence).`
              : `Did not pass ${DECISION_MODEL_ID} (${formatPct(seriousProb)} pass probability). Must be serious with no pop culture references.`,
            probability: Number(seriousProb.toFixed(4)),
            confidence: Number(seriousConf.toFixed(4)),
          },
          lossless: {
            passed: losslessPassed,
            reason: losslessPassed
              ? `Passed ${DECISION_MODEL_ID} (${formatPct(losslessProb)} pass probability, ${formatPct(losslessConf)} confidence).`
              : `Did not pass ${DECISION_MODEL_ID} (${formatPct(losslessProb)} pass probability). Must preserve the core idea and existing safeguards.`,
            probability: Number(losslessProb.toFixed(4)),
            confidence: Number(losslessConf.toFixed(4)),
          },
        },
        summary: allowed
          ? `Approved by Gemini Decision (${DECISION_MODEL_ID}).`
          : `Rejected by Gemini Decision (${DECISION_MODEL_ID}): did not satisfy ${failedLabels.join(' and ')}.`,
      },
    };
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    const status =
      err && typeof err === 'object' && 'status' in err && typeof err.status === 'number'
        ? err.status
        : 502;
    return {
      ok: false,
      error: `Gemini Decision (${DECISION_MODEL_ID}) request failed: ${raw.slice(0, 260)}`,
      statusCode: status,
    };
  }
}
