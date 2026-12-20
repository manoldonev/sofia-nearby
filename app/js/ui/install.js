import { StorageKey } from "../config.js";
import { readStored, writeStored } from "../state/storage.js";

// Chromium hands over its install prompt for a button of our own; iOS never prompts, so the
// most it can get is a one-time line saying where Add to Home Screen is.
export function installOffer({ installed, promptReady, ios, hintDismissed }) {
  if (installed) return "none";
  if (promptReady) return "button";
  return ios && !hintDismissed ? "hint" : "none";
}

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.userAgent.includes("Macintosh") && navigator.maxTouchPoints > 1);
const isInstalled = () => matchMedia("(display-mode: standalone)").matches || /** @type {any} */ (navigator).standalone === true;

export function offerInstall() {
  const button = document.getElementById("install");
  const hint = document.getElementById("install-hint");
  /** @type {any} */
  let deferred = null;
  const show = () => {
    const offer = installOffer({ installed: isInstalled(), promptReady: Boolean(deferred), ios: isIos(), hintDismissed: readStored(StorageKey.INSTALL_HINT_DISMISSED, false) });
    button.hidden = offer !== "button";
    hint.hidden = offer !== "hint";
  };
  addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferred = event;
    show();
  });
  addEventListener("appinstalled", () => {
    deferred = null;
    show();
  });
  button.addEventListener("click", async () => {
    const prompt = deferred;
    deferred = null;
    show();
    await prompt?.prompt();
  });
  hint.querySelector("button").addEventListener("click", () => {
    writeStored(StorageKey.INSTALL_HINT_DISMISSED, true);
    show();
  });
  show();
}
