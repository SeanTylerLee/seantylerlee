(function () {
  "use strict";

  window.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
  });

  // Same order and grouping as the Mac app sidebar. Cache bust 66.
  var NAV_GROUPS = [
    [
      { id: "overview", title: "Overview", icon: "square-grid-2x2", image: "overview-stl.png", tint: "#1A70EB", body: "Needs-you board and studio snapshot." },
      { id: "finances", title: "Finances", icon: "dollarsign-circle-fill", image: "finance-stl.png", tint: "#1F6B52", body: "Bank, taxes, expenses, income, owner draw, inventory, and mileage." },
      { id: "business", title: "Business Info", icon: "building-2-fill", image: "business-stl.png", tint: "#12213D", body: "Company details will live here." },
      { id: "loginVault", title: "Login Vault", icon: "key-fill", image: "vault-stl.png", tint: "#D98C2E", body: "Saved passwords will live here." },
      { id: "renewals", title: "Renewals", icon: "calendar-badge-clock", image: "renewals-stl.png", tint: "#8C59D9", body: "LLC filings, Apple Developer, domains, insurance." },
      { id: "calendar", title: "Calendar", icon: "calendar", image: "calendar-stl.png", tint: "#5973CC", body: "Month grid, day notes, and studio due dates." }
    ],
    [
      { id: "competitors", title: "Competitors", icon: "chart-bar-xaxis", image: "competitors-stl.png", tint: "#C45C26", body: "Side by side: price, ratings, states, features, and dates." },
      { id: "websites", title: "Websites", icon: "square-grid-2x2", image: "websites-stl.png", tint: "#1A70EB", body: "Site list, clicks, date and time, and visit ids." },
      { id: "imageAssets", title: "Image Assets", icon: "square-stack-3d-up-fill", image: "image-assets-stl.png", tint: "#7A5C99", body: "Screenshots, icons, and store art." },
      { id: "support", title: "Support", icon: "questionmark-circle-fill", image: "support-stl.png", tint: "#BF5261", body: "Customer tickets by app." },
      { id: "inbox", title: "Messages", icon: "tray-fill", image: "messages-stl.png", tint: "#3D6B99", body: "Website contact and notify-me messages." },
      { id: "emails", title: "Email Lists", icon: "envelope-fill", image: "email-lists-stl.png", tint: "#738094", body: "Named lists of emails." },
      { id: "notifications", title: "App Notices", icon: "bell-fill", image: "app-notices-stl.png", tint: "#5B6B8C", body: "Write a card and send it to an app." },
      { id: "haulPathAd", title: "Advertisement", icon: "square-stack-3d-up-fill", image: "advertisement-stl.png", tint: "#1574E6", body: "Library, a simple maker, and which image each app shows." }
    ],
    [
      { id: "permitPathAdmin", title: "Permit Path Admin", icon: "square-stack-3d-up-fill", image: "permitpath-admin-stl.png", tint: "#1A4F8B", body: "Live Permit Path signups, subscriptions, and deletions." },
      { id: "haulPathAdmin", title: "HaulPath Admin", icon: "square-stack-3d-up-fill", image: "haulpath-admin-stl.png", tint: "#1574E6", body: "Travel time, legal thresholds, curfews, and a note for each state." },
      { id: "pc4hAdmin", title: "PC4H Admin", icon: "car-fill", image: "pc4h-admin-stl.png", tint: "#0F1A2E", body: "Pilot Car 4 Hire pilots, listings, handoffs, and emails." }
    ],
    [
      { id: "clientWork", title: "Clients", icon: "person-2-fill", image: "clients-stl.png", tint: "#338CBF", body: "Clients, projects, and billing." }
    ],
    [
      { id: "notes", title: "Notes", icon: "note-text", image: "notes-stl.png", tint: "#F29E2E", body: "Your private notepad." }
    ]
  ];

  // Sidebar buttons that open a page with tabs. The tabs are normal sections, just not in the sidebar.
  var MENUS = {
    finances: [
      { id: "bank", title: "Bank", icon: "building-columns-fill", tint: "#1F6B52", body: "Mercury cash, accounts, and activity." },
      { id: "taxes", title: "Taxes", icon: "percent", tint: "#2E5C7A", body: "Year P&L from income, expenses, and draws." },
      { id: "expenses", title: "Expenses", icon: "creditcard-fill", tint: "#26856B", body: "Business costs by year." },
      { id: "income", title: "Income", icon: "checkmark-seal-fill", tint: "#38B375", body: "LLC revenue by year." },
      { id: "ownerDraws", title: "Owner Draw", icon: "banknote-fill", tint: "#B87A38", body: "Money you pulled from the LLC." },
      { id: "inventory", title: "Inventory", icon: "shippingbox-fill", tint: "#7361D9", body: "Gear list: purchase date, cost, purpose, serial." },
      { id: "mileage", title: "Mileage", icon: "car-fill", tint: "#3D6B99", body: "Business trips, miles, and standard mileage deduction." }
    ],
    clientWork: [
      { id: "clients", title: "Clients", icon: "person-2-fill", tint: "#338CBF", body: "People and companies you bill." },
      { id: "projects", title: "Projects", icon: "hammer-fill", tint: "#7361D9", body: "Client jobs, logins, costs, hours, issues, and handoff." },
      { id: "billing", title: "Billing", icon: "doc-text-fill", tint: "#F29E2E", body: "Quotes, invoices, and the price book." }
    ]
  };
  var lastMenuTab = {};
  Object.keys(MENUS).forEach(function (m) { lastMenuTab[m] = MENUS[m][0].id; });

  // Which menu a section's tab belongs to ("" if it is a normal sidebar page).
  function menuOf(id) {
    var found = "";
    Object.keys(MENUS).forEach(function (m) {
      if (MENUS[m].some(function (t) { return t.id === id; })) found = m;
    });
    return found;
  }

  var SECTION_ALIASES = {
    apps: { id: "overview" },
    promos: { id: "overview" },
    appleAnalytics: { id: "overview" },
    subscribed: { id: "overview" },
    leads: { id: "clients" },
    sop: { id: "overview" }
  };

  var SETTINGS_SECTION = {
    id: "settings",
    title: "Settings",
    icon: "gearshape-fill",
    image: "settings-stl.png",
    tint: "#5A6578",
    body: "Studio defaults, store report IDs, and connection status."
  };

  var SECTIONS = NAV_GROUPS.reduce(function (all, group) {
    return all.concat(group);
  }, []).filter(function (s) { return !MENUS[s.id]; }).concat(Object.keys(MENUS).reduce(function (all, m) {
    return all.concat(MENUS[m]);
  }, []), [SETTINGS_SECTION]);

  function resolveSection(id) {
    if (MENUS[id]) return lastMenuTab[id];
    var alias = SECTION_ALIASES[id];
    if (alias && MENUS[alias.id]) return lastMenuTab[alias.id];
    return alias ? alias.id : id;
  }

  var gate = document.getElementById("gate");
  var app = document.getElementById("app");
  var statusEl = document.getElementById("status");
  var lede = document.getElementById("gate-lede");
  var form = document.getElementById("auth-form");
  var emailEl = document.getElementById("email");
  var passwordEl = document.getElementById("password");
  var signInBtn = document.getElementById("sign-in");
  var signUpBtn = document.getElementById("sign-up");
  var signOutBtn = document.getElementById("sign-out");
  var globalSaveBtn = document.getElementById("global-save");
  var whoEl = document.getElementById("who");
  var sidebar = document.getElementById("sidebar");
  var pagesEl = document.getElementById("pages");
  var phoneMenuBtn = document.getElementById("phone-menu");
  var phoneMenuBackdrop = document.getElementById("phone-menu-backdrop");
  var pageHosts = {};
  var appReady = false;

  var PAGE_MODE = {
    overview: "is-overview",
    billing: "is-billing",
    notes: "is-notes",
    projects: "is-projects",
    clients: "is-clients",
    bank: "is-bank",
    business: "is-business",
    loginVault: "is-vault",
    calendar: "is-calendar",
    renewals: "is-renewals",
    expenses: "is-expenses",
    income: "is-income",
    ownerDraws: "is-ownerDraws",
    taxes: "is-taxes",
    permitPathAdmin: "is-permitPathAdmin",
    haulPathAdmin: "is-haulPathAdmin",
    pc4hAdmin: "is-pc4hAdmin",
    imageAssets: "is-imageAssets",
    apps: "is-apps",
    support: "is-support",
    inbox: "is-inbox",
    emails: "is-emails",
    notifications: "is-notifications",
    inventory: "is-inventory",
    mileage: "is-mileage",
    settings: "is-settings"
  };

  var PAGE_MODULE = {
    overview: "STLOverview",
    billing: "STLBilling",
    notes: "STLNotes",
    projects: "STLProjects",
    clients: "STLClients",
    bank: "STLBank",
    business: "STLBusiness",
    loginVault: "STLVault",
    calendar: "STLCalendar",
    renewals: "STLRenewals",
    expenses: "STLExpenses",
    income: "STLIncome",
    ownerDraws: "STLOwnerDraws",
    taxes: "STLTaxes",
    permitPathAdmin: "STLPermitPathAdmin",
    haulPathAdmin: "STLHaulPathAdmin",
    haulPathAd: "STLHaulPathAd",
    pc4hAdmin: "STLPc4hAdmin",
    imageAssets: "STLImageAssets",
    apps: "STLApps",
    competitors: "STLCompetitors",
    websites: "STLWebsites",
    support: "STLSupport",
    inbox: "STLInbox",
    emails: "STLEmails",
    notifications: "STLNotifications",
    inventory: "STLInventory",
    mileage: "STLMileage",
    settings: "STLSettings"
  };

  function moduleFor(id) {
    var name = PAGE_MODULE[id];
    return name ? window[name] : null;
  }

  function saversMap() {
    return {
      billing: window.STLBilling,
      projects: window.STLProjects,
      clients: window.STLClients,
      business: window.STLBusiness,
      loginVault: window.STLVault,
      renewals: window.STLRenewals,
      notes: window.STLNotes,
      expenses: window.STLExpenses,
      income: window.STLIncome,
      ownerDraws: window.STLOwnerDraws,
      taxes: window.STLTaxes,
      competitors: window.STLCompetitors,
      permitPathAdmin: window.STLPermitPathAdmin,
      haulPathAdmin: window.STLHaulPathAdmin,
      pc4hAdmin: window.STLPc4hAdmin,
      haulPathAd: window.STLHaulPathAd,
      support: window.STLSupport,
      emails: window.STLEmails,
      inventory: window.STLInventory,
      mileage: window.STLMileage,
      settings: window.STLSettings
    };
  }

  function refreshSave() {
    if (!globalSaveBtn) return;
    var mod = saversMap()[currentSection];
    if (!mod || !mod.saveAll || (typeof mod.usesGlobalSave === "function" && !mod.usesGlobalSave())) {
      globalSaveBtn.classList.add("hidden");
      globalSaveBtn.disabled = true;
      return;
    }
    globalSaveBtn.classList.remove("hidden");
    if (typeof mod.isDirty === "function") globalSaveBtn.disabled = !mod.isDirty();
    else globalSaveBtn.disabled = false;
  }

  function destroyPages() {
    Object.keys(pageHosts).forEach(function (id) {
      var el = pageHosts[id];
      var mod = moduleFor(id);
      if (mod && mod.unmount) {
        try { mod.unmount(el); } catch (err) {}
      }
      if (el && el.parentNode) el.parentNode.removeChild(el);
    });
    pageHosts = {};
  }

  var cfg = window.STL_STUDIO || {};
  var supabaseUrl = String(cfg.supabaseUrl || "").trim();
  var supabaseKey = String(cfg.supabaseKey || "").trim();
  var client = null;
  var currentSection = "overview";
  var busy = false;
  var inboxUnread = 0;
  var inboxPoll = 0;

  function showStatus(msg, ok) {
    statusEl.textContent = msg || "";
    statusEl.classList.toggle("is-on", !!msg);
    statusEl.classList.toggle("is-ok", !!ok);
    statusEl.classList.toggle("is-bad", !!msg && !ok);
  }

  function setBusy(on) {
    busy = on;
    signInBtn.disabled = on;
    signUpBtn.disabled = on;
  }

  function closePhoneMenu() {
    if (!app) return;
    app.classList.remove("menu-open");
    if (phoneMenuBtn) phoneMenuBtn.setAttribute("aria-expanded", "false");
  }

  function togglePhoneMenu() {
    if (!app) return;
    var open = !app.classList.contains("menu-open");
    app.classList.toggle("menu-open", open);
    if (phoneMenuBtn) phoneMenuBtn.setAttribute("aria-expanded", open ? "true" : "false");
  }

  function paintInboxDot() {
    if (phoneMenuBtn) phoneMenuBtn.classList.toggle("has-unread", inboxUnread > 0);
    if (!sidebar) return;
    var btn = sidebar.querySelector('[data-section="inbox"]');
    if (!btn) return;
    var dot = btn.querySelector(".sidebar-dot");
    if (inboxUnread > 0) {
      if (!dot) {
        dot = document.createElement("span");
        dot.className = "sidebar-dot";
        dot.setAttribute("aria-hidden", "true");
        btn.appendChild(dot);
      }
    } else if (dot && dot.parentNode) {
      dot.parentNode.removeChild(dot);
    }
  }

  function setInboxUnread(n) {
    var next = Math.max(0, parseInt(n, 10) || 0);
    if (next === inboxUnread) {
      paintInboxDot();
      return;
    }
    inboxUnread = next;
    paintInboxDot();
  }

  function refreshInboxUnread() {
    if (!client || !appReady) return;
    client.from("studio_inbox").select("id", { count: "exact", head: true }).eq("status", "unread").then(function (res) {
      if (res.error) return;
      setInboxUnread(res.count || 0);
    });
  }

  function stopInboxPoll() {
    if (inboxPoll) {
      clearInterval(inboxPoll);
      inboxPoll = 0;
    }
  }

  function startInboxPoll() {
    stopInboxPoll();
    refreshInboxUnread();
    inboxPoll = setInterval(refreshInboxUnread, 30000);
  }

  function showGate(message) {
    appReady = false;
    stopInboxPoll();
    inboxUnread = 0;
    destroyPages();
    app.classList.add("hidden");
    gate.classList.remove("hidden");
    if (message) showStatus(message, false);
  }

  function showApp(session) {
    var alreadyOpen = appReady && !app.classList.contains("hidden");
    gate.classList.add("hidden");
    app.classList.remove("hidden");
    showStatus("");
    var email = session && session.user && session.user.email;
    whoEl.textContent = email || "";
    if (alreadyOpen) {
      refreshSave();
      return;
    }
    appReady = true;
    if (window.STLPricing && window.STLPricing.init) window.STLPricing.init(client);
    if (window.STLLocalApi && window.STLLocalApi.init) window.STLLocalApi.init(client);
    if (window.STLLocalApi && window.STLLocalApi.syncSecretsFromMac) {
      window.STLLocalApi.syncSecretsFromMac();
    }
    var cachedStart = "overview";
    if (window.STLSettings && typeof window.STLSettings.defaultSection === "function") {
      cachedStart = resolveSection(window.STLSettings.defaultSection() || "overview");
      if (SECTIONS.some(function (s) { return s.id === cachedStart; })) {
        currentSection = cachedStart;
      }
    }
    var openSection = "";
    var openTab = "";
    try {
      var asked = new URLSearchParams(window.location.search);
      openSection = asked.get("open") || "";
      openTab = asked.get("tab") || "";
    } catch (err) {}
    openSection = openSection ? resolveSection(openSection) : "";
    if (openSection && SECTIONS.some(function (s) { return s.id === openSection; })) {
      currentSection = openSection;
    } else openSection = "";
    renderNav();
    renderPanel();
    if (openSection && openTab) {
      var openModule = moduleFor(openSection);
      if (openModule && typeof openModule.openPane === "function") openModule.openPane(openTab);
    }
    startInboxPoll();
    if (window.STLPhoneAlerts && window.STLPhoneAlerts.start) window.STLPhoneAlerts.start();
    if (window.STLSettings && typeof window.STLSettings.hydrate === "function") {
      window.STLSettings.hydrate(client).then(function (preferred) {
        if (!appReady || openSection) return;
        preferred = resolveSection(preferred);
        if (!preferred || !SECTIONS.some(function (s) { return s.id === preferred; })) return;
        if (currentSection === cachedStart && preferred !== currentSection) {
          currentSection = preferred;
          renderNav();
          renderPanel();
        }
      }).catch(function () {});
    }
  }

  function renderNav() {
    sidebar.innerHTML = "";
    NAV_GROUPS.forEach(function (group, groupIndex) {
      if (groupIndex > 0) {
        var sep = document.createElement("div");
        sep.className = "sidebar-sep";
        sep.setAttribute("aria-hidden", "true");
        sidebar.appendChild(sep);
      }
      var wrap = document.createElement("div");
      wrap.className = "sidebar-group";
      group.forEach(function (section) {
        var btn = document.createElement("button");
        btn.type = "button";
        btn.setAttribute("data-section", section.id);
        var on = section.id === currentSection || (!!MENUS[section.id] && menuOf(currentSection) === section.id);
        btn.className = "sidebar-item" + (on ? " is-on" : "");
        btn.innerHTML =
          (section.image
            ? '<span class="sidebar-icon is-image"><img src="images/sidebar/' + section.image + '" alt="" /></span>'
            : '<span class="sidebar-icon" style="background:linear-gradient(135deg,' + section.tint + ',' + section.tint + "bf)\">" +
              '<img src="images/sidebar/' + section.icon + '.png" alt="" />' +
              "</span>") +
          "<span class=\"sidebar-label\">" + section.title + "</span>" +
          (section.id === "inbox" && inboxUnread > 0 ? '<span class="sidebar-dot" aria-hidden="true"></span>' : "");
        btn.addEventListener("click", function () {
          currentSection = MENUS[section.id] ? lastMenuTab[section.id] : section.id;
          closePhoneMenu();
          renderNav();
          renderPanel();
        });
        wrap.appendChild(btn);
      });
      sidebar.appendChild(wrap);
    });

    var brand = document.createElement("div");
    brand.className = "sidebar-brand";
    brand.innerHTML = '<img src="images/permitpath-logo-dark.jpg" alt="PermitPath" />';
    sidebar.appendChild(brand);

    var settingsWrap = document.createElement("div");
    settingsWrap.className = "sidebar-group sidebar-settings";
    var settingsBtn = document.createElement("button");
    settingsBtn.type = "button";
    settingsBtn.className = "sidebar-item" + (currentSection === "settings" ? " is-on" : "");
    settingsBtn.innerHTML =
      '<span class="sidebar-icon is-image"><img src="images/sidebar/' + SETTINGS_SECTION.image + '" alt="" /></span>' +
      '<span class="sidebar-label">' + SETTINGS_SECTION.title + "</span>";
    settingsBtn.addEventListener("click", function () {
      currentSection = "settings";
      closePhoneMenu();
      renderNav();
      renderPanel();
    });
    settingsWrap.appendChild(settingsBtn);
    sidebar.appendChild(settingsWrap);

    var titleEl = document.querySelector(".topbar-title");
    var current = SECTIONS.filter(function (s) { return s.id === currentSection; })[0];
    var parentMenu = current ? menuOf(current.id) : "";
    var parent = parentMenu ? NAV_GROUPS.reduce(function (all, g) { return all.concat(g); }, []).filter(function (s) { return s.id === parentMenu; })[0] : null;
    if (titleEl && current) titleEl.textContent = parent ? parent.title : current.title;
    paintInboxDot();
  }

  var menuBars = {};

  function paintMenuBars(sectionId) {
    var active = menuOf(sectionId);
    app.classList.toggle("has-menu-tabs", !!active);
    if (!pagesEl) return;
    Object.keys(MENUS).forEach(function (m) {
      var bar = menuBars[m];
      if (!bar) {
        bar = document.createElement("div");
        bar.className = "menu-tabs";
        bar.setAttribute("data-menu", m);
        MENUS[m].forEach(function (t) {
          var b = document.createElement("button");
          b.type = "button";
          b.className = "ops-pill";
          b.setAttribute("data-menu-tab", t.id);
          b.textContent = t.title;
          b.addEventListener("click", function () {
            if (currentSection === t.id) return;
            currentSection = t.id;
            renderNav();
            renderPanel();
          });
          bar.appendChild(b);
        });
        menuBars[m] = bar;
      }
      bar.classList.toggle("hidden", m !== active);
      bar.querySelectorAll("[data-menu-tab]").forEach(function (b) {
        b.classList.toggle("is-on", b.getAttribute("data-menu-tab") === sectionId);
      });
    });
    if (active) {
      var shown = menuBars[active];
      if (pagesEl.firstChild !== shown) pagesEl.insertBefore(shown, pagesEl.firstChild);
    }
  }

  function renderPanel() {
    var section = SECTIONS.filter(function (s) { return s.id === currentSection; })[0] || SECTIONS[0];
    Object.keys(PAGE_MODE).forEach(function (id) {
      app.classList.remove(PAGE_MODE[id]);
    });
    if (PAGE_MODE[section.id]) app.classList.add(PAGE_MODE[section.id]);
    var menu = menuOf(section.id);
    if (menu) lastMenuTab[menu] = section.id;
    paintMenuBars(section.id);

    Object.keys(pageHosts).forEach(function (id) {
      pageHosts[id].classList.toggle("hidden", id !== section.id);
    });

    if (!pageHosts[section.id] && pagesEl) {
      var el = document.createElement("section");
      el.className = "panel";
      el.setAttribute("data-page", section.id);
      pagesEl.appendChild(el);
      pageHosts[section.id] = el;
      var mod = moduleFor(section.id);
      if (mod && mod.mount) mod.mount(el, client);
      else {
        el.innerHTML = "<h1>" + section.title + "</h1><p>" + section.body + "</p>";
      }
    } else {
      var shown = moduleFor(section.id);
      if (shown && typeof shown.shown === "function") shown.shown();
    }
    refreshSave();
  }

  function missingConfig() {
    return !supabaseUrl || !supabaseKey ||
      supabaseUrl.indexOf("YOUR-PROJECT") !== -1 ||
      supabaseKey.indexOf("YOUR-ANON") !== -1;
  }

  if (missingConfig()) {
    lede.textContent = "The website is ready. Next you paste two values from Supabase into js/config.js, then refresh this page.";
    form.classList.add("hidden");
    showStatus("Open js/config.js and paste your Project URL and anon key.", false);
    return;
  }

  if (!window.supabase || !window.supabase.createClient) {
    showStatus("Could not load the sign-in library. Check your internet and refresh.", false);
    form.classList.add("hidden");
    return;
  }

  client = window.supabase.createClient(supabaseUrl, supabaseKey);

  client.auth.onAuthStateChange(function (event, session) {
    if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
      if (session && session.user && whoEl) whoEl.textContent = session.user.email || "";
      return;
    }
    if (session) showApp(session);
    else showGate("");
  });

  client.auth.getSession().then(function (res) {
    if (res.data && res.data.session) showApp(res.data.session);
  });

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (busy || !client) return;
    setBusy(true);
    showStatus("");
    client.auth.signInWithPassword({
      email: emailEl.value.trim(),
      password: passwordEl.value
    }).then(function (res) {
      setBusy(false);
      if (res.error) showStatus(res.error.message, false);
    });
  });

  signUpBtn.addEventListener("click", function () {
    if (busy || !client) return;
    setBusy(true);
    showStatus("");
    client.auth.signUp({
      email: emailEl.value.trim(),
      password: passwordEl.value
    }).then(function (res) {
      setBusy(false);
      if (res.error) {
        showStatus(res.error.message, false);
        return;
      }
      if (res.data && res.data.session) return;
      showStatus("Account created. If it asked you to confirm, check your email, then sign in.", true);
    });
  });

  signOutBtn.addEventListener("click", function () {
    if (!client) return;
    closePhoneMenu();
    client.auth.signOut();
  });

  if (phoneMenuBtn) phoneMenuBtn.addEventListener("click", togglePhoneMenu);
  if (phoneMenuBackdrop) phoneMenuBackdrop.addEventListener("click", closePhoneMenu);
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") closePhoneMenu();
  });

  if (globalSaveBtn) {
    globalSaveBtn.addEventListener("click", function () {
      var mod = saversMap()[currentSection];
      if (mod && mod.saveAll) mod.saveAll();
    });
  }

  document.addEventListener("scroll", function (event) {
    if (document.documentElement.classList.contains("is-phone")) {
      app.classList.remove("is-mobile-scrolled");
      return;
    }
    if (!window.matchMedia || !window.matchMedia("(max-width: 800px), (orientation: landscape) and (max-height: 520px)").matches) {
      app.classList.remove("is-mobile-scrolled");
      return;
    }
    var node = event.target;
    if (!node || node === document) node = document.scrollingElement;
    var y = (node && node.scrollTop) || 0;
    if (y > 20) app.classList.add("is-mobile-scrolled");
    else app.classList.remove("is-mobile-scrolled");
  }, true);

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && appReady) refreshInboxUnread();
  });

  window.STLApp = {
    navigate: function (sectionId, opts) {
      if (MENUS[sectionId]) sectionId = lastMenuTab[sectionId];
      var alias = SECTION_ALIASES[sectionId];
      var tab = opts && opts.tab;
      if (alias) {
        sectionId = alias.id;
        tab = tab || alias.tab;
      }
      if (!SECTIONS.some(function (s) { return s.id === sectionId; })) return;
      currentSection = sectionId;
      if (app.classList.contains("hidden")) return;
      renderNav();
      renderPanel();
      if (tab) {
        var mod = moduleFor(sectionId);
        if (mod && typeof mod.openPane === "function") mod.openPane(tab);
      }
    },
    setInboxUnread: setInboxUnread
  };
})();
