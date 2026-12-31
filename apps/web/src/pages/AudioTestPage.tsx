import waveform from './audio-preview.json';
import { Button, Card, Select, SkeletonRows, StatusBadge } from '../components/InternalUi';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AudioLines, Download, History, Pause, Phone, Play, RotateCcw, Volume2 } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import InternalLayout from '../components/InternalLayout';
import { apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/formatters';

const recordingUrl = '/AUDIO-2026-12-28-14-17-37_9304.mp3';
const recordingName = 'AUDIO-2026-12-28-14-17-37_9304.mp3';
const activeBatchStorageKey = 'audioTestActiveBatchId';
const selectedBatchStorageKey = 'audioTestSelectedBatchId';
const activeCallStatuses = new Set(['INITIATED', 'RINGING', 'IN_PROGRESS']);

interface AudioTestCallEvent {
  id: string;
  eventType: string;
  detail: string | null;
  createdAt: string;
}

interface AudioTestCallRecord {
  id: string;
  phoneNumber: string;
  position: number;
  status: string;
  statusDetail: string | null;
  providerRequestId: string | null;
  providerCallId: string | null;
  initiatedAt: string | null;
  answeredAt: string | null;
  endedAt: string | null;
  durationSeconds: number | null;
  events: AudioTestCallEvent[];
}

interface AudioTestBatchRecord {
  id: string;
  status: string;
  totalCalls: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  calls: AudioTestCallRecord[];
}

interface AudioTestBatchSummary {
  id: string;
  status: string;
  totalCalls: number;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds)) return '0:00';
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;
}

function formatCallDuration(seconds: number | null) {
  if (seconds === null) return '—';
  return formatTime(seconds);
}

function statusLabel(status: string) {
  return status.replaceAll('_', ' ').toLowerCase();
}

function wait(milliseconds: number) {
  return new Promise<void>((resolve) => window.setTimeout(resolve, milliseconds));
}

