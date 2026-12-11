'use client';

import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { ArgumentBubble, EvidenceList, JudgeDeliberating, ProbabilityBar, VerdictLabel } from '@/components/debate-panel';
import { postSSE } from '@/lib/sse-client';
import type { Appeal, DebateArgument, DebateEvidence, SubclaimDebate } from '@/lib/types';
import { Loader2, Scale } from 'lucide-react';

export function AppealPanel({ analysisId, index, d }: { analysisId: string; index: number; d: SubclaimDebate }) {
  const [open, setOpen] = useState(false);
  const [objection, setObjection] = useState('');
  const [sourceUrl, setSourceUrl] = useState('');
  const [running, setRunning] = useState(false);
  const [judging, setJudging] = useState(false);
  const [added, setAdded] = useState<DebateEvidence[]>([]);
  const [args, setArgs] = useState<DebateArgument[]>([]);
  const [appeal, setAppeal] = useState<Appeal | undefined>(d.appeal);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setRunning(true);
    setJudging(false);
    setAdded([]);
    setArgs([]);
    try {
      await postSSE(`/api/analyses/${analysisId}/appeal`, { subclaimIndex: index, objection, sourceUrl }, (ev) => {
        if (ev.event === 'appeal_evidence') setAdded(ev.items);
        else if (ev.event === 'argument') setArgs((a) => [...a, ev.argument]);
        else if (ev.event === 'judging') setJudging(true);
        else if (ev.event === 'done') setAppeal(ev.appeal);
        else if (ev.event === 'error') toast.error(ev.message);
      });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'The appeal failed.');
    } finally {
      setRunning(false);
    }
  }

  const shownArgs = appeal?.arguments ?? args;
  const shownAdded = appeal?.evidence ?? added;
  const evidence = Object.fromEntries([...d.evidence, ...shownAdded].map((x) => [x.id, x]));

  if (!appeal && !running && !open) {
    return (
      <Button variant="outline" size="sm" className="gap-1.5" onClick={() => setOpen(true)}>
        <Scale className="h-3.5 w-3.5" />
        Appeal this verdict
      </Button>
    );
  }

  return (
    <div className="space-y-5 border-t pt-5">
      <h3 className="font-serif text-xl">Appeal</h3>

      {!appeal && !running && (
        <form onSubmit={submit} className="space-y-3">
          <Textarea
            value={objection}
            onChange={(e) => setObjection(e.target.value)}
            placeholder="What did the ruling get wrong?"
            aria-label="Your objection"
            minLength={10}
            maxLength={500}
            required
          />
          <Input
            type="url"
            value={sourceUrl}
            onChange={(e) => setSourceUrl(e.target.value)}
            placeholder="Link to a source (optional)"
            aria-label="Source link"
          />
          <p className="text-sm text-muted-foreground">
            Your objection is not evidence. Only what the sources say can change the ruling. One appeal per ruling.
          </p>
          <div className="flex gap-2">
            <Button type="submit" size="sm">Submit appeal</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button>
          </div>
        </form>
      )}

      {(appeal || running) && <p className="font-serif text-lg italic">&ldquo;{appeal?.objection ?? objection}&rdquo;</p>}

      {shownArgs.length > 0 && (
        <div className="grid gap-5 md:grid-cols-2 md:gap-6">
          {[...shownArgs]
            .sort((a, b) => a.role.localeCompare(b.role))
            .map((a) => <ArgumentBubble key={a.role} a={a} evidence={evidence} stacked />)}
        </div>
      )}

      {running &&
        (judging ? (
          <JudgeDeliberating />
        ) : (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {shownArgs.length ? 'Waiting for the other side' : 'Reading your source and re-opening the debate'}
          </p>
        ))}

      {appeal && (
        <div className="animate-in fade-in space-y-4 duration-500">
          <p className="font-serif text-2xl">{appeal.verdict === d.verdict ? 'Ruling upheld' : 'Ruling overturned'}</p>
          <div className="grid gap-5 md:grid-cols-2">
            {[
              { title: 'Before', verdict: d.verdict, probs: d.probs },
              { title: 'After appeal', verdict: appeal.verdict, probs: appeal.probs },
            ].map((s) => (
              <div key={s.title} className="space-y-2 rounded-xl border p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm text-muted-foreground">{s.title}</span>
                  <VerdictLabel verdict={s.verdict} />
                </div>
                <ProbabilityBar probs={s.probs} />
              </div>
            ))}
          </div>
          <p className="leading-relaxed text-foreground/85">{appeal.judge.reasoning}</p>
        </div>
      )}

      <EvidenceList evidence={shownAdded} />
    </div>
  );
}
