export type AppLanguage = 'fr' | 'en';

export const LANGUAGE_STORAGE_KEY = 'orbis_lang_v1';

export function normalizeLanguage(raw: unknown): AppLanguage {
  if (typeof raw === 'string' && raw.trim().toLowerCase().startsWith('en')) {
    return 'en';
  }
  return 'fr';
}

export function loadStoredLanguage(): AppLanguage {
  if (typeof window === 'undefined' || !window.localStorage) return 'fr';
  try {
    return normalizeLanguage(window.localStorage.getItem(LANGUAGE_STORAGE_KEY));
  } catch {
    return 'fr';
  }
}

export function saveStoredLanguage(lang: AppLanguage): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(LANGUAGE_STORAGE_KEY, lang);
  } catch {
    // Ignore storage quota errors
  }
}

const FR_STRINGS = {
  // Navigation & Shells
  'nav.map': 'Carte',
  'nav.telemetry': 'Analyse',
  'nav.satellite': 'Sat',
  'nav.catalog': 'Index',
  'nav.assistant': 'IA',
  'nav.monitoring': 'Veille',
  'nav.lab': 'Studio Géo',
  'tab.telemetry': 'Analyse terrain',
  'tab.satellite': 'Couches satellite',
  'tab.monitoring': 'Veille & AOI',
  'tab.catalog': 'Catalogue d’indices',
  'tab.lab': 'Recherche & Vectoriel',
  'tab.assistant': 'Assistant IA',
  'action.backToMap': 'Retour à la carte',
  'action.resetZone': 'Réinitialiser la zone',
  'action.studio': 'Studio',
  'action.reset': 'Reset',
  'action.signIn': 'Connexion',
  'action.signOut': 'Déconnexion',
  'action.eco': 'Éco',
  'action.offline': 'Hors-ligne',
  'action.retry': 'Réessayer',
  'action.cancel': 'Annuler',
  'action.close': 'Fermer',
  'status.analyzingSatellite': 'Analyse satellitaire en cours...',

  // Telemetry & Geological Refactor
  'telemetry.scoreGuideLabel': 'Lecture du score :',
  'telemetry.scoreGuideDesc':
    '0 = stabilité terrain favorable · 100 = contrainte géologique & hydrique sévère.',
  'telemetry.breakdownTitle': 'Décomposition Géologique & Terrain',
  'telemetry.breakdownSubtitle': 'Pondération multi-facteurs (sol, climat, 64D)',
  'telemetry.pdf': 'PDF',
  'telemetry.pdfReady': 'Prêt',
  'telemetry.exportPdf': 'Exporter Rapport PDF',
  'telemetry.exportPdfReady': 'Rapport PDF prêt',
  'telemetry.save': 'Sauver',
  'telemetry.saveFull': 'Sauvegarder',
  'telemetry.saved': 'Sauvegardé',
  'telemetry.series': 'Séries',
  'telemetry.alert': 'Alerte',
  'telemetry.createAlertAria': 'Créer une alerte terrain',
  'telemetry.savedZonesTitle': 'Zones enregistrées',
  'telemetry.synced': 'Synchronisé',
  'telemetry.waitingZone': "En attente d'une zone sur Terre",
  'telemetry.waitingZoneDesc':
    "Sélectionnez un point sur la carte ou lancez une géolocalisation pour charger l'analyse complète.",
  'telemetry.pickOnMap': 'Choisir sur la carte',
  'telemetry.myGps': 'Ma position GPS',
  'telemetry.locating': 'Localisation...',
  'telemetry.footerTags': 'Géologie & Sols · Climat & Eau · Biodiversité & Aléas',
  'telemetry.openSiteResearch': 'Recherche Web (Cités)',
  'telemetry.openVectorStudio': 'Diagramme Vectoriel',

  // Assistant & History
  'assistant.chat': 'Chat',
  'assistant.agent': 'Agent',
  'assistant.brief': 'Brief',
  'assistant.briefFull': 'Briefing',
  'assistant.history': 'Historique',
  'assistant.historyTitle': 'Historique Cloud Firestore',
  'assistant.historySubtitle': 'Fils IA & zones géologiques enregistrées',
  'assistant.savedChats': 'Conversations IA sauvegardées',
  'assistant.savedZones': 'Zones géologiques sauvegardées',
  'assistant.noChats': 'Aucune conversation enregistrée pour le moment.',
  'assistant.noZones': 'Aucune zone enregistrée pour le moment.',
  'assistant.signInPrompt':
    'Connectez-vous avec Google pour synchroniser vos conversations et zones sur tous vos appareils.',
  'assistant.loadingHistory': 'Chargement de la conversation...',
  'assistant.newThread': 'Nouveau fil',
  'assistant.placeholderChat': 'Poser une question géospatiale...',
  'assistant.placeholderAgent': 'Commande Agent Orbis...',
  'assistant.clearChat': 'Effacer la conversation',
  'assistant.verifiedSources': 'Sources vérifiées',

  // Science Lab: Cited Research + Editable Vector Layers
  'lab.research': 'Recherche',
  'lab.vector': 'Vectoriel',
  'lab.literature': 'Articles',
  'lab.chem': 'Chimie',
  'lab.curator': 'Curateur',
  'research.title': 'Recherche Géoscientifique Web & Citations',
  'research.subtitle': 'Synthèse avec recherche Google en direct et sources vérifiées',
  'research.topicPlaceholder': 'Ex : lithologie, failles actives, aquifères, glissements...',
  'research.run': 'Rechercher',
  'research.running': 'Recherche web...',
  'research.emptyTitle': 'Prêt pour une recherche de site',
  'research.emptyDesc':
    'Synthétise le contexte géologique, les risques naturels et les études récentes autour de la zone active avec des citations web cliquables.',
  'research.summary': 'Synthèse générale',
  'research.geology': 'Contexte géologique & sols',
  'research.hazards': 'Aléas & surveillance',
  'research.keyFindings': 'Points clés',
  'research.citations': 'Citations vérifiées',
  'research.queries': 'Requêtes exécutées',

  'vector.title': 'Studio Diagramme Vectoriel Géologique',
  'vector.subtitle': 'Calques SVG éditables · Coupe géophysique de la zone',
  'vector.generate': 'Générer coupe',
  'vector.regenerate': 'Régénérer',
  'vector.exportSvg': 'Exporter .SVG',
  'vector.layers': 'Calques vectoriels',
  'vector.labels': 'Textes du calque actif',
  'vector.color': 'Teinte',
  'vector.visible': 'Visible',
  'vector.hidden': 'Masqué',
  'vector.moveUp': 'Monter le calque',
  'vector.moveDown': 'Descendre le calque',
  'vector.emptyTitle': 'Coupe vectorielle prête à générer',
  'vector.emptyDesc':
    'Crée un diagramme géologique multi-calques (topographie, strates, nappe & failles, annotations) entièrement éditable et exportable en SVG.',

  // Quick Search
  'search.placeholder': '31.63, -7.99 · Richat, Atlas, lieu...',
  'search.desktopPlaceholder': 'Rechercher lieu, formation géologique, coordonnées...',
  'search.studyArea': "Zone d'étude (AOI)",
  'search.formations': 'Formations géologiques & sites',
  'search.detectedPlaces': 'Lieux détectés',
  'search.jumpCoords': 'Aller aux coordonnées',
  'search.language': 'Langue',
} as const;

