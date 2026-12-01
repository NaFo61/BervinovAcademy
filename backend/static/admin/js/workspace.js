(function () {
  var root = document.documentElement;
  var lastFocus = null;

  function showStory(id) {
    document.querySelectorAll(".ba-story").forEach(function (node) {
      node.hidden = node.getAttribute("data-story") !== id;
    });
    document.querySelectorAll(".ba-row").forEach(function (row) {
      row.classList.toggle("is-selected", row.getAttribute("data-open") === id);
    });
  }

  function openPanel(id, trigger) {
    lastFocus = trigger || document.activeElement;
    root.dataset.panel = "open";
    root.dataset.who = id;
    showStory(id);
    var panel = document.getElementById("ba-detail");
    if (panel) {
      panel.focus();
    }
  }

  function closePanel() {
    if (root.dataset.panel !== "open") {
      return;
    }
    root.dataset.panel = "";
    document.querySelectorAll(".ba-row").forEach(function (row) {
      row.classList.remove("is-selected");
    });
    if (lastFocus && typeof lastFocus.focus === "function") {
      lastFocus.focus();
    }
  }

  document.querySelectorAll("[data-open]").forEach(function (row) {
    row.addEventListener("click", function () {
      openPanel(row.getAttribute("data-open"), row);
    });
  });

  var closer = document.getElementById("ba-close");
  if (closer) {
    closer.addEventListener("click", closePanel);
  }

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      closePanel();
    }
  });

  var queue = document.getElementById("ba-queue");
  if (queue) {
    queue.addEventListener("click", function () {
      var first = document.querySelector("[data-open]");
      if (first) {
        openPanel(first.getAttribute("data-open"), first);
      }
    });
  }

  document.querySelectorAll("[data-ba-theme]").forEach(function (button) {
    button.addEventListener("click", function () {
      var html = document.documentElement;
      var next = html.classList.contains("dark") ? "light" : "dark";
      if (window.Alpine && typeof Alpine.$data === "function") {
        Alpine.$data(html).adminTheme = next;
      }
      html.classList.toggle("dark", next === "dark");
    });
  });

  var expand = document.getElementById("ba-expand");
  var rail = document.getElementById("ba-rail");
  if (expand && rail) {
    expand.addEventListener("click", function () {
      var open = rail.classList.toggle("is-expanded");
      expand.setAttribute("aria-expanded", open ? "true" : "false");
      expand.setAttribute(
        "aria-label",
        open ? "Свернуть меню" : "Развернуть меню"
      );
    });
  }
})();
