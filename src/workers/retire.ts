/// <reference lib="webworker" />

// Retire the old GET-to-POST worker on installations that still check its URL.
const worker = self as unknown as ServiceWorkerGlobalScope;
worker.addEventListener("install", (event) => {
  event.waitUntil(worker.skipWaiting());
});

worker.addEventListener("activate", (event) => {
  event.waitUntil(worker.registration.unregister());
});
