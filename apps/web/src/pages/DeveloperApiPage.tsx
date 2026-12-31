import { useConfirmation } from '../components/Confirmation';
import { FormEvent, useState } from 'react';
import { Check, Copy, KeyRound, Mic2, Plus, UploadCloud } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import InternalLayout from '../components/InternalLayout';
import { Button, Card, StatCard, StatusPill, SkeletonRows } from '../components/InternalUi';
import { apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/formatters';

interface ApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  createdAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  batches?: number;
}

interface AudioAsset {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

interface UsageSummary {
  calls: number;
  completedCalls: number;
  unsuccessfulCalls: number;
  callMinutes: number;
  batches: number;
  keys: ApiKeyRecord[];
}

interface NewlyCreatedKey extends ApiKeyRecord {
  key: string;
}

const developerApiBaseUrl = 'https://ai-calling-sand.vercel.app';

const requestExample = `curl -X POST "${developerApiBaseUrl}/api/v1/call-batches" \\
  -H "Authorization: Bearer pl_live_YOUR_API_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{
    "audioId": "AUDIO_ASSET_ID",
    "phoneNumbers": ["+919876543210"],
    "consentConfirmed": true
  }'`;

const acceptedExample = `{
  "batchId": "cmexamplebatch123",
  "status": "RUNNING",
  "totalCalls": 1,
  "createdAt": "2026-12-28T15:00:00.000Z",
  "statusUrl": "/api/v1/call-batches/cmexamplebatch123"
}`;

const resultExample = `{
  "batchId": "cmexamplebatch123",
  "status": "COMPLETED",
  "totalCalls": 1,
  "calls": [{
    "phoneNumber": "+919876543210",
    "status": "COMPLETED",
    "durationSeconds": 34,
    "initiatedAt": "2026-12-28T15:00:00.000Z",
    "answeredAt": "2026-12-28T15:00:08.000Z",
    "endedAt": "2026-12-28T15:00:42.000Z",
    "events": [{
      "status": "COMPLETED",
      "detail": "Plivo reported completed.",
      "timestamp": "2026-12-28T15:00:42.000Z"
    }]
  }]
}`;

function formatBytes(bytes: number) {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export default function DeveloperApiPage() {
  const confirmAction = useConfirmation();
  const queryClient = useQueryClient();
  const [keyName, setKeyName] = useState('');
  const [createdKey, setCreatedKey] = useState<NewlyCreatedKey | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const keysQuery = useQuery({
    queryKey: ['developer-api-keys'],
    queryFn: () => apiRequest<ApiKeyRecord[]>('/developer/api-keys'),
  });
  const audioQuery = useQuery({
    queryKey: ['developer-api-audio'],
    queryFn: () => apiRequest<AudioAsset[]>('/developer/audio'),
  });
  const usageQuery = useQuery({
    queryKey: ['developer-api-usage'],
    queryFn: () => apiRequest<UsageSummary>('/developer/usage'),
    refetchInterval: 15_000,
  });

  async function createKey(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const key = await apiRequest<NewlyCreatedKey>('/developer/api-keys', {
        method: 'POST',
        body: JSON.stringify({ name: keyName }),
      });
      setCreatedKey(key);
      setKeyName('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['developer-api-keys'] }),
        queryClient.invalidateQueries({ queryKey: ['developer-api-usage'] }),
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create an API key.');
    } finally {
      setBusy(false);
    }
  }

  async function revokeKey(key: ApiKeyRecord) {
    if (!(await confirmAction({
      kind: 'revoke', title: 'Revoke API key?', action: 'Revoke key',
      message: `Requests using "${key.name}" will stop working immediately.`,
    }))) return;
    setError('');
    try {
      await apiRequest(`/developer/api-keys/${encodeURIComponent(key.id)}/revoke`, { method: 'POST' });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['developer-api-keys'] }),
        queryClient.invalidateQueries({ queryKey: ['developer-api-usage'] }),
      ]);
      setMessage(`API key “${key.name}” was revoked.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not revoke the API key.');
    }
  }

  async function uploadAudio(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedFile) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      const formData = new FormData();
      formData.set('file', selectedFile);
      await apiRequest<AudioAsset>('/developer/audio', { method: 'POST', body: formData });
      setSelectedFile(null);
      await queryClient.invalidateQueries({ queryKey: ['developer-api-audio'] });
      setMessage('Audio uploaded and ready to use in a call request.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not upload this audio file.');
    } finally {
      setBusy(false);
    }
  }

  async function copyKey() {
    if (!createdKey) return;
    try {
      await navigator.clipboard.writeText(createdKey.key);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Clipboard access was denied. Select and copy the key manually.');
    }
  }

  async function copyAudioId(audioId: string) {
    try {
      await navigator.clipboard.writeText(audioId);
      setMessage('Audio ID copied.');
    } catch {
      setError('Clipboard access was denied. Select and copy the audio ID manually.');
    }
  }

  const usage = usageQuery.data;

  return (
    <InternalLayout
    >
      {error && <p className="developer-api__notice developer-api__notice--error" role="alert">{error}</p>}
      {message && <p className="developer-api__notice developer-api__notice--success" role="status">{message}</p>}
      {usageQuery.error && <p className="developer-api__notice developer-api__notice--error" role="alert">{usageQuery.error.message}</p>}

      <div className="developer-api__metrics">
        <StatCard loading={usageQuery.isLoading} label="API calls" value={usage?.calls ?? '—'} caption={usage ? `${usage.batches} batches submitted` : undefined} icon={<Mic2 size={17} />} />
        <StatCard loading={usageQuery.isLoading} label="Completed calls" value={usage?.completedCalls ?? '—'} caption="Provider reported completed" />
        <StatCard loading={usageQuery.isLoading} label="Unsuccessful" value={usage?.unsuccessfulCalls ?? '—'} caption="Failed, busy, cancelled, or no answer" />
        <StatCard loading={usageQuery.isLoading} label="Call minutes" value={usage?.callMinutes ?? '—'} caption="Summed provider call duration" />
      </div>

      <div className="developer-api__columns">
        <Card className="developer-api__panel">
          <div className="developer-api__panel-heading">
            <div><h2>API keys</h2><p>Create a key for your server-side integration.</p></div>
            <KeyRound size={20} aria-hidden="true" />
          </div>
          <form className="developer-api__form" onSubmit={(event) => void createKey(event)}>
            <label htmlFor="api-key-name">Key name</label>
            <div className="developer-api__inline-form">
              <input
                id="api-key-name"
                className="pl-input"
                value={keyName}
                onChange={(event) => setKeyName(event.target.value)}
                placeholder="Production integration"
                maxLength={80}
                required
              />
              <Button type="submit" disabled={busy || !keyName.trim()}><Plus size={16} /> Create key</Button>
            </div>
          </form>

          {createdKey && (
            <div className="developer-api__key-once">
              <strong>Copy this key now. It will not be shown again.</strong>
              <div><code>{createdKey.key}</code><Button type="button" variant="secondary" onClick={() => void copyKey()}>{copied ? <Check size={15} /> : <Copy size={15} />}{copied ? 'Copied' : 'Copy'}</Button></div>
            </div>
          )}

          {keysQuery.isLoading && <SkeletonRows label="Loading keys" />}
          {keysQuery.error && <p className="developer-api__notice developer-api__notice--error">{keysQuery.error.message}</p>}
          <div className="developer-api__key-list">
            {(keysQuery.data ?? []).map((key) => (
              <article className="developer-api__key-row" key={key.id}>
                <div>
                  <strong>{key.name}</strong>
                  <code>{key.keyPrefix}••••••••</code>
                  <small>Created {formatDateTime(key.createdAt)} · Last used {key.lastUsedAt ? formatDateTime(key.lastUsedAt) : 'Never'}</small>
                </div>
                {key.revokedAt
                  ? <StatusPill tone="danger">Revoked</StatusPill>
                  : <Button type="button" variant="danger" onClick={() => void revokeKey(key)}>Revoke</Button>}
              </article>
            ))}
            {!keysQuery.isLoading && keysQuery.data?.length === 0 && <p className="developer-api__muted">No API keys yet. Create one to start integrating.</p>}
          </div>
        </Card>

        <Card className="developer-api__panel">
          <div className="developer-api__panel-heading">
            <div><h2>Audio library</h2><p>Upload an MP3 or WAV recording (up to 25 MB).</p></div>
            <UploadCloud size={21} aria-hidden="true" />
          </div>
          <form className="developer-api__form" onSubmit={(event) => void uploadAudio(event)}>
            <label htmlFor="api-audio-file">Audio file</label>
            <div className="developer-api__inline-form">
              <input
                id="api-audio-file"
                key={selectedFile?.name ?? 'empty-audio-input'}
                className="pl-input"
                type="file"
                accept="audio/mpeg,audio/mp3,audio/wav,audio/x-wav,.mp3,.wav"
                onChange={(event) => setSelectedFile(event.target.files?.[0] ?? null)}
                required
              />
              <Button type="submit" disabled={busy || !selectedFile}>Upload</Button>
            </div>
          </form>
          <div className="developer-api__audio-list">
            {audioQuery.isLoading && <SkeletonRows label="Loading audio" />}
            {audioQuery.error && <p className="developer-api__notice developer-api__notice--error">{audioQuery.error.message}</p>}
            {(audioQuery.data ?? []).map((audio) => (
              <article className="developer-api__audio-row" key={audio.id}>
                <span className="developer-api__audio-icon"><Mic2 size={17} /></span>
                <div><strong>{audio.fileName}</strong><small>{audio.mimeType} · {formatBytes(audio.sizeBytes)}</small><code>audioId: {audio.id}</code></div>
                <button type="button" className="developer-api__copy-id" aria-label={`Copy audio ID for ${audio.fileName}`} onClick={() => void copyAudioId(audio.id)}><Copy size={15} /></button>
              </article>
            ))}
            {!audioQuery.isLoading && audioQuery.data?.length === 0 && <p className="developer-api__muted">No recordings uploaded yet.</p>}
          </div>
        </Card>
      </div>

      <Card className="developer-api__docs">
        <div className="developer-api__panel-heading">
          <div><h2>Request & response</h2><p>Submit phone numbers with an audio asset ID, then poll the returned status URL for call logs.</p></div>
          <span className="developer-api__method">POST · GET</span>
        </div>
        <p className="developer-api__endpoint"><code>POST {developerApiBaseUrl}/api/v1/call-batches</code><span>Authorization: Bearer API key</span></p>
        <div className="developer-api__examples">
          <div><h3>Inbound JSON · create call batch</h3><pre><code>{requestExample}</code></pre></div>
          <div><h3>Outbound JSON · accepted</h3><pre><code>{acceptedExample}</code></pre></div>
          <div className="developer-api__example-wide"><h3>Outbound JSON · call logs</h3><p>Request the <code>statusUrl</code> returned above.</p><pre><code>{resultExample}</code></pre></div>
        </div>
        <div className="developer-api__api-notes">
          <p><strong>Consent:</strong> set <code>consentConfirmed</code> only when every recipient has explicitly agreed to receive the prerecorded call. Up to 100 numbers per request; this account processes one call at a time.</p>
          <p><strong>Upload:</strong> use the Audio library above. Uploaded files are served to the calling provider through signed URLs. The API key is shown only once; store it securely on your server and never in browser code.</p>
          <p><strong>Call logs:</strong> poll <code>GET {developerApiBaseUrl}{'{statusUrl}'}</code> with the same API key. Results contain provider status, timestamps, duration, and status events. This prerecorded-audio endpoint does not record or transcribe the recipient.</p>
        </div>
      </Card>
    </InternalLayout>
  );
}
