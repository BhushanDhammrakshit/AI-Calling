import { FormEvent, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import InternalLayout from '../components/InternalLayout';
import { apiRequest } from '../lib/api';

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
  const [form, setForm] = useState<Profile>({
    businessName: '',
    businessType: '',
    country: '',
    preferredLanguage: 'English',
    sttLanguageCode: 'auto',
    ownerName: '',
    ownerEmail: '',
    ownerMobile: '',
  });
  const [message, setMessage] = useState('');

  const profileQuery = useQuery({
    queryKey: ['business-profile'],
    queryFn: () => apiRequest<Profile>('/profile'),
  });

  useEffect(() => {
    if (profileQuery.data) setForm(profileQuery.data);
  }, [profileQuery.data]);

  const saveProfile = useMutation({
    mutationFn: () => apiRequest<Profile>('/profile', {
      method: 'PUT',
      body: JSON.stringify(form),
    }),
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
    setForm((current) => ({ ...current, [field]: value }));
  }

  return (
    <InternalLayout
      active="profile"
      eyebrow="Workspace settings"
      title="Business profile"
      description="PromiseLine uses these details to identify your business during AI calls."
    >

        {profileQuery.isLoading && <p className="mt-6 text-sm text-slate-500">Loading business profile...</p>}
        {profileQuery.error && <p role="alert" className="mt-6 text-sm text-red-700">{profileQuery.error.message}</p>}
        {!profileQuery.isLoading && !profileQuery.error && (
          <form onSubmit={submit} className="mt-6 max-w-4xl rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <h2 className="font-semibold text-slate-900">Business details</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">Business name <span className="text-red-600">*</span>
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" required maxLength={200} value={form.businessName} onChange={(event) => update('businessName', event.target.value)} />
              </label>
              <label className="text-sm font-medium text-slate-700">Business type <span className="text-red-600">*</span>
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" required maxLength={100} value={form.businessType} onChange={(event) => update('businessType', event.target.value)} />
              </label>
              <label className="text-sm font-medium text-slate-700">Country <span className="text-red-600">*</span>
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" required maxLength={100} value={form.country} onChange={(event) => update('country', event.target.value)} />
              </label>
              <label className="text-sm font-medium text-slate-700">Preferred language <span className="text-red-600">*</span>
                <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" required value={form.preferredLanguage} onChange={(event) => update('preferredLanguage', event.target.value)}>
                  {languages.map((language) => <option key={language}>{language}</option>)}
                </select>
              </label>
              <label className="text-sm font-medium text-slate-700">Speech recognition language <span className="text-red-600">*</span>
                <select className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2" required value={form.sttLanguageCode} onChange={(event) => update('sttLanguageCode', event.target.value)}>
                  <option value="auto">Auto-detect mixed languages</option>
                  <option value="mr-IN">Marathi</option>
                  <option value="hi-IN">Hindi</option>
                  <option value="en-IN">English</option>
                </select>
              </label>
            </div>

            <h2 className="mt-8 font-semibold text-slate-900">Owner details</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="text-sm font-medium text-slate-700">Owner name <span className="text-red-600">*</span>
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" required maxLength={100} value={form.ownerName} onChange={(event) => update('ownerName', event.target.value)} />
              </label>
              <label className="text-sm font-medium text-slate-700">Owner email <span className="text-red-600">*</span>
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" required type="email" maxLength={254} value={form.ownerEmail} onChange={(event) => update('ownerEmail', event.target.value)} />
              </label>
              <label className="text-sm font-medium text-slate-700">Owner mobile <span className="text-red-600">*</span>
                <input className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" required type="tel" maxLength={32} value={form.ownerMobile} onChange={(event) => update('ownerMobile', event.target.value)} />
              </label>
            </div>

            {message && <p role="status" className={`mt-4 text-sm ${message.includes('saved') ? 'text-emerald-700' : 'text-red-700'}`}>{message}</p>}
            <button className="internal-primary-button mt-6 disabled:opacity-60" type="submit" disabled={saveProfile.isPending}>
              {saveProfile.isPending ? 'Saving...' : 'Save business profile'}
            </button>
          </form>
        )}
    </InternalLayout>
  );
}
