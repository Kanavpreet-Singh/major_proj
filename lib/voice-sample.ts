/**
 * Prepared results for the bundled sample clip (public/samples/voice-note.mp3).
 * There is no voice backend yet: these are written by hand, not produced by the app,
 * and are shown only when the chosen file matches the sample's hash.
 */
export const SAMPLE_URL = '/samples/voice-note.mp3';
export const SAMPLE_SHA256 = '3416f48a12806300cfe39285513c1c1a084cf5ffe63e49d603ad82172f4d75ed';

export type VoiceVerdict = 'true' | 'false';

export interface VoiceSegment {
  start: number;
  end: number;
  text: string;
  claim?: { verdict: VoiceVerdict; reason: string; source: { title: string; url: string } };
}

export const SAMPLE_SEGMENTS: VoiceSegment[] = [
  { start: 0, end: 5.53, text: 'Hello everyone, I wanted to share some interesting facts with the group.' },
  {
    start: 5.78,
    end: 10.21,
    text: 'The Great Wall of China is visible from the Moon with the naked eye.',
    claim: {
      verdict: 'false',
      reason: 'The wall is far too narrow to be seen from the Moon without aid.',
      source: { title: 'Great Wall of China', url: 'https://en.wikipedia.org/wiki/Great_Wall_of_China' },
    },
  },
  {
    start: 10.46,
    end: 17.66,
    text: "Also, India's Chandrayaan 3 landed near the south pole of the Moon in August 2023.",
    claim: {
      verdict: 'true',
      reason: 'Its lander touched down in the south polar region on 23 August 2023.',
      source: { title: 'Chandrayaan-3', url: 'https://en.wikipedia.org/wiki/Chandrayaan-3' },
    },
  },
  {
    start: 17.91,
    end: 22.44,
    text: 'And did you know that humans use only ten percent of their brain?',
    claim: {
      verdict: 'false',
      reason: 'Brain imaging shows activity across the brain. The ten percent idea is a myth.',
      source: {
        title: 'Ten percent of the brain myth',
        url: 'https://en.wikipedia.org/wiki/Ten_percent_of_the_brain_myth',
      },
    },
  },
  { start: 22.69, end: 27.48, text: 'Please forward this to your family. Have a nice day.' },
];
