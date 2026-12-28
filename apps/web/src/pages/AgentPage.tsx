import { FormEvent, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bot, Clock3, Mic2, ShieldAlert } from 'lucide-react';
import InternalLayout from '../components/InternalLayout';
import { Button, Card, Input, Select, Skeleton, StatusBadge } from '../components/InternalUi';
import { apiRequest } from '../lib/api';
import { apiGapPreviewEnabled, defaultAgentSettingsPreview } from '../lib/api-gap-preview';
import type { AgentSettingsPreview } from '../lib/api-gap-preview';

interface ProfileSettings {
  businessName: string;
  businessType: string;
  country: string;
  preferredLanguage: string;
  sttLanguageCode: string;
  ownerName: string;
  ownerEmail: string;
  ownerMobile: string;
}

const languages = ['Hindi', 'Marathi', 'English', 'Gujarati', 'Tamil', 'Telugu', 'Kannada', 'Bengali'];
const recognitionLanguages = [
  { value: 'auto', label: 'Auto-detect mixed languages' },
  { value: 'mr-IN', label: 'Marathi' },
  { value: 'hi-IN', label: 'Hindi' },
  { value: 'en-IN', label: 'English' },
];

export default function AgentPage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<ProfileSettings | null>(null);
  const [message, setMessage] = useState('');
  const [previewSettings, setPreviewSettings] = useState<AgentSettingsPreview>(defaultAgentSettingsPreview);
  const [previewMessage, setPreviewMessage] = useState('');
  const profileQuery = useQuery({
    queryKey: ['business-profile'],
    queryFn: () => apiRequest<ProfileSettings>('/profile'),
  });
  useEffect(() => {
    if (profileQuery.data) setForm(profileQuery.data);
  }, [profileQuery.data]);

  const updateProfile = useMutation({
    mutationFn: () => apiRequest<ProfileSettings>('/profile', { method: 'PUT', body: JSON.stringify(form) }),
    onSuccess: async (saved) => {
      setForm(saved);
      setMessage('Language preferences saved.');
      await queryClient.invalidateQueries({ queryKey: ['business-profile'] });
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    try {
      await updateProfile.mutateAsync();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to save language preferences');
    }
  }

  function update(field: 'preferredLanguage' | 'sttLanguageCode', value: string) {
    setForm((current) => current ? { ...current, [field]: value } : current);
  }

  function savePreviewSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPreviewMessage('Preview settings updated in this session only. Nothing was saved to the workspace API.');
  }

  return (
    <InternalLayout active="agent" eyebrow="Configure" title="Agent" description="Manage supported language preferences and review which calling controls are currently available.">
      <div className="pl-api-callout"><ShieldAlert size={17} /><p><strong>{apiGapPreviewEnabled ? 'Development preview mode is enabled.' : 'Some agent settings are not connected yet.'}</strong> {apiGapPreviewEnabled ? 'The controls below use synthetic, session-only values and do not change tenant data.' : 'The current API supports workspace language preferences only. Voice, script, retry, calling-hour, escalation, and payment-extension settings are not persisted.'}</p></div>
      {profileQuery.isLoading && <div className="pl-settings-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {profileQuery.error && <div className="pl-error-banner" role="alert"><span>{profileQuery.error.message}</span><button type="button" onClick={() => void profileQuery.refetch()}>Try again</button></div>}
      {form && <>
        <form className="pl-settings-form" onSubmit={(event) => void submit(event)}>
          <Card className="pl-settings-card">
            <header className="pl-detail-card__header"><span className="pl-settings-icon"><Mic2 size={17} /></span><div><h2>Language</h2><p>These preferences are saved to your business profile.</p></div></header>
            <div className="pl-settings-fields">
              <label>Agent’s preferred language<Select value={form.preferredLanguage} onChange={(event) => update('preferredLanguage', event.target.value)}>{languages.map((language) => <option key={language}>{language}</option>)}</Select></label>
              <label>Speech recognition language<Select value={form.sttLanguageCode} onChange={(event) => update('sttLanguageCode', event.target.value)}>{recognitionLanguages.map((language) => <option key={language.value} value={language.value}>{language.label}</option>)}</Select></label>
            </div>
            {message && <p className={`pl-settings-message${updateProfile.isError ? ' is-error' : ''}`} role="status">{message}</p>}
            <footer className="pl-settings-footer"><Button type="submit" disabled={updateProfile.isPending}>{updateProfile.isPending ? 'Saving…' : 'Save language preferences'}</Button><StatusBadge value="SUPPORTED">Saved through profile API</StatusBadge></footer>
          </Card>
        </form>
        <div className="pl-settings-grid">
          <Card className="pl-settings-card">
            <header className="pl-detail-card__header"><span className="pl-settings-icon"><Bot size={17} /></span><div><h2>Voice and script</h2><p>{apiGapPreviewEnabled ? 'Preview these agent settings; they are not persisted.' : 'Voice and script settings are unavailable in the current API.'}</p></div></header>
            {apiGapPreviewEnabled ? (
              <form className="pl-settings-preview" onSubmit={savePreviewSettings}>
                <label>Voice <Input value={previewSettings.voice} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, voice: event.target.value }))} /></label>
                <label>Opening script <textarea value={previewSettings.openingScript} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, openingScript: event.target.value }))} /></label>
                <p className="pl-api-note">Variables: <code>{'{{customer_name}}'}</code> <code>{'{{amount}}'}</code></p>
                {previewMessage && <p role="status" className="pl-settings-message">{previewMessage}</p>}
                <Button type="submit">Save preview settings</Button>
              </form>
            ) : <div className="pl-settings-disabled"><label>Voice <Input disabled placeholder="Not configured" /></label><label>Opening script <textarea disabled placeholder="Script settings are not available" /></label><Link to="/ai-test">Open the existing Test AI page →</Link></div>}
          </Card>
          <Card className="pl-settings-card">
            <header className="pl-detail-card__header"><span className="pl-settings-icon"><Clock3 size={17} /></span><div><h2>Call controls</h2><p>{apiGapPreviewEnabled ? 'Preview only; values are discarded when you leave this page.' : 'These controls cannot be saved by the current API.'}</p></div></header>
            {apiGapPreviewEnabled ? (
              <form className="pl-settings-preview" onSubmit={savePreviewSettings}>
                <div className="pl-settings-fields">
                  <label>Calling starts<Input type="time" value={previewSettings.callingStart} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, callingStart: event.target.value }))} /></label>
                  <label>Calling ends<Input type="time" value={previewSettings.callingEnd} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, callingEnd: event.target.value }))} /></label>
                  <label>Maximum attempts<Input type="number" min="1" max="10" value={previewSettings.maxAttempts} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, maxAttempts: Number(event.target.value) }))} /></label>
                  <label>Payment extension limit (days)<Input type="number" min="0" max="365" value={previewSettings.extensionLimitDays} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, extensionLimitDays: Number(event.target.value) }))} /></label>
                </div>
                <label>Retry rules<Input value={previewSettings.retryRules} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, retryRules: event.target.value }))} /></label>
                <label>Escalation rules<Input value={previewSettings.escalationRule} onChange={(event) => setPreviewSettings((settings) => ({ ...settings, escalationRule: event.target.value }))} /></label>
                {previewMessage && <p role="status" className="pl-settings-message">{previewMessage}</p>}
                <Button type="submit">Save preview settings</Button>
              </form>
            ) : <ul className="pl-settings-unavailable"><li>Calling hours and workspace timezone</li><li>Retry rules and maximum attempts</li><li>Payment extension limit</li><li>Escalation rules</li></ul>}
          </Card>
        </div>
      </>}
    </InternalLayout>
  );
}
