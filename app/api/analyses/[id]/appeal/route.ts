import { NextRequest, NextResponse } from 'next/server';
import { appealInputSchema, appealResultSchema } from '@/lib/validations';
import { getSessionId } from '@/lib/session';
import { checkRateLimit } from '@/lib/rate-limit';
import { getAnalysis, updateDebate } from '@/lib/db/repository';
import { runPipeline } from '@/lib/ml-runner';
import { sseResponse } from '@/lib/sse';
import type { Appeal } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 600;

const fail = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Re-opens one subclaim's debate with the user's objection, streaming the new round and ruling. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  const parsed = appealInputSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? 'Invalid appeal.', 400);
  const { subclaimIndex, objection, sourceUrl } = parsed.data;

  const record = await getAnalysis(params.id);
  const debate = record?.debate?.[subclaimIndex];
  if (!record || !debate) return fail('Not found', 404);
  const sessionId = getSessionId();
  if (record.sessionId !== sessionId) return fail('Only the person who ran this check can appeal it.', 403);
  // One appeal per ruling, so nobody can keep retrying until they like the answer
  if (debate.appeal) return fail('This ruling has already been appealed.', 409);
  if (!checkRateLimit(sessionId).allowed) return fail('Rate limit exceeded. Please wait a minute and try again.', 429);

  const payload = {
    claim: record.claim,
    subclaim: debate.subclaim,
    evidence: debate.evidence,
    arguments: debate.arguments,
    objection,
    sourceUrl,
  };

  return sseResponse(async (send) => {
    const appeal = await runPipeline<Appeal>(
      { imageUrl: 'appeal', claim: JSON.stringify(payload), language: record.language, type: 'appeal' },
      send,
      req.signal,
      (raw) => appealResultSchema.parse(raw) as Appeal
    );
    debate.appeal = appeal;
    await updateDebate(record);
    send({ event: 'done', appeal });
  });
}