export type I18nKey = keyof typeof FR_STRINGS;

const EN_STRINGS: Record<I18nKey, string> = {
  // Navigation & Shells
  'nav.map': 'Map',
  'nav.telemetry': 'Analyze',
  'nav.satellite': 'Sat',
  'nav.catalog': 'Index',
  'nav.assistant': 'AI',
  'nav.monitoring': 'Watch',
  'nav.lab': 'Geo Studio',
  'tab.telemetry': 'Terrain Analysis',
  'tab.satellite': 'Satellite Layers',
  'tab.monitoring': 'Watch & AOI',
  'tab.catalog': 'Spectral Catalog',
  'tab.lab': 'Research & Vector',
  'tab.assistant': 'AI Assistant',
  'action.backToMap': 'Back to map',
  'action.resetZone': 'Reset zone',
  'action.studio': 'Studio',
  'action.reset': 'Reset',
  'action.signIn': 'Sign in',
  'action.signOut': 'Sign out',
  'action.eco': 'Eco',
  'action.offline': 'Offline',
  'action.retry': 'Retry',
  'action.cancel': 'Cancel',
  'action.close': 'Close',
  'status.analyzingSatellite': 'Satellite analysis running...',

  // Telemetry & Geological Refactor
  'telemetry.scoreGuideLabel': 'Score guide:',
  'telemetry.scoreGuideDesc':
    '0 = favorable terrain stability · 100 = severe geological & moisture stress.',
  'telemetry.breakdownTitle': 'Geological & Terrain Breakdown',
  'telemetry.breakdownSubtitle': 'Multi-factor weighting (soil, climate, 64D drift)',
  'telemetry.pdf': 'PDF',
  'telemetry.pdfReady': 'Ready',
  'telemetry.exportPdf': 'Export PDF Report',
  'telemetry.exportPdfReady': 'PDF Report Ready',
  'telemetry.save': 'Save',
  'telemetry.saveFull': 'Save Zone',
  'telemetry.saved': 'Saved',
  'telemetry.series': 'Series',
  'telemetry.alert': 'Alert',
  'telemetry.createAlertAria': 'Create terrain alert rule',
  'telemetry.savedZonesTitle': 'Saved Zones',
  'telemetry.synced': 'Synced',
  'telemetry.waitingZone': 'Waiting for a location on Earth',
  'telemetry.waitingZoneDesc':
    'Select any point on the map or use GPS positioning to load full planetary telemetry.',
  'telemetry.pickOnMap': 'Pick on map',
  'telemetry.myGps': 'My GPS location',
  'telemetry.locating': 'Locating...',
  'telemetry.footerTags': 'Geology & Soils · Climate & Water · Biodiversity & Hazards',
  'telemetry.openSiteResearch': 'Web Research (Cited)',
  'telemetry.openVectorStudio': 'Vector Layers SVG',

  // Assistant & History
  'assistant.chat': 'Chat',
  'assistant.agent': 'Agent',
  'assistant.brief': 'Brief',
  'assistant.briefFull': 'Briefing',
  'assistant.history': 'History',
  'assistant.historyTitle': 'Firestore Cloud History',
  'assistant.historySubtitle': 'AI threads & saved geological zones',
  'assistant.savedChats': 'Saved AI Conversations',
  'assistant.savedZones': 'Saved Geological Zones',
  'assistant.noChats': 'No saved conversations yet.',
  'assistant.noZones': 'No saved zones yet.',
  'assistant.signInPrompt':
    'Sign in with Google to sync your AI chats and geological zones across devices.',
  'assistant.loadingHistory': 'Loading conversation...',
  'assistant.newThread': 'New thread',
  'assistant.placeholderChat': 'Ask a geospatial or geological question...',
  'assistant.placeholderAgent': 'Command Orbis Agent...',
  'assistant.clearChat': 'Clear conversation',
  'assistant.verifiedSources': 'Verified sources',

  // Science Lab: Cited Research + Editable Vector Layers
  'lab.research': 'Research',
  'lab.vector': 'Vector',
  'lab.literature': 'Papers',
  'lab.chem': 'Chem',
  'lab.curator': 'Curator',
  'research.title': 'Web Site Research & Citations',
  'research.subtitle': 'Live Google Search synthesis with verifiable citations',
  'research.topicPlaceholder': 'e.g., lithology, active faults, aquifers, landslides...',
  'research.run': 'Research',
  'research.running': 'Searching web...',
  'research.emptyTitle': 'Ready for site web research',
  'research.emptyDesc':
    'Synthesizes geological context, natural hazards, and recent studies around the active site with clickable citations.',
  'research.summary': 'Executive Summary',
  'research.geology': 'Geological Setting & Soils',
  'research.hazards': 'Hazards & Monitoring',
  'research.keyFindings': 'Key Findings',
  'research.citations': 'Verified Citations',
  'research.queries': 'Search Queries',

  'vector.title': 'Geological Vector Diagram Studio',
  'vector.subtitle': 'Editable SVG layers · Geophysical cross-section for zone',
  'vector.generate': 'Generate Diagram',
  'vector.regenerate': 'Regenerate',
  'vector.exportSvg': 'Export .SVG',
  'vector.layers': 'Vector Layers',
  'vector.labels': 'Labels on Active Layer',
  'vector.color': 'Tint',
  'vector.visible': 'Visible',
  'vector.hidden': 'Hidden',
  'vector.moveUp': 'Move layer up',
  'vector.moveDown': 'Move layer down',
  'vector.emptyTitle': 'Vector cross-section ready',
  'vector.emptyDesc':
    'Generates a multi-layer geological diagram (topography, strata, water table & faults, callouts) that is fully editable and exportable to SVG.',

  // Quick Search
  'search.placeholder': '31.63, -7.99 · Richat, Atlas, place...',
  'search.desktopPlaceholder': 'Search place, geological formation, coordinates...',
  'search.studyArea': 'Study Area (AOI)',
  'search.formations': 'Geological Formations & Sites',
  'search.detectedPlaces': 'Detected Places',
  'search.jumpCoords': 'Jump to coordinates',
  'search.language': 'Language',
};

export function translate(lang: AppLanguage, key: I18nKey): string {
  if (lang === 'en') {
    return EN_STRINGS[key] ?? FR_STRINGS[key];
  }
  return FR_STRINGS[key] ?? EN_STRINGS[key];
}

export function getDictionaryKeys(): I18nKey[] {
  return Object.keys(FR_STRINGS) as I18nKey[];
}
