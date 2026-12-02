import { localizedMetadata } from "../../../lib/i18n/server";
import { AiLiveScreen } from "./ai-live-screen";

export const generateMetadata = localizedMetadata({
  en: { title: "AI live demo | Mediane" },
  fr: { title: "Démo IA en direct | Mediane" },
});

export default function AiLivePage() {
  return <AiLiveScreen />;
}
