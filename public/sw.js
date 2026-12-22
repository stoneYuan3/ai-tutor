// Only here to show the daily notification.
self.addEventListener("push", (event) => {
  const { title, body, url } = event.data.json();
  event.waitUntil(self.registration.showNotification(title, { body, icon: "/icon-192.png", tag: "daily", data: { url } }));
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(clients.matchAll({ type: "window" }).then(async (windows) => {
    if (!windows.length) return clients.openWindow(event.notification.data.url);
    await windows[0].navigate(event.notification.data.url).catch(() => {});
    return windows[0].focus();
  }));
});
