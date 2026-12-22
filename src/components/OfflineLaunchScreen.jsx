import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { IoWifi } from "react-icons/io5";
import { isOffline } from "../utils/offline.js";
import { hasOfflineSchedules } from "../utils/offlineSchedule.js";

/** Écran affiché quand l'application est ouverte sans connexion. */
export function OfflineLaunchScreen() {
  const [visible, setVisible] = useState(isOffline);
  // null tant qu'on ne sait pas si des horaires sont enregistrés.
  const [hasData, setHasData] = useState(null);

  useEffect(() => {
    if (!visible) return undefined;
    let active = true;
    hasOfflineSchedules().then((value) => {
      if (active) setHasData(value);
    });
    return () => {
      active = false;
    };
  }, [visible]);

  // Rien d'enregistré : l'application n'a pas pu se charger, on la relance
  // dès que le réseau revient.
  const blocked = visible && hasData === false;
  useEffect(() => {
    if (!blocked) return undefined;
    const reload = () => window.location.reload();
    window.addEventListener("online", reload);
    return () => window.removeEventListener("online", reload);
  }, [blocked]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="offline-launch"
          exit={{ opacity: 0 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          className="fixed inset-0 z-[100000] flex flex-col px-8 md:items-center md:justify-center"
          style={{
            backgroundColor: "#0b0b0b",
            paddingTop: "calc(env(safe-area-inset-top) + 88px)",
            paddingBottom: "calc(env(safe-area-inset-bottom) + 24px)",
          }}
          role="dialog"
          aria-modal="true"
          aria-labelledby="offline-launch-title"
        >
          <div className="flex flex-1 flex-col md:w-[400px] md:flex-none">
            <IoWifi size={96} color="#333333" aria-hidden="true" />
            <h1
              id="offline-launch-title"
              className="pt-14 text-3xl font-medium leading-tight"
              style={{ color: "#ffffff" }}
            >
              Vous êtes en mode hors ligne
            </h1>
            {hasData !== null && (
              <p
                className="pt-3 text-lg leading-snug"
                style={{ color: "#a3a3a3" }}
              >
                {hasData
                  ? "Vous pouvez tout de même utiliser GreGo."
                  : "Aucun horaire n’est encore enregistré sur cet appareil. Ouvrez GreGo une première fois avec une connexion : ensuite, il fonctionnera même sans réseau."}
              </p>
            )}
            {hasData && (
              <button
                type="button"
                onClick={() => setVisible(false)}
                className="mt-auto w-full rounded-2xl py-4 text-lg font-semibold transition active:scale-[0.98] md:mt-10"
                style={{ backgroundColor: "#ffffff", color: "#000000" }}
              >
                Continuer
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
