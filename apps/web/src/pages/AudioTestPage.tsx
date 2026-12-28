import { useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2 } from 'lucide-react';
import InternalLayout from '../components/InternalLayout';
import { apiRequest } from '../lib/api';

const recordingUrl = '/AUDIO-2026-12-28-14-17-37_9304.mp3';
const recordingName = 'AUDIO-2026-12-28-14-17-37_9304.mp3';

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return '0:00';
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
}

export default function AudioTestPage() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(1);
  const [phoneNumber, setPhoneNumber] = useState('');
  const [callMessage, setCallMessage] = useState('');
  const [startingCall, setStartingCall] = useState(false);

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) await audio.play();
    else audio.pause();
  }

  function restart() {
    const audio = audioRef.current;
    if (!audio) return;
    audio.currentTime = 0;
    setCurrentTime(0);
  }

  function setAudioVolume(nextVolume: number) {
    setVolume(nextVolume);
    if (audioRef.current) audioRef.current.volume = nextVolume;
  }

  async function startCall() {
    setStartingCall(true);
    setCallMessage('');
    try {
      await apiRequest('/providers/plivo/test-call', {
        method: 'POST',
        body: JSON.stringify({ to: phoneNumber }),
      });
      setCallMessage(`Call started for ${phoneNumber}.`);
    } catch (error) {
      setCallMessage(error instanceof Error ? error.message : 'Unable to start call.');
    } finally {
      setStartingCall(false);
    }
  }

  return (
    <InternalLayout
      active="audio-test"
      eyebrow="Audio laboratory"
      title="Recording playback test"
      description="Preview the uploaded recording before configuring it for provider-side call playback."
    >
      <div className="pl-audio-test">
        <section className="pl-audio-test__preview">
          <div className="pl-audio-test__phone">
            <div className={`pl-audio-test__status${playing ? ' is-live' : ''}`}>
              <span />
              {playing ? 'Call audio preview playing' : 'Ready'}
            </div>
            <div className="pl-audio-test__avatar">
              <Volume2 size={30} />
            </div>
            <h2>Recorded audio</h2>
            <p>{recordingName}</p>
            <div className="pl-audio-test__timer">
              {formatTime(currentTime)} / {formatTime(duration)}
            </div>
            <input
              className="pl-audio-test__seek"
              type="range"
              min="0"
              max={duration || 0}
              step="0.1"
              value={Math.min(currentTime, duration || 0)}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (audioRef.current) audioRef.current.currentTime = next;
                setCurrentTime(next);
              }}
              aria-label="Recording position"
            />
            <div className="pl-audio-test__controls">
              <button type="button" onClick={restart} aria-label="Restart recording" title="Restart">
                <RotateCcw size={20} />
              </button>
              <button
                className="pl-audio-test__play"
                type="button"
                onClick={togglePlayback}
                aria-label={playing ? 'Pause recording' : 'Play recording'}
              >
                {playing ? <Pause size={26} /> : <Play size={26} />}
              </button>
              <div className="pl-audio-test__volume" title="Volume">
                <Volume2 size={18} />
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={volume}
                  onChange={(event) => setAudioVolume(Number(event.target.value))}
                  aria-label="Volume"
                />
              </div>
            </div>
          </div>
          <audio
            ref={audioRef}
            src={recordingUrl}
            preload="metadata"
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onDurationChange={(event) => setDuration(event.currentTarget.duration)}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
          />
        </section>

        <aside className="pl-audio-test__details">
          <h3>Recording details</h3>
          <dl>
            <div><dt>File</dt><dd>{recordingName}</dd></div>
            <div><dt>Duration</dt><dd>{formatTime(duration)}</dd></div>
            <div><dt>Source</dt><dd>Uploaded for local test</dd></div>
          </dl>
          <div className="pl-audio-test__notice">
            <strong>Live call playback</strong>
            <p>Plivo calls the configured answer URL, receives <code>&lt;Play&gt;</code> XML, and fetches the recording from the API's public HTTPS URL.</p>
            <p><code>API_PUBLIC_URL</code> must be publicly reachable and Plivo credentials must be configured on the API.</p>
          </div>
          <div className="pl-audio-test__call">
            <h3>Play on a phone call</h3>
            <label htmlFor="phone-number">Phone number (E.164)</label>
            <input
              id="phone-number"
              type="tel"
              value={phoneNumber}
              onChange={(event) => setPhoneNumber(event.target.value)}
              placeholder="+14155552671"
            />
            <button type="button" onClick={startCall} disabled={startingCall || !phoneNumber.trim()}>
              {startingCall ? 'Starting...' : 'Start Plivo call'}
            </button>
            {callMessage && <p role="status">{callMessage}</p>}
          </div>
        </aside>
      </div>
    </InternalLayout>
  );
}
