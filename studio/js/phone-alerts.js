(function () {
  "use strict";

  var FLAG = "stl-phone-alerts";
  var poll = 0;
  var registration = null;
  var publicKey = "";
  var preparing = null;

  function api() {
    if (!window.STLLocalApi || !window.STLLocalApi.available || !window.STLLocalApi.available()) {
      throw new Error("Sign in, then open Studio again.");
    }
    return window.STLLocalApi;
  }

  function standalone() {
    return window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
  }

  function enabled() {
    return localStorage.getItem(FLAG) === "on";
  }

  function urlBase64ToUint8Array(value) {
    var padding = "=".repeat((4 - (value.length % 4)) % 4);
    var base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
    var raw = atob(base64);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function register() {
    if (!("serviceWorker" in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker.register("sw.js").catch(function () { return null; });
  }

  function status() {
    var permission = ("Notification" in window) ? Notification.permission : "unsupported";
    return {
      standalone: standalone(),
      permission: permission,
      enabled: enabled() && permission === "granted"
    };
  }

  function explain(state) {
    if (state.permission === "unsupported") {
      return "This phone cannot show website alerts.";
    }
    if (!state.standalone) {
      return homeScreenMessage();
    }
    if (state.permission === "denied") {
      return "Alerts are blocked. In iPhone Settings, open Notifications, find Studio, and allow them. Then come back and tap Turn on.";
    }
    if (state.enabled) {
      return "This phone is on. Studio checks every 5 minutes and pings you once for each new thing. What is already there stays quiet.";
    }
    return "Turn this on to get a ping when a state's imports start failing, a driver's reply, a new message, a fleet signup, a support ticket, a review, an unpaid invoice, a renewal, unbilled hours, a project due date, a project issue, or an overdue backup.";
  }

  function fill(root) {
    if (!root) return;
    prepare();
    var state = status();
    var note = root.querySelector('[data-el="alerts-note"]');
    var on = root.querySelector('[data-el="alerts-on"]');
    var off = root.querySelector('[data-el="alerts-off"]');
    var test = root.querySelector('[data-el="alerts-test"]');
    if (note) note.textContent = explain(state);
    if (on) on.classList.toggle("hidden", state.enabled);
    if (off) off.classList.toggle("hidden", !state.enabled);
    if (test) test.classList.toggle("hidden", !state.enabled);
    if (note && state.enabled) {
      check().then(function (data) {
        if (!note.isConnected || !data) return;
        var down = data.problems || [];
        note.textContent = explain(state) + (down.length
          ? " Not answering right now: " + down.join(", ") + ". Alerts from there wait until it is back."
          : " Checked just now, everything answered.");
      }).catch(function (err) {
        if (note.isConnected) note.textContent = explain(state) + " The check did not go through: " + ((err && err.message) || "try again.");
      });
    }
  }

  function prepare() {
    if (preparing) return preparing;
    preparing = register().then(function () {
      if (!navigator.serviceWorker) return null;
      return navigator.serviceWorker.ready;
    }).then(function (reg) {
      registration = reg || registration;
      if (!window.STLLocalApi || !window.STLLocalApi.available || !window.STLLocalApi.available()) return null;
      return window.STLLocalApi.get("/api/phone-alerts/public-key");
    }).then(function (res) {
      if (res && res.ok && res.data && res.data.publicKey) publicKey = String(res.data.publicKey);
    }).catch(function () {});
    return preparing;
  }

  function homeScreenMessage() {
    return "Safari will not ask. Delete the Studio icon, open seantylerlee.com/studio in Safari, tap Share, then Add to Home Screen. Open that new icon and tap Turn on.";
  }

  function turnOn() {
    // iPhone only shows Allow when subscribe() runs in this tap, with nothing awaited first.
    if (!registration || !registration.pushManager || !publicKey) {
      prepare();
      if (!standalone()) return Promise.reject(new Error(homeScreenMessage()));
      return Promise.reject(new Error("Studio is still getting ready. Wait a second, then tap Turn on again."));
    }
    var pending;
    try {
      pending = registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey)
      });
    } catch (err) {
      if (!standalone()) return Promise.reject(new Error(homeScreenMessage()));
      return Promise.reject(err);
    }
    return pending.then(function (sub) {
      return api().post("/api/phone-alerts/subscribe", { subscription: sub.toJSON() }).then(function (res) {
        if (!res.ok) throw new Error((res.data && res.data.error) || "Could not save this phone.");
        localStorage.setItem(FLAG, "on");
        start();
        return true;
      });
    }).catch(function (err) {
      var name = err && err.name;
      if (!standalone() || name === "NotAllowedError") {
        if (("Notification" in window) && Notification.permission === "denied") {
          throw new Error("Alerts are blocked. In iPhone Settings, open Notifications, find Studio, and allow them. Then tap Turn on again.");
        }
        if (!standalone()) throw new Error(homeScreenMessage());
      }
      throw err;
    });
  }

  function turnOff() {
    var client = api();
    return currentSubscription().then(function (sub) {
      // This phone only. Other phones keep their alerts.
      if (!sub) return { ok: true };
      return client.post("/api/phone-alerts/unsubscribe?endpoint=" + encodeURIComponent(sub.endpoint), {});
    }).then(function (res) {
      if (!res.ok) throw new Error((res.data && res.data.error) || "Could not turn off alerts. Try again.");
      localStorage.removeItem(FLAG);
      if (poll) {
        clearInterval(poll);
        poll = 0;
      }
      if (!("serviceWorker" in navigator)) return;
      return navigator.serviceWorker.ready.then(function (reg) {
        return reg.pushManager.getSubscription().then(function (sub) {
          if (sub) return sub.unsubscribe();
        });
      });
    });
  }

  function test() {
    return api().post("/api/phone-alerts/test", {}).then(function (res) {
      if (!res.ok) throw new Error((res.data && res.data.error) || "Could not send a test.");
      return true;
    });
  }

  function currentSubscription() {
    if (!("serviceWorker" in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker.ready.then(function (reg) {
      return reg.pushManager ? reg.pushManager.getSubscription() : null;
    });
  }

  // Asks the server to look now. Returns what is failing and which sources did not answer.
  // Screens that ask at the same moment share one check.
  var checking = null;
  function check() {
    if (checking) return checking;
    if (!window.STLLocalApi || !window.STLLocalApi.available || !window.STLLocalApi.available()) return Promise.resolve(null);
    checking = window.STLLocalApi.post("/api/phone-alerts/tick", {}).then(function (res) {
      if (!res.ok) throw new Error((res.data && res.data.error) || "Alert check failed.");
      return res.data || {};
    });
    var done = function () { checking = null; };
    checking.then(done, done);
    return checking;
  }

  function tick() {
    if (!enabled()) return;
    check().catch(function () {});
  }

  // iPhone can quietly drop a subscription. Save it again on each open, or show alerts as off so the
  // switch never says on when this phone would get nothing.
  function confirmSubscription() {
    if (!enabled() || !("serviceWorker" in navigator)) return;
    currentSubscription().then(function (sub) {
      if (!sub) {
        localStorage.removeItem(FLAG);
        return;
      }
      return api().post("/api/phone-alerts/subscribe", { subscription: sub.toJSON() });
    }).catch(function () {});
  }

  function start() {
    prepare();
    if (poll) clearInterval(poll);
    poll = 0;
    if (!enabled()) return;
    confirmSubscription();
    tick();
    poll = setInterval(tick, 120000);
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", function (event) {
      var section = event.data && event.data.open;
      if (section && window.STLApp && window.STLApp.navigate) window.STLApp.navigate(section, { tab: event.data.tab || "" });
    });
  }

  window.STLPhoneAlerts = {
    status: status,
    explain: explain,
    fill: fill,
    turnOn: turnOn,
    turnOff: turnOff,
    test: test,
    check: check,
    start: start
  };
})();
