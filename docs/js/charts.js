(function (root) {
  "use strict";

  const PALETTE = {
    teal: "#0F766E",
    tealSoft: "rgba(15, 118, 110, 0.78)",
    tealFill: "rgba(15, 118, 110, 0.14)",
    slate: "#334155",
    slateSoft: "rgba(51, 65, 85, 0.72)",
    emerald: "#15803D",
    emeraldLine: "#047857",
    amber: "#B45309",
    amberSoft: "rgba(180, 83, 9, 0.80)",
    rose: "#BE123C",
    roseSoft: "rgba(190, 18, 60, 0.78)",
    grid: "#E2E8F0",
    tick: "#5B6878",
  };

  const instances = {};

  function destroyChart(id) {
    if (instances[id]) {
      instances[id].destroy();
      delete instances[id];
    }
  }

  function compactMoney(value, sym) {
    const abs = Math.abs(value);
    const sign = value < 0 ? "-" : "";
    if (abs >= 1000000) return `${sign}${sym}${(abs / 1000000).toFixed(1)}M`;
    if (abs >= 1000) return `${sign}${sym}${(abs / 1000).toFixed(abs >= 10000 ? 0 : 1)}k`;
    return `${sign}${sym}${abs.toFixed(0)}`;
  }

  function fullMoney(value, sym) {
    const abs = Math.abs(Number(value || 0));
    const sign = Number(value) < 0 ? "-" : "";
    return `${sign}${sym}${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  }

  function configureDefaults() {
    if (typeof Chart === "undefined") return;
    Chart.defaults.font.family = '"Inter", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    Chart.defaults.font.size = 12;
    Chart.defaults.color = PALETTE.tick;
    Chart.defaults.animation.duration = 260;
    Chart.defaults.plugins.tooltip.backgroundColor = "#0F172A";
    Chart.defaults.plugins.tooltip.titleFont = { weight: "700", size: 12.5 };
    Chart.defaults.plugins.tooltip.padding = 10;
    Chart.defaults.plugins.tooltip.cornerRadius = 8;
  }

  function renderMonthlyChart(canvasId, monthly, sym) {
    destroyChart(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === "undefined") return;

    instances[canvasId] = new Chart(canvas, {
      type: "bar",
      data: {
        labels: monthly.map((m) => m.label),
        datasets: [
          {
            label: "Net Sales",
            data: monthly.map((m) => m.net_sales),
            backgroundColor: PALETTE.tealSoft,
            hoverBackgroundColor: PALETTE.teal,
            borderRadius: 6,
            maxBarThickness: 38,
            order: 2,
          },
          {
            label: "Profit",
            type: "line",
            data: monthly.map((m) => m.profit),
            borderColor: PALETTE.amber,
            backgroundColor: PALETTE.amber,
            borderWidth: 2.5,
            pointRadius: 3.5,
            pointHoverRadius: 5.5,
            tension: 0.25,
            fill: false,
            order: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", align: "end", labels: { boxWidth: 12, usePointStyle: true, pointStyle: "circle" } },
          tooltip: {
            callbacks: {
              label(ctx) {
                return ` ${ctx.dataset.label}: ${fullMoney(ctx.parsed.y, sym)}`;
              },
              afterBody(items) {
                const idx = items[0].dataIndex;
                const row = monthly[idx];
                const lines = [];
                if (row.mom_growth !== null && row.mom_growth !== undefined) {
                  const sign = row.mom_growth >= 0 ? "+" : "";
                  lines.push(` MoM Growth: ${sign}${(row.mom_growth * 100).toFixed(1)}%`);
                }
                lines.push(` Delivered Orders: ${row.orders.toLocaleString("en-US")}`);
                lines.push(` Return Rate: ${(row.return_rate * 100).toFixed(1)}%`);
                return lines;
              },
            },
          },
        },
        scales: {
          x: {
            grid: { display: false },
          },
          y: {
            beginAtZero: true,
            grid: { color: PALETTE.grid },
            ticks: {
              callback(value) {
                return compactMoney(value, sym);
              },
            },
          },
        },
      },
    });
  }

  function renderHorizontalBarChart(canvasId, items, sym, colorNet, colorProfit) {
    destroyChart(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === "undefined") return;

    instances[canvasId] = new Chart(canvas, {
      type: "bar",
      data: {
        labels: items.map((x) => x.name),
        datasets: [
          {
            label: "Net Sales",
            data: items.map((x) => x.net_sales),
            backgroundColor: colorNet || PALETTE.tealSoft,
            borderRadius: 5,
            maxBarThickness: 22,
          },
          {
            label: "Profit",
            data: items.map((x) => x.profit),
            backgroundColor: colorProfit || "rgba(51, 65, 85, 0.55)",
            borderRadius: 5,
            maxBarThickness: 22,
          },
        ],
      },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", align: "end", labels: { boxWidth: 12, usePointStyle: true, pointStyle: "circle" } },
          tooltip: {
            callbacks: {
              label(ctx) {
                return ` ${ctx.dataset.label}: ${fullMoney(ctx.parsed.x, sym)}`;
              },
              afterBody(tooltipItems) {
                const idx = tooltipItems[0].dataIndex;
                const row = items[idx];
                return [
                  ` Orders: ${row.orders.toLocaleString("en-US")}`,
                  ` Return Rate: ${(row.return_rate * 100).toFixed(1)}%`,
                ];
              },
            },
          },
        },
        scales: {
          x: {
            beginAtZero: true,
            grid: { color: PALETTE.grid },
            ticks: {
              callback(value) {
                return compactMoney(value, sym);
              },
            },
          },
          y: {
            grid: { display: false },
          },
        },
      },
    });
  }

  function renderChannelChart(canvasId, channels, sym) {
    destroyChart(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === "undefined") return;

    const colors = [PALETTE.teal, "#0284C7", PALETTE.amber, PALETTE.slate];
    instances[canvasId] = new Chart(canvas, {
      type: "bar",
      data: {
        labels: channels.map((c) => c.name),
        datasets: [
          {
            label: "Net Sales",
            data: channels.map((c) => c.net_sales),
            backgroundColor: channels.map((_, idx) => colors[idx % colors.length]),
            borderRadius: 6,
            maxBarThickness: 48,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              label(ctx) {
                return ` Net Sales: ${fullMoney(ctx.parsed.y, sym)}`;
              },
              afterBody(items) {
                const c = channels[items[0].dataIndex];
                return [
                  ` Profit: ${fullMoney(c.profit, sym)}`,
                  ` Orders: ${c.orders.toLocaleString("en-US")}`,
                  ` AOV: ${fullMoney(c.aov, sym)}`,
                  ` Return Rate: ${(c.return_rate * 100).toFixed(1)}%`,
                ];
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: PALETTE.grid },
            ticks: {
              callback(v) {
                return compactMoney(v, sym);
              },
            },
          },
        },
      },
    });
  }

  function renderReturnRateChart(canvasId, items, storeAvgRate) {
    destroyChart(canvasId);
    const canvas = document.getElementById(canvasId);
    if (!canvas || typeof Chart === "undefined") return;

    const avgPct = Number((storeAvgRate * 100).toFixed(2));
    instances[canvasId] = new Chart(canvas, {
      type: "bar",
      data: {
        labels: items.map((x) => x.name),
        datasets: [
          {
            label: "Return Rate (%)",
            data: items.map((x) => Number((x.return_rate * 100).toFixed(2))),
            backgroundColor: items.map((x) =>
              x.return_rate > storeAvgRate * 1.12 ? PALETTE.roseSoft : "rgba(15, 118, 110, 0.72)"
            ),
            borderRadius: 6,
            maxBarThickness: 44,
            order: 2,
          },
          {
            label: `Store Avg (${avgPct.toFixed(1)}%)`,
            type: "line",
            data: items.map(() => avgPct),
            borderColor: PALETTE.slate,
            borderDash: [5, 5],
            borderWidth: 2,
            pointRadius: 0,
            fill: false,
            order: 1,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { position: "top", align: "end", labels: { boxWidth: 12, usePointStyle: true, pointStyle: "circle" } },
          tooltip: {
            callbacks: {
              label(ctx) {
                return ` ${ctx.dataset.label}: ${ctx.parsed.y.toFixed(1)}%`;
              },
              afterBody(tooltipItems) {
                const row = items[tooltipItems[0].dataIndex];
                return [
                  ` Returned Orders: ${row.returned_orders.toLocaleString("en-US")}`,
                  ` Delivered Orders: ${row.orders.toLocaleString("en-US")}`,
                ];
              },
            },
          },
        },
        scales: {
          x: { grid: { display: false } },
          y: {
            beginAtZero: true,
            grid: { color: PALETTE.grid },
            ticks: {
              callback(v) {
                return `${v}%`;
              },
            },
          },
        },
      },
    });
  }

  configureDefaults();

  root.SellerCharts = {
    renderMonthlyChart,
    renderHorizontalBarChart,
    renderChannelChart,
    renderReturnRateChart,
  };
})(typeof globalThis !== "undefined" ? globalThis : this);
