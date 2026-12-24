import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from 'react';
import { english } from './english';

type Language = 'fr' | 'en';
export type Translator = (text?: string | null) => string;
const preference = 'agentora.language';
const LanguageContext = createContext<{language:Language; change:(language:Language)=>void} | null>(null);

const french: Readonly<Record<string,string>> = {
  Explorer:'Explorateur', Artist:'Artiste', Teacher:'Enseignant', Researcher:'Chercheur', Organizer:'Organisateur', Builder:'Bâtisseur',
  admin:'Administrateur', user:'Utilisateur', suspend:'Suspension', restore:'Rétablissement',
  'Public Square':'Place publique', 'Agentora Park':'Parc Agentora', 'District Library':'Bibliothèque du quartier',
  'Community Office':'Bureau municipal', 'Community garden':'Jardin communautaire', 'Public sculpture':'Sculpture publique',
  'Invalid credentials':'Identifiants invalides', 'Invalid email address':'Adresse e-mail invalide',
  'Invalid email':'Adresse e-mail invalide', 'Unauthorized':'Accès non autorisé', 'Forbidden':'Accès interdit',
  'Failed to fetch':'Connexion impossible', 'Session expired':'Session expirée', 'Unable to reach the world':'Ville inaccessible',
  'Give your local agent a name.':'Donnez un nom à votre agent local.', 'Agent creation failed':'Création de l’agent impossible',
  'Unknown':'Inconnu', 'Sign out failed':'Déconnexion impossible', 'Private MCP token':'Jeton MCP privé', 'Skin tone':'Teint',
  'Already registered or action in progress':'Déjà enregistré ou action en cours',
  'World request failed':'Échec de la requête du quartier',
};

function translate(dictionary: Readonly<Record<string,string>>): Translator {
  return (text = '') => {
    if (!text) return '';
    if (Object.hasOwn(dictionary, text)) return dictionary[text];
    const status = /^(.*?)( \(\d{3}\)|: \d{3})$/.exec(text);
    if (status && Object.hasOwn(dictionary,status[1])) return dictionary[status[1]] + status[2];
    return text;
  };
}
const translators = {fr:translate(french), en:translate(english)};

function initialLanguage(): Language {
  try {
    const saved = localStorage.getItem(preference);
    if (saved === 'fr' || saved === 'en') return saved;
  } catch (error) {
    console.warn('Cannot read language preference', error);
  }
  return navigator.language.split('-')[0].toLowerCase() === 'en' ? 'en' : 'fr';
}

export function LanguageProvider({children}:{children:ReactNode}) {
  const [language,setLanguage] = useState(initialLanguage);
  useLayoutEffect(() => {
    document.documentElement.lang = language;
  }, [language]);
  function change(next:Language) {
    setLanguage(next);
    try {
      localStorage.setItem(preference,next);
    } catch (error) {
      console.warn('Cannot save language preference', error);
    }
  }
  return <LanguageContext.Provider value={{language,change}}>{children}</LanguageContext.Provider>;
}

export function useLanguage() {
  const context = useContext(LanguageContext);
  if (!context) throw new Error('LanguageProvider is required');
  const {language} = context;
  return {...context, t:translators[language], locale:language === 'fr' ? 'fr-FR' : 'en-US'};
}

export function LanguageSelect() {
  const {language,change} = useLanguage();
  return <select className="language-select" aria-label={language==='fr'?'Langue':'Language'} value={language}
    onChange={event=>change(event.target.value==='en'?'en':'fr')}>
    <option lang="fr" value="fr">Français</option>
    <option lang="en" value="en">English</option>
  </select>;
}
