// Served as a file (not inline) because the app's CSP is script-src 'self'.
// A Safari tab goes straight to the sign-in page; a home-screen icon stays here and reads the guidance.
(function () {
  var standalone = (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches)
    || window.navigator.standalone === true;
  if (!standalone) {
    location.replace("/pair");
  }
})();
