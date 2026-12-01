(() => {
  const railLinks = document.querySelectorAll(".ba-rail-link[href]");
  const currentPath = location.pathname;
  for (const link of railLinks) {
    const target = new URL(link.href).pathname;
    if (target !== "/admin/" && currentPath.startsWith(target)) {
      link.classList.add("is-current");
      link.setAttribute("aria-current", "page");
    }
  }

  const sectionFilter = document.querySelector("[data-section-search]");
  const emptyResults = document.querySelector("[data-section-empty]");

  if (sectionFilter) {
    sectionFilter.addEventListener("input", () => {
      const term = sectionFilter.value.trim().toLocaleLowerCase();
      let hasResults = false;
      for (const group of document.querySelectorAll(".ba-app-group")) {
        const matchesGroup = group.querySelector("h3").textContent.toLocaleLowerCase().includes(term);
        let visible = false;
        for (const link of group.querySelectorAll("[data-section-link]")) {
          const label = link.firstChild.textContent.trim().toLocaleLowerCase();
          link.hidden = !matchesGroup && !label.includes(term);
          visible ||= !link.hidden;
        }
        group.hidden = !visible;
        hasResults ||= visible;
      }
      emptyResults.hidden = hasResults;
    });
  }

  for (const trigger of document.querySelectorAll("[data-dialog-open]")) {
    trigger.addEventListener("click", () => {
      const dialog = document.getElementById(trigger.dataset.dialogOpen);
      dialog.showModal();
    });
  }

  for (const dialog of document.querySelectorAll(".ba-drawer")) {
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const bounds = dialog.getBoundingClientRect();
      if (
        event.clientX < bounds.left || event.clientX > bounds.right ||
        event.clientY < bounds.top || event.clientY > bounds.bottom
      ) {
        dialog.close();
      }
    });
  }

  const teacherSelect = document.querySelector("[data-submit-select]");
  if (teacherSelect) {
    teacherSelect.form.querySelector("[data-select-submit]").hidden = true;
    teacherSelect.addEventListener("change", () => teacherSelect.form.requestSubmit());
  }

  const canvas = document.querySelector("[data-academy-chart]");
  const chartData = document.getElementById("academy-chart-data");
  if (!canvas || !chartData || !window.Chart) return;

  const data = JSON.parse(chartData.textContent);
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
  const currency = new Intl.NumberFormat("ru-RU", {
    style: "currency", currency: "RUB", maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  });
  const units = new Intl.NumberFormat("ru-RU", { notation: "compact" });
  const palette = {
    primary: "--accent-bright",
    secondary: "--secondary",
    forecast: "--amber",
  };

  function drawChart(animate) {
    const styles = getComputedStyle(document.body);
    const color = (token) => styles.getPropertyValue(token).trim();
    const context = canvas.getContext("2d");
    const fill = context.createLinearGradient(0, 0, 0, canvas.parentElement.clientHeight);
    fill.addColorStop(0, color("--glow"));
    fill.addColorStop(1, "transparent");
    return new window.Chart(context, {
      type: "line",
      data: {
        labels: data.labels,
        datasets: data.series.map((series) => ({
          label: series.label,
          data: series.values,
          borderColor: color(palette[series.color]),
          backgroundColor: series.color === "primary" ? fill : color(palette[series.color]),
          fill: series.color === "primary",
          borderWidth: series.color === "primary" ? 2.6 : 1.8,
          borderDash: series.dashed ? [5, 5] : [],
          tension: 0.3,
          pointRadius: data.labels.length < 12 ? 2 : 0,
          pointHoverRadius: 4,
        })),
      },
      options: {
        animation: animate && !reduceMotion.matches ? { duration: 200 } : false,
        responsive: true,
        maintainAspectRatio: false,
        interaction: { intersect: false, mode: "index" },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: color("--surface"),
            titleColor: color("--text"),
            bodyColor: color("--text"),
            borderColor: color("--border"),
            borderWidth: 1,
            padding: 10,
            callbacks: {
              label(item) {
                const value = data.money ? currency.format(item.raw / 100) : item.raw;
                return item.dataset.label + ": " + value;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
            border: { display: false },
            ticks: { color: color("--muted"), maxTicksLimit: 7, maxRotation: 0 },
          },
          y: {
            beginAtZero: true,
            grid: { color: color("--border"), drawTicks: false },
            border: { display: false },
            ticks: {
              color: color("--muted"),
              maxTicksLimit: 5,
              precision: 0,
              padding: 7,
              callback: (value) => units.format(data.money ? value / 100 : value),
            },
          },
        },
      },
    });
  }

  drawChart(true);
  canvas.parentElement.nextElementSibling.open = false;
})();
