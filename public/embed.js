/*
 * Ultron chat embed. Add to any allowed site:
 *   <script src="https://YOUR-WORKER-DOMAIN/embed.js" data-lang="ar" data-color="#2563eb" async></script>
 * data-lang: "en" or "ar" (optional, defaults to the browser language)
 * data-color: launcher button color (optional)
 */
(function () {
  if (window.__ultronChatLoaded) return;
  window.__ultronChatLoaded = true;

  var script = document.currentScript;
  var origin = new URL(script.src).origin;
  var lang = script.getAttribute("data-lang") || "";
  var color = script.getAttribute("data-color") || "#2563eb";
  var rtl = lang === "ar" || (!lang && (navigator.language || "").toLowerCase().indexOf("ar") === 0);
  var side = rtl ? "left" : "right";

  var button = document.createElement("button");
  button.type = "button";
  button.setAttribute("aria-label", rtl ? "فتح المحادثة" : "Open chat");
  button.innerHTML =
    '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>';
  button.style.cssText =
    "position:fixed;bottom:20px;" + side + ":20px;width:56px;height:56px;border-radius:50%;border:0;" +
    "background:" + color + ";color:#fff;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.25);" +
    "z-index:2147483646;display:flex;align-items:center;justify-content:center;";

  var frame = null;

  function open() {
    if (!frame) {
      frame = document.createElement("iframe");
      frame.src = origin + "/widget" + (lang ? "?lang=" + encodeURIComponent(lang) : "");
      frame.title = "Chat";
      frame.setAttribute("allow", "clipboard-write");
      frame.style.cssText =
        "position:fixed;bottom:88px;" + side + ":20px;width:380px;height:600px;" +
        "max-width:calc(100vw - 40px);max-height:calc(100vh - 110px);border:0;border-radius:16px;" +
        "box-shadow:0 10px 40px rgba(0,0,0,.25);z-index:2147483647;background:#fff;";
      document.body.appendChild(frame);
    }
    frame.style.display = "block";
  }

  function close() {
    if (frame) frame.style.display = "none";
  }

  button.addEventListener("click", function () {
    if (frame && frame.style.display !== "none") close();
    else open();
  });

  window.addEventListener("message", function (e) {
    if (e.origin === origin && e.data && e.data.type === "ultron:close") close();
  });

  if (document.body) document.body.appendChild(button);
  else document.addEventListener("DOMContentLoaded", function () { document.body.appendChild(button); });
})();
