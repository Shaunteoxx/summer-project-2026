// Adds the Google Fonts stylesheet without blocking first paint (see index.html).
// A stylesheet inserted by script is not render-blocking; display=swap shows
// the fallback face until the font files arrive.
(function () {
  var link = document.createElement("link");
  link.rel = "stylesheet";
  link.href =
    "https://fonts.googleapis.com/css2?family=Geist:wght@300;400;500;600&family=Geist+Mono:wght@400;500&display=swap";
  document.head.appendChild(link);
})();
