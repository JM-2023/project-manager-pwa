// Apply the pinned theme and the skin before first paint, so the page never
// flashes the wrong one. "system" (or unset) falls through to
// prefers-color-scheme. Same for the UI language ("en" is the default;
// i18n.tsx re-applies after hydration).
// Lives as an external file (not inline) so the CSP can stay 'self'-only.
(function () {
  try {
    var root = document.documentElement;
    var t = localStorage.getItem("pm:theme");
    if (t === "light" || t === "dark") root.setAttribute("data-theme", t);
    var dark = t === "dark" || (t !== "light" && window.matchMedia("(prefers-color-scheme: dark)").matches);

    // The skin: Soft Glass (the default, and where a stored skin that has gone
    // lands) until Spectrum is picked. The first frame's tokens only; keep
    // in step with src/folio/tokens.ts and src/lib/skin.ts.
    var glass = localStorage.getItem("pm:palette") !== "spectrum";
    var hx = function (h) { return [1, 3, 5].map(function (i) { return parseInt(h.slice(i, i + 2), 16); }); };
    var mx = function (a, b, f) {
      var A = hx(a), B = hx(b);
      return "#" + A.map(function (v, i) { var c = Math.round(v + (B[i] - v) * f).toString(16); return c.length < 2 ? "0" + c : c; }).join("");
    };
    var k;
    if (glass) {
      k = dark
        ? { bg: "#0b0b0f", side: "#0b0b0f", surface: "#1c1c21", sunken: "#26262c", line: "#2b2b31", line2: "#44434c", text: "#ffffff", muted: "#9d9ca6", ink: "#ffffff", onInk: "#000000", accent: "#fb9ae9" }
        : { bg: "#f2f1f6", side: "#f2f1f6", surface: "#ffffff", sunken: "#e9e8ef", line: "#e5e4e9", line2: "#d3d2da", text: "#000000", muted: "#6e6d73", ink: "#000000", onInk: "#ffffff", accent: "#a82c92" };
    } else {
      var p = "#1F2438", tt = "#F6F4EF", a = "#B0423F";
      if (!dark) {
        k = { bg: tt, side: mx(tt, p, 0.08), surface: mx(tt, "#ffffff", 0.55), sunken: mx(tt, p, 0.055), line: mx(tt, p, 0.11), line2: mx(tt, p, 0.2), text: p, muted: mx(p, tt, 0.32), ink: p, onInk: tt, accent: a };
      } else {
        var g = mx(p, "#000000", 0.55);
        k = { bg: g, side: mx(p, "#000000", 0.4), surface: mx(p, "#000000", 0.32), sunken: mx(p, "#000000", 0.68), line: mx(g, tt, 0.1), line2: mx(g, tt, 0.2), text: tt, muted: mx(tt, g, 0.36), ink: tt, onInk: mx(p, "#000000", 0.35), accent: mx(a, tt, 0.14) };
      }
    }
    root.setAttribute("data-skin", "folio");
    root.setAttribute("data-palette", glass ? "glass" : "spectrum");
    for (var key in k) root.style.setProperty("--f-" + key, k[key]);
    root.style.setProperty("--f-chroma", "1");
    root.style.setProperty("--f-env", glass ? "1" : "0");
    root.style.setProperty("--bg", k.bg);
    root.style.setProperty("--surface", k.surface);
    root.style.setProperty("--ink", k.text);
    root.style.setProperty("--muted", k.muted);
    var metas = document.querySelectorAll('meta[name="theme-color"]');
    for (var j = 0; j < metas.length; j += 1) metas[j].setAttribute("content", k.bg);

    // Motion: "reduce" or "full" pinned in Settings, else the device's setting.
    var motion = localStorage.getItem("pm:motion");
    if (motion === "reduce" || motion === "full") root.setAttribute("data-motion", motion);
    if (localStorage.getItem("pm:lang") === "zh") root.lang = "zh-CN";
  } catch (e) {}
})();
