import { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw } from 'lucide-react';

interface Line { speaker: string; text: string; type: string }

export default function SamplePlayer({ lines }: { lines: Line[] }) {
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [paused, setPaused] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = useRef<SpeechSynthesisUtterance | null>(null);

  function stop() {
    if (!current.current) return;
    current.current = null;
    window.speechSynthesis.cancel();
    if (window.speechSynthesis.paused) window.speechSynthesis.resume();
  }
  useEffect(() => stop, []);

  function play(position: number) {
    stop();
    setPaused(false);
    setIndex(position);
    setPlaying(position < lines.length);
    if (position >= lines.length) return;
    const line = lines[position];
    const speech = new SpeechSynthesisUtterance(line.text);
    const voices = window.speechSynthesis.getVoices().filter(v => v.lang.startsWith('en'));
    speech.voice = voices[line.type === 'ai' ? 0 : 1] ?? voices[0] ?? null;
    speech.lang = speech.voice?.lang ?? 'en-IN';
    speech.pitch = line.type === 'ai' ? 1 : 0.9;
    current.current = speech;
    speech.onend = () => {
      if (current.current !== speech) return;
      current.current = null;
      play(position + 1);
    };
    speech.onerror = () => {
      if (current.current !== speech) return;
      current.current = null;
      setPlaying(false);
      setFailed(true);
    };
    window.speechSynthesis.speak(speech);
  }

  if (import.meta.env.VITE_SAMPLE_CALL_URL) {
    return <audio controls preload="metadata" className="w-full" aria-label="Sample payment reminder" src={import.meta.env.VITE_SAMPLE_CALL_URL} />;
  }
  if (failed || !window.speechSynthesis || !window.SpeechSynthesisUtterance) {
    return <p role="status">Audio is unavailable on this device. Read the sample transcript instead.</p>;
  }
  const ended = index === lines.length;
  return (
    <div className="sample-player">
      <div className="flex flex-wrap gap-2">
        <button className="ghost-button" type="button" onClick={() => {
          if (playing) {
            window.speechSynthesis.pause();
            setPlaying(false);
            setPaused(true);
          } else if (paused) {
            window.speechSynthesis.resume();
            setPlaying(true);
            setPaused(false);
          } else play(ended ? 0 : index);
        }}>
          {playing ? <Pause size={17} /> : <Play size={17} />}
          {playing ? 'Pause' : ended ? 'Replay sample' : paused ? 'Resume' : 'Listen to sample'}
        </button>
        {(playing || paused || index > 0) && <button className="ghost-button" type="button" aria-label="Restart sample" onClick={() => play(0)}><RotateCcw size={17} /></button>}
      </div>
      <p className="mt-3 text-sm text-zinc-300">Browser voice preview · {ended ? 'Complete' : lines[index].speaker}</p>
      <input className="w-full accent-violet-400" type="range" aria-label="Transcript line" min={1} max={lines.length} value={Math.min(index + 1, lines.length)}
        onChange={event => {
          const next = Number(event.target.value) - 1;
          if (playing) play(next);
          else {
            stop();
            setPaused(false);
            setIndex(next);
          }
        }} />
    </div>
  );
}
