import { defineMessages } from "../../../lib/i18n/messages";

/** Setup steps and administrator actions on a cabin unit. */
export const deviceAdminMessages = defineMessages({
  en: {
    setup: {
      column: "Setup",
      UNASSIGNED: "Not assigned",
      NETWORK_PENDING: "Network to set up",
      CONNECTED: "Car connected",
      hints: {
        UNASSIGNED: "Assign it to a driver to start.",
        NETWORK_PENDING:
          "The driver connects the car from the app (Bluetooth, then WiFi).",
        CONNECTED: "The API received the car's first signed status.",
      },
      section: "Setup",
      step: "Step",
      connectedAt: "Car connected on",
      steps: ["Assigned", "Connected by the driver", "Confirmed by the API"],
    },
    register: {
      open: "Register a unit",
      title: "Register a cabin unit",
      description:
        "Use the serial number printed on the unit. You get its signing secret once, right after.",
      serial: "Serial number",
      serialPlaceholder: "CG-012",
      serialHint: "Two letters and three digits. The dash is added for you.",
      serialInvalid: "Enter two letters and three digits, like CG-012.",
      generateSerial: "Generate",
      checkingSerial: "Checking for an available serial number…",
      serialAvailable: (serial: string) =>
        `${serial} is available. It will be saved when you register.`,
      serialGenerationFailed: "Could not generate a serial number. Try again.",
      label: "Name",
      labelPlaceholder: "e.g. Amira's car",
      cancel: "Cancel",
      submit: "Register",
      submitting: "Registering",
      failed: "The unit could not be registered.",
      done: (serial: string) => `Unit ${serial} registered`,
    },
    secret: {
      title: "Signing secret",
      description: (serial: string) =>
        `Load it into unit ${serial} now. It is shown only once: nobody can read it again, you included.`,
      copy: "Copy",
      copied: "Copied",
      stepsTitle: "Then",
      steps: [
        "Put it in the cabin unit's gateway settings (serial and secret).",
        "Plug the robot car's gateway in over USB and give it its car key: python -m gateway.provision_car --port COM5",
        "Assign the unit to its driver.",
      ],
      dashboardTitle: "AI dashboard",
      dashboardHint: (name: string) =>
        `To send detections to ${name} from the AI dashboard, run this in AI module/dashboard_ai_models and paste the secret when asked. ${name} then appears in its "Envoyer à" list.`,
      stepsAssigned: [
        "Plug the robot car's gateway in over USB and give it its car key: python -m gateway.provision_car --port COM5",
        "The driver signs in to the app and connects the car (Bluetooth, then WiFi).",
      ],
      lost: "Lost it? Issue a new secret: the old one stops working.",
      done: "I saved it",
    },
    assign: {
      action: "Assign to a driver",
      change: "Change driver",
      title: "Assign the unit",
      description: (serial: string) =>
        `The driver then sees unit ${serial} in the app and connects the car. They start with their own history.`,
      search: "Search drivers by name or email",
      loading: "Loading drivers…",
      none: "No driver matches.",
      loadFailed: "Drivers could not be loaded.",
      current: "Current driver",
      hasUnit: (serial: string) => `Has unit ${serial}`,
      notReady: "Account not activated yet",
      cancel: "Cancel",
      submit: "Assign",
      submitting: "Assigning",
      failed: "The unit could not be assigned.",
      done: (name: string) => `Unit assigned to ${name}`,
    },
    actions: {
      section: "Actions",
      unassign: "Unassign",
      unassignTitle: "Unassign this unit?",
      unassignDescription: (name: string) =>
        `${name} stops being monitored by this unit and is told in the app. The unit keeps its secret and can be assigned again.`,
      unassigned: "Unit unassigned",
      rotate: "New secret",
      rotateTitle: "Issue a new signing secret?",
      rotateDescription:
        "The current secret stops working at once. The unit and the car stay offline until you load the new one and provision the car again.",
      revoke: "Revoke",
      revokeTitle: "Revoke this unit for good?",
      revokeDescription:
        "For a lost or replaced unit. It can never reach the API again and its driver is unassigned. This cannot be undone.",
      revoked: "Unit revoked",
      failed: "The action failed.",
      revokedNote: "This unit was revoked. Register a new one to replace it.",
      delete: "Delete",
      deleteUnit: (serial: string) => `Delete unit ${serial}`,
      deleteTitle: "Delete this unit?",
      deleteDescription: (serial: string) =>
        `Unit ${serial} disappears from the console and can never reach the API again. Its drivers' medical history is kept, and the audit log keeps its serial number.`,
      deleteBlocked: "Unassign it from its driver first.",
      deleted: (serial: string) => `Unit ${serial} deleted`,
    },
  },
  fr: {
    setup: {
      column: "Mise en service",
      UNASSIGNED: "Non attribué",
      NETWORK_PENDING: "Réseau à configurer",
      CONNECTED: "Véhicule connecté",
      hints: {
        UNASSIGNED: "Attribuez-le à un conducteur pour commencer.",
        NETWORK_PENDING:
          "Le conducteur connecte la voiture depuis l’app (Bluetooth, puis Wi-Fi).",
        CONNECTED: "L’API a reçu le premier statut signé de la voiture.",
      },
      section: "Mise en service",
      step: "Étape",
      connectedAt: "Véhicule connecté le",
      steps: ["Attribué", "Connecté par le conducteur", "Confirmé par l’API"],
    },
    register: {
      open: "Enregistrer un boîtier",
      title: "Enregistrer un boîtier",
      description:
        "Utilisez le numéro de série imprimé sur le boîtier. Son secret de signature s’affiche une seule fois, juste après.",
      serial: "Numéro de série",
      serialPlaceholder: "CG-012",
      serialHint:
        "Deux lettres et trois chiffres. Le tiret s’ajoute automatiquement.",
      serialInvalid: "Saisissez deux lettres et trois chiffres, comme CG-012.",
      generateSerial: "Générer",
      checkingSerial: "Recherche d’un numéro de série disponible…",
      serialAvailable: (serial: string) =>
        `${serial} est disponible. Il sera enregistré avec le boîtier.`,
      serialGenerationFailed:
        "Impossible de générer un numéro de série. Réessayez.",
      label: "Nom",
      labelPlaceholder: "ex. Voiture d’Amira",
      cancel: "Annuler",
      submit: "Enregistrer",
      submitting: "Enregistrement",
      failed: "Le boîtier n’a pas pu être enregistré.",
      done: (serial: string) => `Boîtier ${serial} enregistré`,
    },
    secret: {
      title: "Secret de signature",
      description: (serial: string) =>
        `Chargez-le dans le boîtier ${serial} maintenant. Il ne s’affiche qu’une fois : personne ne pourra le relire, vous non plus.`,
      copy: "Copier",
      copied: "Copié",
      stepsTitle: "Ensuite",
      steps: [
        "Saisissez-le dans les réglages de la passerelle du boîtier (numéro de série et secret).",
        "Branchez la passerelle de la voiture robot en USB et donnez-lui sa clé : python -m gateway.provision_car --port COM5",
        "Attribuez le boîtier à son conducteur.",
      ],
      dashboardTitle: "Dashboard IA",
      dashboardHint: (name: string) =>
        `Pour envoyer des détections à ${name} depuis le dashboard IA, lancez ceci dans AI module/dashboard_ai_models et collez le secret quand il est demandé. ${name} apparaît ensuite dans sa liste « Envoyer à ».`,
      stepsAssigned: [
        "Branchez la passerelle de la voiture robot en USB et donnez-lui sa clé : python -m gateway.provision_car --port COM5",
        "Le conducteur se connecte à l’app et relie la voiture (Bluetooth, puis WiFi).",
      ],
      lost: "Perdu ? Générez un nouveau secret : l’ancien cesse de fonctionner.",
      done: "Je l’ai enregistré",
    },
    assign: {
      action: "Attribuer à un conducteur",
      change: "Changer de conducteur",
      title: "Attribuer le boîtier",
      description: (serial: string) =>
        `Le conducteur verra ensuite le boîtier ${serial} dans l’app et connectera la voiture. Il démarre avec son propre historique.`,
      search: "Rechercher un conducteur par nom ou e-mail",
      loading: "Chargement des conducteurs…",
      none: "Aucun conducteur ne correspond.",
      loadFailed: "Les conducteurs n’ont pas pu être chargés.",
      current: "Conducteur actuel",
      hasUnit: (serial: string) => `A déjà le boîtier ${serial}`,
      notReady: "Compte pas encore activé",
      cancel: "Annuler",
      submit: "Attribuer",
      submitting: "Attribution",
      failed: "Le boîtier n’a pas pu être attribué.",
      done: (name: string) => `Boîtier attribué à ${name}`,
    },
    actions: {
      section: "Actions",
      unassign: "Retirer l’attribution",
      unassignTitle: "Retirer l’attribution de ce boîtier ?",
      unassignDescription: (name: string) =>
        `${name} n’est plus surveillé par ce boîtier et en est informé dans l’app. Le boîtier garde son secret et peut être réattribué.`,
      unassigned: "Attribution retirée",
      rotate: "Nouveau secret",
      rotateTitle: "Générer un nouveau secret de signature ?",
      rotateDescription:
        "Le secret actuel cesse immédiatement de fonctionner. Le boîtier et la voiture restent hors ligne jusqu’à ce que vous chargiez le nouveau et reconfiguriez la voiture.",
      revoke: "Révoquer",
      revokeTitle: "Révoquer définitivement ce boîtier ?",
      revokeDescription:
        "Pour un boîtier perdu ou remplacé. Il ne pourra plus jamais joindre l’API et son conducteur est désattribué. Action irréversible.",
      revoked: "Boîtier révoqué",
      failed: "L’action a échoué.",
      revokedNote:
        "Ce boîtier a été révoqué. Enregistrez-en un nouveau pour le remplacer.",
      delete: "Supprimer",
      deleteUnit: (serial: string) => `Supprimer le boîtier ${serial}`,
      deleteTitle: "Supprimer ce boîtier ?",
      deleteDescription: (serial: string) =>
        `Le boîtier ${serial} disparaît de la console et ne pourra plus jamais joindre l’API. L’historique médical de ses conducteurs est conservé, et le journal d’audit garde son numéro de série.`,
      deleteBlocked: "Retirez d’abord l’attribution à son conducteur.",
      deleted: (serial: string) => `Boîtier ${serial} supprimé`,
    },
  },
});
