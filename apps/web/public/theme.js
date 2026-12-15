// Apply theme and language before the first paint to avoid flashing
(function () {
  try {
    var l = localStorage.getItem("lang");
    document.documentElement.lang = l === "de" || l === "en" ? l : navigator.language.toLowerCase().indexOf("de") === 0 ? "de" : "en";
  } catch (e) {}
  var t = "system";
  try { t = localStorage.getItem("theme") || "system"; } catch (e) {}
  var dark = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
})();
