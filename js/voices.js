const PREFERENCE_KEY = 'tfwnosub.voiceLanguage';

const LANGUAGE_NAMES = {
    jp: 'Japanese',
    kr: 'Korean',
    cn: 'Chinese',
    en: 'English',
};

export function languageName(language) {
    return LANGUAGE_NAMES[language] ?? language.toUpperCase();
}

/** The preferred language when this video has it, otherwise the first one the game offers. */
export function chooseVoiceLanguage(voices, languages, preferred) {
    if (preferred && Object.hasOwn(voices, preferred)) {
        return preferred;
    }
    return languages.find(language => Object.hasOwn(voices, language)) ?? Object.keys(voices)[0] ?? null;
}

/** All languages across games, in the order the games first offer them. */
export function collectLanguages(games) {
    return [...new Set(games.flatMap(game => game.languages ?? []))];
}

// Storage can be unavailable (private mode, blocked cookies); the choice then lasts for this page only.
let unsavedPreference = null;

export function readPreferredLanguage() {
    try {
        return localStorage.getItem(PREFERENCE_KEY) ?? unsavedPreference;
    } catch {
        return unsavedPreference;
    }
}

export function storePreferredLanguage(language) {
    unsavedPreference = language;
    try {
        localStorage.setItem(PREFERENCE_KEY, language);
    } catch {
        // The in-memory copy above covers this page.
    }
}
