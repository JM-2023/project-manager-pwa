// Apply a pinned theme before first paint to avoid a flash of the wrong
// theme. "system" (or unset) falls through to prefers-color-scheme. Same for
// the UI language ("en" is the default; i18n.tsx re-applies after hydration).
// Lives as an external file (not inline) so the CSP can stay 'self'-only.
(function () {
  try {
    // Browser-chrome colors per ground × scheme; keep in sync with
    // src/lib/chromeColor.ts and the --bg tokens in app.css.
    var COLORS = {
      default: { light: "#f5f3ee", dark: "#131211" },
      gray: { light: "#eef0f3", dark: "#17181a" },
      prussian: { light: "#f6f0e7", dark: "#0e1720" }
    };

    // Ground colour: Prussian unless another ground is pinned ("default" is
    // the bone paper, which carries no attribute). Applied pre-paint so the
    // ground never flashes a different one first.
    var storedBg = localStorage.getItem("pm:bg");
    var bg = storedBg && COLORS.hasOwnProperty(storedBg) ? storedBg : "prussian";
    if (bg !== "default") {
      document.documentElement.setAttribute("data-bg", bg);
    }

    var t = localStorage.getItem("pm:theme");
    var pinned = t === "light" || t === "dark";
    if (t === "light" || t === "dark") {
      document.documentElement.setAttribute("data-theme", t);
    }
    // A pinned theme overrides both media-scoped metas; any other ground
    // retints each meta within its own scheme. (The static HTML already
    // carries the Prussian ground's colors.)
    if (pinned || bg !== "prussian") {
      var metas = document.querySelectorAll('meta[name="theme-color"]');
      for (var i = 0; i < metas.length; i += 1) {
        var scheme = pinned ? t : ((metas[i].getAttribute("media") || "").indexOf("dark") >= 0 ? "dark" : "light");
        metas[i].setAttribute("content", COLORS[bg][scheme]);
      }
    }
    // Folio, the only skin since Classic retired (a stored "classic" is
    // ignored): derive its palette tokens before first paint. Keep in step
    // with src/folio/tokens.ts and src/lib/skin.ts.
    {
      var PAL = {
        green: ["#14362B", "#F4EFE6", "#A44228"],
        morocco: ["#0F4C5C", "#F2E2CE", "#C84B31"],
        byzantine: ["#361D32", "#F6EBD8", "#C48B28"],
        oldmoney: ["#3B2314", "#F7F1E5", "#1D4E89"],
        mineral: ["#2B3D4F", "#EDE3D2", "#9E363A"],
        nordic: ["#222A35", "#F3DFD1", "#6B7032"],
        prussian: ["#1F3D5A", "#F5E9D7", "#8A2F40"],
        neutral: ["#242424", "#EDEDED", "#2F55C0"],
        spectrum: ["#1F2438", "#F6F4EF", "#B0423F", 1]
      };
      var pid = localStorage.getItem("pm:palette");
      // Unset (never picked) is Spectrum, the default; keep in step with skin.ts.
      var P = PAL[pid] || PAL.spectrum;
      var dark = t === "dark" || (t !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);
      var hx = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); };
      var mx = function (a, b, f) {
        var A = hx(a), B = hx(b);
        return "#" + A.map(function (v, i) { var c = Math.round(v + (B[i] - v) * f).toString(16); return c.length < 2 ? "0" + c : c; }).join("");
      };
      var p = P[0], tt = P[1], a = P[2], k;
      if (!dark) {
        k = { bg: tt, side: mx(tt, p, 0.08), surface: mx(tt, "#ffffff", 0.55), sunken: mx(tt, p, 0.055), line: mx(tt, p, 0.11), line2: mx(tt, p, 0.2), text: p, muted: mx(p, tt, 0.32), ink: p, onInk: tt, accent: a };
      } else {
        var g = mx(p, "#000000", 0.55);
        k = { bg: g, side: mx(p, "#000000", 0.4), surface: mx(p, "#000000", 0.32), sunken: mx(p, "#000000", 0.68), line: mx(g, tt, 0.1), line2: mx(g, tt, 0.2), text: tt, muted: mx(tt, g, 0.36), ink: tt, onInk: mx(p, "#000000", 0.35), accent: mx(a, tt, 0.14) };
      }
      var root = document.documentElement;
      root.setAttribute("data-skin", "folio");
      for (var key in k) root.style.setProperty("--f-" + key, k[key]);
      root.style.setProperty("--f-chroma", P[3] ? "1" : "0");
      root.style.setProperty("--bg", k.bg);
      root.style.setProperty("--surface", k.surface);
      root.style.setProperty("--ink", k.text);
      root.style.setProperty("--muted", k.muted);
      var fm = document.querySelectorAll('meta[name="theme-color"]');
      for (var j = 0; j < fm.length; j += 1) fm[j].setAttribute("content", k.bg);
    }
    // Motion: "reduce" or "full" pinned in Settings, else the device's setting.
    var motion = localStorage.getItem("pm:motion");
    if (motion === "reduce" || motion === "full") document.documentElement.setAttribute("data-motion", motion);
    if (localStorage.getItem("pm:lang") === "zh") {
      document.documentElement.lang = "zh-CN";
    }
    // Meter material (progress bars / heat tiles): flat ("Minimal") unless
    // glass is pinned. Applied pre-paint so the bars never flash the other skin.
    var meters = localStorage.getItem("pm:meterStyle");
    document.documentElement.setAttribute("data-meters", meters === "glass" ? "glass" : "flat");
  } catch (e) {}
})();
