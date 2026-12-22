import { IoWifi } from "react-icons/io5";

export const OFFLINE_SEARCH_MESSAGE =
  "Le calcul d’un itinéraire a besoin du réseau. Il sera de nouveau possible dès le retour de la connexion.";

export function OfflinePanel({
  detail = "Ces informations arrivent en direct. Elles reviendront avec le réseau.",
}) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      <IoWifi className="text-slate-300" size={96} aria-hidden="true" />
      <p className="mt-6 text-xl font-bold text-slate-900">Pas de connexion</p>
      <p className="mt-2 max-w-xs text-sm leading-relaxed text-slate-500">
        {detail}
      </p>
    </div>
  );
}
