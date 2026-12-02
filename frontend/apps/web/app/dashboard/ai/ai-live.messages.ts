import { defineMessages } from "../../../lib/i18n/messages";
import type { ModelName } from "./ai-charts";

type PerModel = Record<ModelName, string>;
type Steps = Record<ModelName, [string, string, string, string, string]>;

export const aiLiveMessages = defineMessages({
  en: {
    colon: ": ",
    title: "AI live demo",
    eyebrow: "Public demo · no account needed",
    subtitle:
      "Three models read a driver's heart, movement and face from recorded drives, and decide second by second whether it is an emergency.",
    shared:
      "One drive plays for everyone watching: Play and Stop apply to all.",
    home: "Mediane home",
    theme: { toLight: "Light mode", toDark: "Dark mode" },
    monitor: {
      label: "Driver monitor",
      readsFrom: "reads",
      probability: "probability",
      thresholdShort: "threshold",
      ok: "below threshold",
      progress: "Drive progress",
      eventBand: "event in the recording",
      noDrive: "No drive playing",
    },
    models_section: {
      title: "How each model decides",
      hint: "probability against the model's own threshold",
    },
    about: {
      title: "About this demo",
      hint: "Recordings, model files and where detections go",
    },
    connection: {
      connecting: "Connecting…",
      live: "Live",
      retrying: "Reconnecting…",
      disabled: "Not enabled",
      unconfigured: "Not configured",
    },
    unconfiguredTitle: "The AI demo is not configured for this site",
    unconfiguredBody:
      "Set NEXT_PUBLIC_AI_DASHBOARD_WS_URL to the AI service's WebSocket address (wss://…/ws) and rebuild the site.",
    disabledTitle: "The AI demo is not enabled on the server",
    disabledBody:
      "Set AI_DASHBOARD_TICKET_SECRET on the API and MEDIANE_AI_TICKET_SECRET on the AI service, then redeploy.",
    scenario: "Scenario",
    play: "Play",
    playAll: "Play all scenarios",
    stop: "Stop",
    drivingTime: "Driving time",
    scenarioOf: (index: number, total: number) =>
      `scenario ${index} of ${total}`,
    simulated: "SIMULATED",
    sources: "Sources",
    modelFiles: "Model files",
    gateway: {
      title: "Driver delivery",
      local: "Local mode: delivery to a driver is not configured.",
      connected: "Connected to the Mediane API with a demo unit",
      unavailable: "Delivery unavailable",
      delivery: (sent: number, pending: number, refused: number) =>
        `${sent} detection(s) sent · ${pending} pending · ${refused} refused`,
      note: "Detections are recorded in the driver's history without triggering an emergency.",
      waiting: "Checking the connection…",
    },
    finalDecision: "Final decision",
    confidence: "Confidence",
    inRecording: "In the recording now",
    states: {
      Waiting: "WAITING",
      Normal: "NORMAL",
      Cardiac: "CARDIAC EMERGENCY",
      Seizure: "SEIZURE",
      Stroke: "STROKE",
    } as Record<string, string>,
    whyWaiting: "Choose a scenario and press Play.",
    whyNone:
      "No model is in alarm. Confidence = 1 − the highest model probability.",
    whyBy: (model: string, candidates: string) =>
      `Decided by the ${model} model. Models in alarm: ${candidates} (highest probability wins).`,
    truth: {
      idle: "–",
      normal: "normal driving",
      after: "after the event",
      event: (text: string) => `EVENT: ${text}`,
    },
    log: {
      title: "Event log",
      empty: "No state change yet.",
      scenario: "Scenario",
      noModel: "no model in alarm",
      byModel: (model: string, p: string) => `${model} model, P ${p}`,
      end: "End of scenario",
      all: "All scenarios done",
    },
    result: {
      stayedNormal: "stayed Normal the whole time",
      falseAlarms: (list: string) => `false alarm(s): ${list}`,
      at: (model: string, time: string) => `${model} at ${time}`,
      missed: "MISSED",
      before: (time: string, seconds: string) =>
        `in alarm since ${time}, BEFORE the event start (${seconds} s)`,
      detected: (time: string, seconds: string) =>
        `detected at ${time} (+${seconds} s after the event start)`,
      expected: (model: string, detection: string, other: string) =>
        `expected ${model}: ${detection}${other ? `; other alarms: ${other}` : ""}`,
    },
    pipeline: "Processing steps per model",
    inFeatures: "in features",
    steps: {
      Cardiac: [
        "Sensors",
        "Filters + beat detection",
        "85 features",
        "5 LightGBM averaged",
        "Decision",
      ],
      Seizure: [
        "Sensors",
        "Gravity removal + FFT",
        "8 features + 15 s history",
        "HistGradientBoosting (+ type)",
        "Decision",
      ],
      Stroke: [
        "Sensors",
        "Face alignment",
        "37 face + 26 voice",
        "2 logistic regressions",
        "Decision",
      ],
    } as Steps,
    models: {
      Cardiac: "Cardiac",
      Seizure: "Seizure",
      Stroke: "Stroke",
    } as PerModel,
    signals: {
      title: "Live sensors",
      rate: "ECG + PPG 250 Hz, accelerometer 25 Hz, sent every 200 ms",
      ecg: "ECG, steering wheel",
      ppg: "PPG pulse, steering wheel",
      acc: "Accelerometer, seat",
      last10: "last 10 s",
      last30: "last 30 s, milli-g",
      face: "Face points, camera",
      clip: (clip: string) => `clip ${clip}`,
      noClip: "no camera clip yet",
      betweenClips: "between two clips",
    },
    features: {
      title: "Features",
      hint: "Key measurements used by each model. Explore the latest values and how they change over time.",
      showAll: "Show all features",
      selected: (shown: number, total: number) =>
        `${shown} key · ${total} total`,
      inspect: (model: string) => `Explore ${model.toLowerCase()} features`,
      trend: "Trend",
      trendHint:
        "Trends show up to 30 recent readings, independently scaled for each feature.",
      noTrend: "A trend appears after two readings.",
      noReadings: "No measurements yet",
      ready: (count: number, total: number) =>
        `${count} of ${total} models have results`,
      waitingFirst: "Waiting for the first computation…",
      computedAt: (time: string) => `computed at ${time}`,
      pace: {
        Cardiac: "every 10 s, last 60 s of ECG + PPG",
        Seizure: "every 5 s, last 5 s of movement + heart rate",
        Stroke: "once per face + voice clip",
      } as PerModel,
      hrSource: (source: string) => `Heart rate from: ${source}`,
      clipNote: (clip: string, voice: string | null) =>
        `Clip ${clip}${voice ? `, voice ${voice}` : ", no voice"}. Distances in eye-distance units.`,
      up: "rising sharply",
      down: "falling sharply",
    },
    detection: {
      title: "Detection",
      hint: "each model against its threshold",
      waiting: "waiting",
      alarm: "ALARM",
      rule: "Rule",
      waitingFor: (text: string) => `waiting: ${text}`,
      firstAnswer: {
        Cardiac: "first answer at 1:00 (needs 60 s of signal)",
        Seizure: "first answer at 0:05",
        Stroke: "first answer at the end of the first clip",
      } as PerModel,
      lastRun: (time: string, threshold: string) =>
        `last run at ${time}, threshold ${threshold}`,
      seizureType: (type: string, p: string, blocks: string) =>
        `Seizure type: ${type} (${p}, ${blocks} blocks)`,
      stroke: (face: string, voice: string | null) =>
        `face ${face}${voice === null ? " (no voice)" : ` · voice ${voice}`}`,
      cardiacHigh: (threshold: string) =>
        `(one window ≥ ${threshold} also fires)`,
      threshold: "threshold",
      oneWindow: "one window above 0.5",
      chart: "Probability over the drive",
      event: "event in the recording",
      decision: "decision",
      tooltipDecision: "Decision",
    },
    drawer: {
      title: "All features",
      intro: (count: number, time: string) =>
        `${count} model inputs · last computed at ${time}. Compare the current and previous computation.`,
      model: "Choose a model",
      search: "Search by feature name or ID…",
      clearSearch: "Clear search",
      keyOnly: "Key features only",
      keyFeature: "Key feature",
      showing: (shown: number, total: number) =>
        `${shown} of ${total} features`,
      noMatches: "No matching features",
      trySearch: "Try another name or clear your filters.",
      resetFilters: "Reset filters",
      rawNote:
        "Values are model inputs, rounded for readability. Cards may use converted units.",
      feature: "Feature",
      now: "Now",
      previous: "Previous",
      none: "No computation yet for this model.",
    },
    stopped: "Stopped.",
    serverError: "AI service error",
  },
  fr: {
    colon: " : ",
    title: "Démo IA en direct",
    eyebrow: "Démo publique · sans compte",
    subtitle:
      "Trois modèles lisent le cœur, les mouvements et le visage d’un conducteur sur des trajets enregistrés, et décident seconde par seconde s’il s’agit d’une urgence.",
    shared:
      "Un même trajet pour tous les spectateurs : Lecture et Arrêt s’appliquent à tous.",
    home: "Accueil Mediane",
    theme: { toLight: "Mode clair", toDark: "Mode sombre" },
    monitor: {
      label: "Moniteur du conducteur",
      readsFrom: "lit",
      probability: "probabilité",
      thresholdShort: "seuil",
      ok: "sous le seuil",
      progress: "Avancement du trajet",
      eventBand: "événement dans l’enregistrement",
      noDrive: "Aucun trajet en cours",
    },
    models_section: {
      title: "Comment chaque modèle décide",
      hint: "probabilité face au seuil propre au modèle",
    },
    about: {
      title: "À propos de cette démo",
      hint: "Enregistrements, fichiers des modèles et destination des détections",
    },
    connection: {
      connecting: "Connexion…",
      live: "En direct",
      retrying: "Reconnexion…",
      disabled: "Non activée",
      unconfigured: "Non configurée",
    },
    unconfiguredTitle: "La démo IA n’est pas configurée pour ce site",
    unconfiguredBody:
      "Renseignez NEXT_PUBLIC_AI_DASHBOARD_WS_URL avec l’adresse WebSocket du service IA (wss://…/ws), puis reconstruisez le site.",
    disabledTitle: "La démo IA n’est pas activée sur le serveur",
    disabledBody:
      "Renseignez AI_DASHBOARD_TICKET_SECRET sur l’API et MEDIANE_AI_TICKET_SECRET sur le service IA, puis redéployez.",
    scenario: "Scénario",
    play: "Lecture",
    playAll: "Tous les scénarios",
    stop: "Arrêt",
    drivingTime: "Temps de conduite",
    scenarioOf: (index: number, total: number) =>
      `scénario ${index} sur ${total}`,
    simulated: "SIMULÉ",
    sources: "Sources",
    modelFiles: "Fichiers des modèles",
    gateway: {
      title: "Envoi au conducteur",
      local: "Mode local : l’envoi vers un conducteur n’est pas configuré.",
      connected: "Connecté à l’API Mediane avec un boîtier de démonstration",
      unavailable: "Envoi indisponible",
      delivery: (sent: number, pending: number, refused: number) =>
        `${sent} détection(s) envoyée(s) · ${pending} en attente · ${refused} refusée(s)`,
      note: "Les détections sont enregistrées dans l’historique du conducteur sans déclencher d’urgence.",
      waiting: "Vérification de la connexion…",
    },
    finalDecision: "Décision finale",
    confidence: "Confiance",
    inRecording: "Dans l’enregistrement",
    states: {
      Waiting: "EN ATTENTE",
      Normal: "NORMAL",
      Cardiac: "URGENCE CARDIAQUE",
      Seizure: "CRISE D’ÉPILEPSIE",
      Stroke: "AVC",
    },
    whyWaiting: "Choisissez un scénario puis appuyez sur Lecture.",
    whyNone:
      "Aucun modèle en alarme. Confiance = 1 − la probabilité la plus haute.",
    whyBy: (model: string, candidates: string) =>
      `Décidé par le modèle ${model}. Modèles en alarme : ${candidates} (la probabilité la plus haute l’emporte).`,
    truth: {
      idle: "–",
      normal: "conduite normale",
      after: "après l’événement",
      event: (text: string) => `ÉVÉNEMENT : ${text}`,
    },
    log: {
      title: "Journal des événements",
      empty: "Aucun changement d’état pour l’instant.",
      scenario: "Scénario",
      noModel: "aucun modèle en alarme",
      byModel: (model: string, p: string) => `modèle ${model}, P ${p}`,
      end: "Fin du scénario",
      all: "Tous les scénarios terminés",
    },
    result: {
      stayedNormal: "resté Normal du début à la fin",
      falseAlarms: (list: string) => `fausse(s) alarme(s) : ${list}`,
      at: (model: string, time: string) => `${model} à ${time}`,
      missed: "MANQUÉ",
      before: (time: string, seconds: string) =>
        `en alarme depuis ${time}, AVANT le début de l’événement (${seconds} s)`,
      detected: (time: string, seconds: string) =>
        `détecté à ${time} (+${seconds} s après le début de l’événement)`,
      expected: (model: string, detection: string, other: string) =>
        `attendu ${model} : ${detection}${other ? ` ; autres alarmes : ${other}` : ""}`,
    },
    pipeline: "Étapes de traitement par modèle",
    inFeatures: "dans les features",
    steps: {
      Cardiac: [
        "Capteurs",
        "Filtres + détection des battements",
        "85 features",
        "5 LightGBM moyennés",
        "Décision",
      ],
      Seizure: [
        "Capteurs",
        "Retrait de la gravité + FFT",
        "8 features + 15 s d’historique",
        "HistGradientBoosting (+ type)",
        "Décision",
      ],
      Stroke: [
        "Capteurs",
        "Alignement du visage",
        "37 visage + 26 voix",
        "2 régressions logistiques",
        "Décision",
      ],
    },
    models: { Cardiac: "Cardiaque", Seizure: "Épilepsie", Stroke: "AVC" },
    signals: {
      title: "Capteurs en direct",
      rate: "ECG + PPG 250 Hz, accéléromètre 25 Hz, envoyés toutes les 200 ms",
      ecg: "ECG, volant",
      ppg: "Pouls PPG, volant",
      acc: "Accéléromètre, siège",
      last10: "10 dernières s",
      last30: "30 dernières s, milli-g",
      face: "Points du visage, caméra",
      clip: (clip: string) => `clip ${clip}`,
      noClip: "pas encore de clip caméra",
      betweenClips: "entre deux clips",
    },
    features: {
      title: "Features",
      hint: "Les mesures clés utilisées par chaque modèle. Explorez les dernières valeurs et leur évolution.",
      showAll: "Toutes les features",
      selected: (shown: number, total: number) =>
        `${shown} clés · ${total} au total`,
      inspect: (model: string) => `Explorer les features — ${model}`,
      trend: "Tendance",
      trendHint:
        "Les tendances affichent jusqu’à 30 mesures récentes, avec une échelle propre à chaque feature.",
      noTrend: "La tendance apparaît après deux mesures.",
      noReadings: "Aucune mesure pour l’instant",
      ready: (count: number, total: number) =>
        `${count} modèles sur ${total} ont des résultats`,
      waitingFirst: "En attente du premier calcul…",
      computedAt: (time: string) => `calculées à ${time}`,
      pace: {
        Cardiac: "toutes les 10 s, 60 dernières s d’ECG + PPG",
        Seizure:
          "toutes les 5 s, 5 dernières s de mouvement + fréquence cardiaque",
        Stroke: "une fois par clip visage + voix",
      },
      hrSource: (source: string) => `Fréquence cardiaque issue de : ${source}`,
      clipNote: (clip: string, voice: string | null) =>
        `Clip ${clip}${voice ? `, voix ${voice}` : ", sans voix"}. Distances en unités d’écart entre les yeux.`,
      up: "forte hausse",
      down: "forte baisse",
    },
    detection: {
      title: "Détection",
      hint: "chaque modèle face à son seuil",
      waiting: "en attente",
      alarm: "ALARME",
      rule: "Règle",
      waitingFor: (text: string) => `en attente : ${text}`,
      firstAnswer: {
        Cardiac: "première réponse à 1:00 (60 s de signal nécessaires)",
        Seizure: "première réponse à 0:05",
        Stroke: "première réponse à la fin du premier clip",
      },
      lastRun: (time: string, threshold: string) =>
        `dernier calcul à ${time}, seuil ${threshold}`,
      seizureType: (type: string, p: string, blocks: string) =>
        `Type de crise : ${type} (${p}, ${blocks} blocs)`,
      stroke: (face: string, voice: string | null) =>
        `visage ${face}${voice === null ? " (sans voix)" : ` · voix ${voice}`}`,
      cardiacHigh: (threshold: string) =>
        `(une fenêtre ≥ ${threshold} déclenche aussi)`,
      threshold: "seuil",
      oneWindow: "une fenêtre au-dessus de 0,5",
      chart: "Probabilité au fil du trajet",
      event: "événement dans l’enregistrement",
      decision: "décision",
      tooltipDecision: "Décision",
    },
    drawer: {
      title: "Toutes les features",
      intro: (count: number, time: string) =>
        `${count} entrées du modèle · dernier calcul à ${time}. Comparez les valeurs actuelles et précédentes.`,
      model: "Choisir un modèle",
      search: "Rechercher par nom ou identifiant…",
      clearSearch: "Effacer la recherche",
      keyOnly: "Features clés uniquement",
      keyFeature: "Feature clé",
      showing: (shown: number, total: number) =>
        `${shown} features sur ${total}`,
      noMatches: "Aucune feature correspondante",
      trySearch: "Essayez un autre nom ou effacez les filtres.",
      resetFilters: "Réinitialiser les filtres",
      rawNote:
        "Les valeurs sont les entrées du modèle, arrondies pour la lisibilité. Les cartes peuvent convertir les unités.",
      feature: "Feature",
      now: "Actuelle",
      previous: "Précédente",
      none: "Aucun calcul pour ce modèle pour l’instant.",
    },
    stopped: "Arrêté.",
    serverError: "Erreur du service IA",
  },
});
