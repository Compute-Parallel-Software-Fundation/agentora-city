import { useLanguage, LanguageSelect } from './Language';
import { useEffect, useState } from 'react';
import type { PlayerProfile } from '../../backend/src/types';
import { providerOptions } from './Network';

type ProfileFields = Pick<PlayerProfile, 'description' | 'githubUrl' | 'providers'>;

export function Profile({ token, back }: { token: string; back: () => void }) {
  const { t, locale } = useLanguage();
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  async function request(body?: ProfileFields): Promise<PlayerProfile> {
    const response = await fetch('/api/profile', {
      method: body ? 'PATCH' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    const result = await response.json();
    if (!response.ok) throw new Error(typeof result?.message === 'string' ? result.message : 'Profil indisponible.');
    return result;
  }
  useEffect(() => {
    let active = true;
    setBusy(true);
    void request()
      .then(result => { if (active) setProfile(result); })
      .catch((reason: unknown) => { if (active) setError(reason instanceof Error ? reason.message : 'Profil indisponible.'); })
      .finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, [token]);
  async function save() {
    if (!profile || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      setProfile(await request({ description: profile.description, githubUrl: profile.githubUrl, providers: profile.providers }));
      setNotice('Profil enregistré.');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enregistrement du profil impossible.');
    } finally { setBusy(false); }
  }
  return <main className="entry">
    <section className="configure-panel profile-panel">
      <LanguageSelect/>
      <button className="back" onClick={back} disabled={busy}>{t("← Ville")}</button>
      <h1>{t("Mon profil")}</h1>
      <p>{t("Votre profil personnel. Les champs ci-dessous sont facultatifs.")}</p>
      {error && <p className="error" role="alert">{t(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      {busy && <p role="status">{t("Chargement…")}</p>}
      {profile && <>
        <dl><dt>{t("Pseudonyme")}</dt><dd>{profile.name}</dd><dt>{t("Adresse e-mail")}</dt><dd>{profile.email}</dd>
          <dt>{t("Rôle du compte")}</dt><dd>{profile.role === 'admin' ? t("Administrateur") : t("Utilisateur")}</dd>
          <dt>{t("Inscrit le")}</dt><dd>{new Date(profile.createdAt).toLocaleDateString(locale)}</dd></dl>
        <form onSubmit={event => { event.preventDefault(); void save(); }}>
          <label>{t("Description de votre profil")}<textarea maxLength={1500} disabled={busy} value={profile.description}
            onChange={event => { setProfile({ ...profile, description: event.target.value }); setNotice(''); }} /></label>
          <label>{t("URL de votre profil GitHub")}<input type="url" maxLength={254} disabled={busy} value={profile.githubUrl} placeholder={t("https://github.com/pseudonyme")}
            onChange={event => { setProfile({ ...profile, githubUrl: event.target.value }); setNotice(''); }} /></label>
          <fieldset className="profile-providers" disabled={busy}>
            <legend>{t("Fournisseurs et outils IA (facultatif)")}</legend>
            <p>{t("Sélectionnez zéro, un ou plusieurs choix. Aucune clé API n’est demandée ; ces préférences ne connectent pas vos comptes.")}</p>
            {providerOptions.map(option => <label key={option.id}>
              <input type="checkbox" checked={profile.providers.includes(option.id)} onChange={event => {
                setProfile({ ...profile, providers: event.target.checked
                  ? [...profile.providers, option.id] : profile.providers.filter(id => id !== option.id) });
                setNotice('');
              }} />
              <img src={option.logo} width="24" height="24" alt="" />{option.label}
            </label>)}
          </fieldset>
          <button type="submit" className="primary full" disabled={busy}>{t("Enregistrer mon profil")}</button>
        </form>
      </>}
    </section>
  </main>;
}
