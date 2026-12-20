// A new version installs in the background and waits; it takes over while the page is hidden,
// and the page reloads unseen into it. `onWaiting(ready)` says whether one is waiting.
export async function watchForUpdates(onWaiting) {
  if (!navigator.serviceWorker) return;
  let controlled = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (controlled && document.hidden) location.reload();
    controlled = true;
  });
  const registration = await navigator.serviceWorker.register("sw.js");
  const noteWaiting = () => onWaiting(Boolean(registration.waiting && navigator.serviceWorker.controller));
  registration.addEventListener("updatefound", () => registration.installing?.addEventListener("statechange", noteWaiting));
  noteWaiting();
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) registration.waiting?.postMessage("skip-waiting");
    else registration.update().catch(() => {});
  });
}