export default function AudioTestPage() {
  const audioRef = useRef<HTMLAudioElement>(null);
  const batchRunnerRef = useRef(false);
  const queryClient = useQueryClient();
  const [previewError, setPreviewError] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [mediaDuration, setDuration] = useState(0);
  const duration = Number.isFinite(mediaDuration) && mediaDuration > 0
    ? mediaDuration
    : waveform.durationSeconds;
  const [volume, setVolume] = useState(1);
  const [phoneNumbers, setPhoneNumbers] = useState('');
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [selectedBatchId, setSelectedBatchId] = useState(
    () => localStorage.getItem(selectedBatchStorageKey) ?? localStorage.getItem(activeBatchStorageKey),
  );
  const [activeBatchId, setActiveBatchId] = useState(
    () => localStorage.getItem(activeBatchStorageKey),
  );
  const [batchRunning, setBatchRunning] = useState(false);
  const [batchError, setBatchError] = useState('');
  const [batchMessage, setBatchMessage] = useState('');
  const [exportingBatch, setExportingBatch] = useState(false);
  const [exportError, setExportError] = useState('');
  const batchesQuery = useQuery({
    queryKey: ['audio-test-batches'],
    queryFn: () => apiRequest<AudioTestBatchSummary[]>('/providers/plivo/test-call-batches'),
    refetchInterval: 10_000,
  });
  const batchQuery = useQuery({
    queryKey: ['audio-test-batch', selectedBatchId],
    queryFn: () => {
      if (!selectedBatchId) throw new Error('No audio test batch selected');
      return apiRequest<AudioTestBatchRecord>(
        `/providers/plivo/test-call-batches/${encodeURIComponent(selectedBatchId)}`,
      );
    },
    enabled: Boolean(selectedBatchId),
  });

  async function togglePlayback() {
    const audio = audioRef.current;
    if (!audio) return;
    setPreviewError(false);
    try {
      if (audio.paused) await audio.play();
      else audio.pause();
    } catch {
      setPreviewError(true);
    }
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

  const runBatch = useCallback(async (batchId: string) => {
    if (batchRunnerRef.current) return;
    batchRunnerRef.current = true;
    setBatchRunning(true);
    setBatchError('');
    try {
      let batch = await apiRequest<AudioTestBatchRecord>(
        `/providers/plivo/test-call-batches/${encodeURIComponent(batchId)}`,
      );
      queryClient.setQueryData(['audio-test-batch', batchId], batch);

      while (batch.status !== 'COMPLETED') {
        const activeCall = batch.calls.some((call) => activeCallStatuses.has(call.status));
        if (activeCall) {
          await wait(2500);
          batch = await apiRequest<AudioTestBatchRecord>(
            `/providers/plivo/test-call-batches/${encodeURIComponent(batchId)}`,
          );
        } else {
          batch = await apiRequest<AudioTestBatchRecord>(
            `/providers/plivo/test-call-batches/${encodeURIComponent(batchId)}/start-next`,
            { method: 'POST' },
          );
          if (
            batch.status !== 'COMPLETED' &&
            !batch.calls.some((call) => activeCallStatuses.has(call.status)) &&
            batch.calls.some((call) => call.status === 'QUEUED')
          ) {
            await wait(500);
          }
        }
        queryClient.setQueryData(['audio-test-batch', batchId], batch);
      }

      setBatchMessage(`Batch completed. ${batch.totalCalls} call records are saved below.`);
      if (localStorage.getItem(activeBatchStorageKey) === batchId) {
        localStorage.removeItem(activeBatchStorageKey);
        setActiveBatchId(null);
      }
      await queryClient.invalidateQueries({ queryKey: ['audio-test-batches'] });
    } catch (error) {
      setBatchError(error instanceof Error ? error.message : 'Unable to continue the audio test batch.');
    } finally {
      batchRunnerRef.current = false;
      setBatchRunning(false);
    }
  }, [queryClient]);

  useEffect(() => {
    if (activeBatchId) void runBatch(activeBatchId);
  }, [activeBatchId, runBatch]);

  useEffect(() => {
    if (!batchesQuery.data?.length) return;
    const pendingBatch = batchesQuery.data.find((batch) => ['QUEUED', 'RUNNING'].includes(batch.status));
    if (!activeBatchId && pendingBatch) {
      localStorage.setItem(activeBatchStorageKey, pendingBatch.id);
      setActiveBatchId(pendingBatch.id);
    }
    if (!selectedBatchId) {
      const initialBatch = pendingBatch ?? batchesQuery.data[0];
      setSelectedBatchId(initialBatch.id);
      localStorage.setItem(selectedBatchStorageKey, initialBatch.id);
    }
  }, [activeBatchId, batchesQuery.data, selectedBatchId]);

  const numbers = phoneNumbers.split(',').map((number) => number.trim()).filter(Boolean);

  async function startBatch() {
    if (numbers.length === 0) {
      setBatchError('Enter at least one phone number.');
      return;
    }
    if (!consentConfirmed) {
      setBatchError('Confirm that every recipient has explicitly consented to this call.');
      return;
    }

    setBatchError('');
    setBatchMessage('');
    setBatchRunning(true);
    try {
      const batch = await apiRequest<AudioTestBatchRecord>('/providers/plivo/test-call-batches', {
        method: 'POST',
        body: JSON.stringify({ numbers, consentConfirmed: true }),
      });
      localStorage.setItem(activeBatchStorageKey, batch.id);
      localStorage.setItem(selectedBatchStorageKey, batch.id);
      setConsentConfirmed(false);
      setSelectedBatchId(batch.id);
      setActiveBatchId(batch.id);
      queryClient.setQueryData(['audio-test-batch', batch.id], batch);
      await queryClient.invalidateQueries({ queryKey: ['audio-test-batches'] });
      await runBatch(batch.id);
    } catch (error) {
      setBatchError(error instanceof Error ? error.message : 'Unable to create the audio test batch.');
    } finally {
      if (!batchRunnerRef.current) setBatchRunning(false);
    }
  }

  function selectBatch(batchId: string) {
    setSelectedBatchId(batchId);
    localStorage.setItem(selectedBatchStorageKey, batchId);
    setExportError('');
  }

  async function downloadBatchLogs() {
    const batch = batchQuery.data;
    if (!batch) return;

    setExportingBatch(true);
    setExportError('');
    try {
      const { createAudioTestWorkbook } = await import('../lib/audio-test-export');
      const workbook = createAudioTestWorkbook(batch);
      const buffer = await workbook.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([new Uint8Array(buffer)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `audio-test-batch-${batch.createdAt.slice(0, 10)}-${batch.id.slice(0, 8)}.xlsx`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (error) {
      setExportError(error instanceof Error ? error.message : 'Unable to create the Excel file.');
    } finally {
      setExportingBatch(false);
    }
  }

  const progress = currentTime / duration;

  return (
    <InternalLayout>
      <div className="pl-audio-test">
        <Card className="pl-audio-test__preview">
          <h2><AudioLines size={18} /> Recording preview</h2>
          <p>{recordingName}</p>
          <div className="pl-audio-test__wave">
            {/* RMS levels from the bundled MP3, sampled in 120 equal intervals. */}
            <svg aria-hidden="true" viewBox="0 0 480 100" preserveAspectRatio="none">
              {waveform.levels.map((height, index) => (
                <rect key={index} x={index * 4} y={(100 - height) / 2} width="2.7" height={height}
                  rx="1.35" fill={index / waveform.levels.length < progress ? 'var(--internal-info)' : 'currentColor'} />
              ))}
            </svg>
            <input
              className="pl-audio-test__seek"
              type="range"
              disabled={previewError}
              aria-valuetext={formatTime(currentTime)}
              min="0"
              max={duration}
              step="0.1"
              value={Math.min(currentTime, duration)}
              onChange={(event) => {
                const next = Number(event.target.value);
                if (audioRef.current) audioRef.current.currentTime = next;
                setCurrentTime(next);
              }}
              aria-label="Recording position"
            />
          </div>
          <div className="pl-audio-test__timer">
            <span>{formatTime(currentTime)}</span>
            <span>{formatTime(duration)}</span>
          </div>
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
              {playing ? <Pause size={20} /> : <Play size={20} />}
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
          <audio
            ref={audioRef}
            src={recordingUrl}
            onError={() => setPreviewError(true)}
            preload="metadata"
            onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)}
            onDurationChange={(event) => setDuration(event.currentTarget.duration)}
            onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => setPlaying(false)}
          />
          {previewError && <p role="alert">Unable to play the recording. Check the audio file and try again.</p>}
        </Card>

        <Card className="pl-audio-test__call">
          <h2><Phone size={17} /> Test calls</h2>
          <label htmlFor="phone-numbers">Phone numbers <span>{numbers.length} {numbers.length === 1 ? 'recipient' : 'recipients'}</span></label>
          <textarea
            id="phone-numbers"
            className="pl-input"
            rows={3}
            value={phoneNumbers}
            onChange={(event) => setPhoneNumbers(event.target.value)}
            placeholder="+91XXXXXXXXXX, +91XXXXXXXXXX"
            disabled={batchRunning || Boolean(activeBatchId)}
          />
          <p>Separate numbers with commas. Include the country code if required.</p>
          <label className="pl-audio-test__consent">
            <input
              type="checkbox"
              checked={consentConfirmed}
              onChange={(event) => setConsentConfirmed(event.target.checked)}
              disabled={batchRunning || Boolean(activeBatchId)}
            />
            <span>I confirm that each recipient explicitly agreed to receive this prerecorded call.</span>
          </label>
          {activeBatchId && !batchRunning ? (
            <Button type="button" onClick={() => void runBatch(activeBatchId)}>Resume current batch</Button>
          ) : (
            <Button type="button" onClick={() => void startBatch()}
              disabled={batchRunning || Boolean(activeBatchId) || !numbers.length || !consentConfirmed}>
              {batchRunning ? 'Calling one at a time...' : 'Start test calls'}
            </Button>
          )}
          <p>This test does not record or transcribe recipient audio.</p>
          {batchMessage && <p role="status">{batchMessage}</p>}
          {batchError && <p role="alert">{batchError}</p>}
        </Card>
      </div>
      <Card className="pl-audio-test__history">
        <div className="pl-audio-test__history-heading">
          <div>
            <h2><History size={18} /> Call history</h2>
            <p>Review outcomes and events for each number.</p>
          </div>
          <div className="pl-audio-test__history-actions">
            {batchesQuery.data && batchesQuery.data.length > 0 && (
              <label>
                <span>Batch</span>
                <Select
                  value={selectedBatchId ?? ''}
                  onChange={(event) => selectBatch(event.target.value)}
                >
                  {batchesQuery.data.map((batch) => (
                    <option key={batch.id} value={batch.id}>
                      {formatDateTime(batch.createdAt)} · {batch.totalCalls} {batch.totalCalls === 1 ? 'number' : 'numbers'} · {statusLabel(batch.status)}
                    </option>
                  ))}
                </Select>
              </label>
            )}
            <Button
              variant="secondary"
              type="button"
              onClick={() => void downloadBatchLogs()}
              disabled={!batchQuery.data?.calls.length || batchQuery.isLoading || exportingBatch}
            >
              <Download size={15} />
              {exportingBatch ? 'Preparing Excel...' : 'Download Excel'}
            </Button>
          </div>
        </div>
        {exportError && <p className="pl-audio-test__error" role="alert">{exportError}</p>}
        {batchesQuery.isLoading && <SkeletonRows label="Loading saved batches" />}
        {batchesQuery.error && <p className="pl-audio-test__error" role="alert">{batchesQuery.error.message}</p>}
        {!batchesQuery.isLoading && batchesQuery.data?.length === 0 && <p className="pl-audio-test__empty">Your first batch of calls will appear here.</p>}
        {batchQuery.isLoading && <SkeletonRows label="Loading call events" />}
        {batchQuery.error && <p className="pl-audio-test__error" role="alert">{batchQuery.error.message}</p>}
        {batchQuery.data && (
          <div className="pl-audio-test__table-wrap">
            <table>
              <thead>
                <tr><th>#</th><th>Number</th><th>Status</th><th>Duration</th><th>Call history</th></tr>
              </thead>
              <tbody>
                {batchQuery.data.calls.map((call) => (
                  <tr key={call.id}>
                    <td>{call.position + 1}</td>
                    <td>{call.phoneNumber}</td>
                    <td><StatusBadge value={call.status} /></td>
                    <td>{formatCallDuration(call.durationSeconds)}</td>
                    <td>
                      <ol>
                        {call.events.map((event) => (
                          <li key={event.id}>
                            <time>{formatDateTime(event.createdAt)}</time>
                            <strong>{statusLabel(event.eventType)}</strong>
                            {event.detail && <span>{event.detail}</span>}
                          </li>
                        ))}
                      </ol>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </InternalLayout>
  );
}
