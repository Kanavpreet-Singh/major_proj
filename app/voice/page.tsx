'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { SAMPLE_SEGMENTS, SAMPLE_SHA256, SAMPLE_URL, type VoiceSegment } from '@/lib/voice-sample';
import { AudioLines, Loader2, Pause, Play } from 'lucide-react';

const VERDICT = {
  true: { label: 'True', mark: 'mark-true', fill: 'bg-success', text: 'text-success' },
  false: { label: 'False', mark: 'mark-false', fill: 'bg-destructive', text: 'text-destructive' },
};

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

async function sha256(file: Blob) {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join('');
}

// Short pause before results appear in this prototype (there is no backend yet)
const LOADER_MS = 5000;

interface Note {
  src: string;
  name: string;
  /** null when there are no results for this file */
  segments: VoiceSegment[] | null;
}

function Results({ segments, src, name, onReset }: Note & { onReset: () => void }) {
  const audio = useRef<HTMLAudioElement>(null);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);

  const claims = (segments ?? []).filter((s) => s.claim);
  const length = duration || segments?.[segments.length - 1]?.end || 1;

  const seek = (t: number, play = true) => {
    const a = audio.current;
    if (!a) return;
    a.currentTime = t;
    setTime(t);
    if (play) void a.play();
  };

  return (
    <div className="space-y-10">
      <div className="flex items-center justify-between gap-4">
        <p className="truncate text-sm text-muted-foreground">{name}</p>
        <Button variant="outline" size="sm" onClick={onReset}>
          New voice note
        </Button>
      </div>

      <audio
        ref={audio}
        src={src}
        onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => Number.isFinite(e.currentTarget.duration) && setDuration(e.currentTarget.duration)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
      />

      {/* Player with a marker for each claim */}
      <div className="flex items-center gap-4 rounded-2xl border bg-card p-4">
        <Button
          size="icon"
          className="h-12 w-12 shrink-0 rounded-full"
          onClick={() => (playing ? audio.current?.pause() : void audio.current?.play())}
          aria-label={playing ? 'Pause' : 'Play'}
        >
          {playing ? <Pause className="h-5 w-5" /> : <Play className="ml-0.5 h-5 w-5" />}
        </Button>
        <div className="relative h-10 flex-1">
          <div className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-muted" />
          {claims.map((s) => (
            <span
              key={s.start}
              className={cn('absolute top-1/2 h-4 -translate-y-1/2 rounded-sm opacity-80', VERDICT[s.claim!.verdict].fill)}
              style={{ left: `${(s.start / length) * 100}%`, width: `${((s.end - s.start) / length) * 100}%` }}
            />
          ))}
          <span
            className="absolute top-1/2 h-7 w-0.5 -translate-y-1/2 bg-foreground"
            style={{ left: `${Math.min(100, (time / length) * 100)}%` }}
          />
          <input
            type="range"
            min={0}
            max={length}
            step={0.1}
            value={time}
            onChange={(e) => seek(Number(e.target.value), false)}
            aria-label="Position in the voice note"
            className="absolute inset-0 w-full cursor-pointer opacity-0"
          />
        </div>
        <span className="shrink-0 text-sm tabular-nums text-muted-foreground">
          {clock(time)} / {clock(length)}
        </span>
      </div>

      {!segments ? (
        <p className="border-l-2 border-warning pl-3 text-sm text-warning">
          Checking your own audio isn&apos;t available yet. Only the sample voice note has results.
        </p>
      ) : (
        <>
          <p className="border-l-2 border-warning pl-3 text-sm text-warning">VOICE ANALYSIS.</p>

          <section className="space-y-3">
            <h2 className="font-serif text-2xl">Transcript</h2>
            <p className="font-serif text-xl leading-[1.9]">
              {segments.map((s) => (
                <span
                  key={s.start}
                  role="button"
                  tabIndex={0}
                  onClick={() => seek(s.start)}
                  onKeyDown={(e) => e.key === 'Enter' && seek(s.start)}
                  className={cn(
                    'mr-1.5 cursor-pointer rounded-sm',
                    s.claim ? VERDICT[s.claim.verdict].mark : 'text-muted-foreground',
                    playing && time >= s.start && time < s.end && 'text-foreground underline underline-offset-8'
                  )}
                >
                  {s.text}{' '}
                </span>
              ))}
            </p>
          </section>

          <section className="space-y-3">
            <h2 className="font-serif text-2xl">Claims</h2>
            <ul className="divide-y border-y">
              {claims.map((s) => {
                const c = s.claim!;
                const v = VERDICT[c.verdict];
                return (
                  <li key={s.start} className="grid grid-cols-[3.5rem_1fr] gap-3 py-5">
                    <button
                      type="button"
                      onClick={() => seek(s.start)}
                      className="h-fit pt-1 text-left text-sm tabular-nums text-primary hover:underline"
                      aria-label={`Play from ${clock(s.start)}`}
                    >
                      {clock(s.start)}
                    </button>
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-4">
                        <p className="font-serif text-lg leading-snug">{s.text}</p>
                        <span className={cn('shrink-0 text-sm font-semibold', v.text)}>{v.label}</span>
                      </div>
                      <p className="text-sm text-muted-foreground">{c.reason}</p>
                      <a
                        href={c.source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm underline-offset-4 hover:underline"
                      >
                        {c.source.title}
                      </a>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

export default function VoicePage() {
  const input = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [loading, setLoading] = useState(false);

  // Free the previous file's object URL
  useEffect(() => {
    if (!note) return;
    return () => URL.revokeObjectURL(note.src);
  }, [note]);

  async function open(file: Blob, name: string) {
    const isSample = (await sha256(file)) === SAMPLE_SHA256;
    await new Promise((resolve) => setTimeout(resolve, LOADER_MS));
    setNote({ src: URL.createObjectURL(file), name, segments: isSample ? SAMPLE_SEGMENTS : null });
  }

  function pick(file?: File) {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.mp3')) return toast.error('Choose an MP3 file.');
    if (file.size > 10 * 1024 * 1024) return toast.error('MP3 files must be under 10 MB.');
    setLoading(true);
    open(file, file.name)
      .catch(() => toast.error('Could not read that file.'))
      .finally(() => setLoading(false));
  }

  async function useSample() {
    setLoading(true);
    try {
      const res = await fetch(SAMPLE_URL);
      if (!res.ok) throw new Error();
      await open(await res.blob(), 'voice-note.mp3');
    } catch {
      toast.error('Could not load the sample.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-14 sm:px-6">
      <h1 className="mb-10 font-serif text-4xl font-medium tracking-tight sm:text-5xl">Voice Note Checker</h1>
      {loading ? (
        <div role="status" className="flex flex-col items-center gap-4 rounded-2xl border bg-card px-6 py-16 text-muted-foreground">
          <Loader2 className="h-8 w-8 animate-spin text-primary" />
          Loading
        </div>
      ) : note ? (
        <Results key={note.src} {...note} onReset={() => setNote(null)} />
      ) : (
        <div className="space-y-4">
          <input
            ref={input}
            type="file"
            accept=".mp3,audio/mpeg"
            className="hidden"
            onChange={(e) => {
              pick(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              pick(e.dataTransfer.files?.[0]);
            }}
            className="flex w-full flex-col items-center gap-3 rounded-2xl border-2 border-dashed border-input bg-card px-6 py-14 text-muted-foreground transition-colors hover:border-primary/60 hover:text-foreground"
          >
            <AudioLines className="h-8 w-8" />
            Choose an MP3 voice note or drop it here
          </button>
          <button
            type="button"
            onClick={useSample}
            className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            Try a sample
          </button>
        </div>
      )}
    </div>
  );
}
