// Langues du launcher. Pour en ajouter une : un fichier dans src/locales, une ligne ici, un drapeau dans ui/flags.js.
const LANGUAGES = {
  en: { minecraft: 'en_us', strings: require('../locales/en.json') },
  fr: { minecraft: 'fr_fr', strings: require('../locales/fr.json') },
  es: { minecraft: 'es_es', strings: require('../locales/es.json') },
  de: { minecraft: 'de_de', strings: require('../locales/de.json') },
  it: { minecraft: 'it_it', strings: require('../locales/it.json') },
};
const DEFAULT_LANGUAGE = 'en';

// Erreur montrée au joueur : la phrase est choisie par l'interface, dans sa langue.
class UserError extends Error {
  constructor(key, detail = '') {
    super(detail ? `${key} : ${detail}` : key);
    this.key = key;
    this.detail = String(detail);
  }
}

module.exports = { LANGUAGES, DEFAULT_LANGUAGE, UserError };
