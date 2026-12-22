/// <reference lib="webworker" />

const activeWorker = self as unknown as ServiceWorkerGlobalScope;
activeWorker.addEventListener("activate", (event) => {
  event.waitUntil(activeWorker.clients.claim());
});
