import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Building2, UserRound } from 'lucide-react';
import InternalLayout from '../components/InternalLayout';
import { Button, Card, Input, Select, Skeleton } from '../components/InternalUi';
import { apiRequest } from '../lib/api';
import { apiGapPreviewEnabled } from '../lib/api-gap-preview';

interface Profile {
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

export default function ProfilePage() {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<Profile | null>(null);
  const [message, setMessage] = useState('');
  const [spokenBusinessName, setSpokenBusinessName] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const profileQuery = useQuery({
    queryKey: ['business-profile'],
    queryFn: () => apiRequest<Profile>('/profile'),
  });

  useEffect(() => {
    if (profileQuery.data) setForm(profileQuery.data);
  }, [profileQuery.data]);

  const saveProfile = useMutation({
    mutationFn: () => apiRequest<Profile>('/profile', { method: 'PUT', body: JSON.stringify(form) }),
    onSuccess: async (profile) => {
      setForm(profile);
      setMessage('Business profile saved.');
      await queryClient.invalidateQueries({ queryKey: ['business-profile'] });
    },
  });

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage('');
    try {
      await saveProfile.mutateAsync();
    } catch (caught) {
      setMessage(caught instanceof Error ? caught.message : 'Unable to save business profile');
    }
  }

  function update(field: keyof Profile, value: string) {
    setForm((current) => current ? { ...current, [field]: value } : current);
  }

  return (
    <InternalLayout active="profile" eyebrow="Configure" title="Business profile" description="Keep your workspace and owner contact details current.">
      <div className="pl-api-callout"><Building2 size={17} /><p><strong>{apiGapPreviewEnabled ? 'Development preview mode is enabled.' : 'Profile settings use the existing workspace endpoint.'}</strong> {apiGapPreviewEnabled ? 'Spoken name and timezone are synthetic preview values and are not saved to tenant data.' : 'Spoken business name and workspace timezone are not stored by the current API.'}</p></div>
      {profileQuery.isLoading && <div className="pl-settings-loading"><Skeleton /><Skeleton /><Skeleton /></div>}
      {profileQuery.error && <div className="pl-error-banner" role="alert"><span>{profileQuery.error.message}</span><button type="button" onClick={() => void profileQuery.refetch()}>Try again</button></div>}
      {form && <form className="pl-profile-form" onSubmit={(event) => void submit(event)}>
        <Card className="pl-settings-card">
          <header className="pl-detail-card__header"><span className="pl-settings-icon"><Building2 size={17} /></span><div><h2>Business details</h2><p>These details identify your workspace in PromiseLine.</p></div></header>
          <div className="pl-settings-fields pl-profile-fields">
            <label>Business name<Input required maxLength={200} value={form.businessName} onChange={(event) => update('businessName', event.target.value)} /></label>
            <label>Business type<Input required maxLength={100} value={form.businessType} onChange={(event) => update('businessType', event.target.value)} /></label>
            <label>Country<Input required maxLength={100} value={form.country} onChange={(event) => update('country', event.target.value)} /></label>
            <label>Preferred language<Select required value={form.preferredLanguage} onChange={(event) => update('preferredLanguage', event.target.value)}>{languages.map((language) => <option key={language}>{language}</option>)}</Select></label>
            <label>Speech recognition language<Select required value={form.sttLanguageCode} onChange={(event) => update('sttLanguageCode', event.target.value)}><option value="auto">Auto-detect mixed languages</option><option value="mr-IN">Marathi</option><option value="hi-IN">Hindi</option><option value="en-IN">English</option></Select></label>
            <label>Spoken business name <Input disabled={!apiGapPreviewEnabled} value={spokenBusinessName} onChange={(event) => setSpokenBusinessName(event.target.value)} placeholder={apiGapPreviewEnabled ? 'Name spoken by the AI' : 'Not supported by the current API'} /></label>
            <label>Workspace timezone <Select disabled={!apiGapPreviewEnabled} value={timezone} onChange={(event) => setTimezone(event.target.value)}><option value="Asia/Kolkata">Asia/Kolkata</option><option value="Asia/Dubai">Asia/Dubai</option><option value="UTC">UTC</option></Select></label>
          </div>
        </Card>
        <Card className="pl-settings-card">
          <header className="pl-detail-card__header"><span className="pl-settings-icon"><UserRound size={17} /></span><div><h2>Owner details</h2><p>Primary contact for this workspace.</p></div></header>
          <div className="pl-settings-fields pl-profile-fields">
            <label>Owner name<Input required maxLength={100} value={form.ownerName} onChange={(event) => update('ownerName', event.target.value)} /></label>
            <label>Owner email<Input required type="email" maxLength={254} value={form.ownerEmail} onChange={(event) => update('ownerEmail', event.target.value)} /></label>
            <label>Owner mobile<Input required type="tel" maxLength={32} value={form.ownerMobile} onChange={(event) => update('ownerMobile', event.target.value)} /></label>
          </div>
        </Card>
        {message && <p className={`pl-settings-message${saveProfile.isError ? ' is-error' : ''}`} role="status">{message}</p>}
        {saveProfile.error && <p className="pl-form-error" role="alert">{saveProfile.error.message}</p>}
        <footer className="pl-settings-footer"><Button type="submit" disabled={saveProfile.isPending}>{saveProfile.isPending ? 'Saving…' : 'Save business profile'}</Button></footer>
      </form>}
    </InternalLayout>
  );
}
