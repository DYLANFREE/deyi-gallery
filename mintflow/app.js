import { calendarHistory } from "./calendar.js";
import { dailyFlowWindow, formatCompact, formatDate, formatPercent, formatSigned } from "./analytics.js";

const el = (id) => document.getElementById(id);
if (window.self !== window.top) document.documentElement.classList.add("mintflow-embedded");
const palette = {
  supply: "#147c60",
  up: "#15916d",
  down: "#cc5847",
  ink: "#26332d",
  muted: "#62736a",
  grid: "rgba(39,68,52,.13)",
  BTC: "#f7931a",
  ETH: "#627eea",
  issue: "#926630",
};
const chartBase = {
  animation: false,
  grid: { top: 32, right: 24, bottom: 36, left: 62 },
  tooltip: {
    trigger: "axis",
    confine: true,
    backgroundColor: "#fffdf6",
    borderColor: "#b9c5b9",
    borderWidth: 1,
    padding: [10, 12],
    textStyle: { color: palette.ink, fontSize: 12 },
    axisPointer: { type: "line", lineStyle: { color: palette.muted } },
  },
};
let history = null,
  supplyChart,
  flowChart;
let scale = "linear",
  flowDays = 180,
  dailySnapshot = null,
  requestId = 0,
  toastTimer;
const missing = "—";
const amount = (value, digits = 2) => (Number.isFinite(value) ? formatCompact(value, digits) : missing);
const deltaText = (value) => (Number.isFinite(value) ? formatSigned(value).replace(/^-/, "−") : missing);
const percentage = (value) => (Number.isFinite(value) ? formatPercent(value).replace(/^-/, "−") : missing);
const fullNumber = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const escape = (value) =>
  String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const priceText = (price, symbol) =>
  Number.isFinite(price)
    ? new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: "USD",
        maximumFractionDigits: symbol === "BTC" ? 0 : 2,
        minimumFractionDigits: 0,
      }).format(price)
    : missing;
const cutoffLabel = (row) => (row.partial ? "截至 " + formatDate(row.date) : "年末");

function say(message) {
  el("toast").textContent = message;
  el("toast").classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el("toast").classList.remove("is-visible"), 2300);
}

function axisLabels(labels, available) {
  const slots = Math.max(2, Math.floor(available / 46));
  const jump = Math.max(1, Math.ceil((labels.length - 1) / (slots - 1)));
  return {
    fontSize: 10,
    color: palette.muted,
    showMinLabel: true,
    showMaxLabel: true,
    interval: (index) =>
      index === 0 ||
      index === labels.length - 1 ||
      (index % jump === 0 && labels.length - 1 - index >= jump / 2),
  };
}

function axis(name, more = {}) {
  return {
    type: "value",
    name,
    nameTextStyle: { color: palette.muted, fontSize: 10 },
    axisLine: { show: false },
    axisTick: { show: false },
    axisLabel: { color: palette.muted, fontSize: 10, formatter: (v) => amount(v, 0) },
    splitLine: { lineStyle: { color: palette.grid } },
    ...more,
  };
}

function tooltipRow(label, value) {
  return '<div class="tooltip-row"><span>' + escape(label) + "</span><b>" + escape(value) + "</b></div>";
}

function sourceDayUrl(id, date) {
  const start = Date.parse(date + "T00:00:00Z") / 1000;
  return (
    "https://api.coinmarketcap.com/data-api/v3/cryptocurrency/historical?" +
    new URLSearchParams({
      id: String(id),
      convertId: "2781",
      interval: "1d",
      timeStart: String(start),
      timeEnd: String(start + 86399),
    })
  );
}

function sourceValue(label, url, title) {
  const link = document.createElement("a");
  link.href = url;
  link.target = "_blank";
  link.rel = "noreferrer";
  link.textContent = label;
  link.title = title;
  return link;
}

function renderDetails() {
  const rows = [...history.annual].reverse().map((point) => {
    const row = document.createElement("tr"),
      day = document.createElement("th");
    day.scope = "row";
    day.textContent = point.date;
    row.append(day);
    for (const [key, id] of [
      ["usdt", 825],
      ["usdc", 3408],
    ]) {
      const cell = row.insertCell(),
        v = point[key];
      if (v !== null)
        cell.append(
          sourceValue(
            amount(v),
            sourceDayUrl(id, point.date),
            fullNumber.format(v) + " 枚 · 查看当日原始记录"
          )
        );
      else if (key === "usdt" && point.issued !== null) {
        const params = new URLSearchParams({
          assets: "usdt_omni",
          metrics: "SplyCur",
          start_time: point.date,
          end_time: point.date,
        });
        cell.append(
          sourceValue(
            fullNumber.format(point.issued) + " 枚 · 已发行",
            "https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?" + params,
            "Omni 链上已发行量"
          )
        );
      } else cell.textContent = key === "usdc" && point.date < history.usdcLaunch ? "未发行" : missing;
    }
    const total = row.insertCell();
    total.textContent = amount(point.total);
    if (point.total !== null) total.title = fullNumber.format(point.total) + " 美元面值";
    row.insertCell().textContent = deltaText(point.delta);
    return row;
  });
  el("annualRows").replaceChildren(...rows);
}

function renderSummary() {
  const latest = history.annual.at(-1);
  el("observationDate").textContent = formatDate(latest.date, true);
  el("fetchTime").textContent =
    "快照生成于 " + new Date(history.fetchedAt).toLocaleDateString("zh-CN", { timeZone: "Asia/Shanghai" });
  el("sourceStateText").textContent = "按需数据快照";
  el("sourceState").classList.remove("is-stale");
  el("supplyValue").textContent = amount(latest.total, 2);
  el("supplyMeta").textContent = "USDT " + amount(latest.usdt, 2) + " + USDC " + amount(latest.usdc, 2);
  el("signalSentence").textContent =
    history.inception.date.replaceAll("-", ".") +
    "，USDT 在 Omni 首发 " +
    fullNumber.format(history.inception.issued) +
    " 枚。" +
    history.usdcLaunch.replaceAll("-", ".") +
    "，USDC 上线。";
  el("trendReadout").textContent =
    history.annual[0].year +
    " — " +
    latest.year +
    " · " +
    (latest.partial ? "本年截至 " + formatDate(latest.date) : "全年");
}

function supplyTip(params) {
  const point = history.annual[params[0]?.dataIndex];
  if (!point) return "";
  const fields = [
    tooltipRow("USDT 流通", amount(point.usdt)),
    tooltipRow("USDC 流通", point.date < history.usdcLaunch ? "未发行" : amount(point.usdc)),
    tooltipRow("合计流通", amount(point.total)),
    tooltipRow("较上年末", deltaText(point.delta)),
  ];
  if (point.issued !== null)
    fields.unshift(tooltipRow("Omni 链上已发行", fullNumber.format(point.issued) + " 枚"));
  return "<strong>" + point.year + " 年 · " + cutoffLabel(point) + "</strong>" + fields.join("");
}

function renderSupply() {
  const years = history.annual,
    labels = years.map((p) => String(p.year));
  supplyChart.setOption(
    {
      ...chartBase,
      tooltip: { ...chartBase.tooltip, formatter: supplyTip },
      xAxis: {
        type: "category",
        data: labels,
        boundaryGap: false,
        axisLabel: axisLabels(labels, supplyChart.getWidth() - 90),
        axisLine: { lineStyle: { color: palette.grid } },
        axisTick: { show: false },
      },
      yAxis: axis("美元面值", scale === "log" ? { type: "log", logBase: 10 } : { min: 0 }),
      series: [
        {
          name: "USDT + USDC 总供应",
          type: "line",
          smooth: false,
          connectNulls: false,
          symbol: "circle",
          symbolSize: 6,
          lineStyle: { width: 2.6, color: palette.supply },
          itemStyle: { color: palette.supply },
          data: years.map((p) =>
            p.partial && p.total !== null
              ? {
                  value: p.total,
                  symbolSize: 9,
                  itemStyle: { color: "#fafcf8", borderWidth: 2, borderColor: palette.supply },
                }
              : p.total
          ),
        },
        {
          name: "创始年链上已发行",
          type: "scatter",
          symbol: "diamond",
          symbolSize: 10,
          clip: false,
          itemStyle: { color: palette.issue },
          data: years.map((p) => p.issued),
          z: 4,
        },
      ],
    },
    { notMerge: true }
  );
}

function renderFlow(view, snapshot) {
  const { daily, prices } = view;
  el("netChangeLabel").textContent = flowDays + " 天净变化";
  el("netChangeValue").textContent = deltaText(view.net);
  el("netChangeValue").classList.toggle("is-negative", view.net < 0);
  el("netChangeValue").classList.toggle("is-positive", view.net > 0);
  el("netChangeMeta").textContent =
    "较期初 " + percentage(view.rate) + " · 期初 " + amount(view.startSupply, 1);
  const labels = daily.map((p) => p.date);
  const amountAndRate =
    deltaText(view.net) + (view.rate === null ? "" : "（" + percentage(view.rate) + "）");
  el("flowSummary").textContent =
    "近 " +
    flowDays +
    " 天净变化 " +
    amountAndRate +
    (flowDays > 30 && view.monthNet !== null ? " · 近 30 天 " + deltaText(view.monthNet) : "");
  el("flowNote").textContent =
    labels[0] +
    " 至 " +
    view.end +
    "（UTC）。柱为 USDT、USDC 跨链流通供应的每日净变化。BTC、ETH 按各自在窗口内的首个有效收盘价归一为 100。供应来源 DeFiLlama，价格来源 " +
    (snapshot.priceSource?.name || "见日度快照") +
    "。";
  el("priceReadouts").innerHTML = prices
    .map((a) => {
      const last = a.aligned.findLast((p) => Number.isFinite(p.price) && p.price > 0);
      const change = last?.index == null ? null : last.index / 100 - 1;
      const title = last ? a.symbol + " · " + last.date + " 收盘" : a.symbol + " 价格暂缺";
      return (
        '<span title="' +
        escape(title) +
        '" class="price-tag ' +
        a.symbol.toLowerCase() +
        '"><i aria-hidden="true"></i><strong>' +
        a.symbol +
        "</strong><b>" +
        escape(priceText(last?.price, a.symbol)) +
        '</b><small class="' +
        (change > 0 ? "is-positive" : change < 0 ? "is-negative" : "") +
        '">' +
        escape(percentage(change)) +
        "</small></span>"
      );
    })
    .join("");
  if (!prices.length) el("priceReadouts").textContent = "价格暂不可用";
  const lagging = prices.flatMap((asset) => {
    const last = asset.aligned.findLast((point) => point.price > 0);
    if (!last) return [asset.symbol + " 暂缺"];
    return last.date < view.end ? [asset.symbol + " 价格截至 " + last.date] : [];
  });
  if (lagging.length) el("flowNote").textContent += " " + lagging.join("，") + "。";
  const compact = flowChart.getWidth() < 620;
  const series = [
    {
      name: "日度净铸造 / 净销毁",
      type: "bar",
      yAxisIndex: 0,
      barMaxWidth: 14,
      data: daily.map((p) =>
        p.delta === null
          ? null
          : {
              value: p.delta,
              itemStyle: { color: p.delta >= 0 ? palette.up : palette.down, opacity: 0.84 },
            }
      ),
      markLine: {
        silent: true,
        symbol: "none",
        label: { show: false },
        data: [{ yAxis: 0 }],
        lineStyle: { color: palette.muted, type: "dashed" },
      },
    },
    ...prices.map((a) => ({
      name: a.symbol,
      type: "line",
      yAxisIndex: 1,
      data: a.aligned.map((day) => day.index),
      symbol: "none",
      connectNulls: false,
      smooth: 0.12,
      lineStyle: { width: compact ? 1.8 : 2.3, color: palette[a.symbol] },
      itemStyle: { color: palette[a.symbol] },
      z: 5,
    })),
  ];
  const width = flowChart.getWidth(),
    left = compact ? 58 : 74,
    right = compact ? 48 : 62;
  flowChart.setOption(
    {
      ...chartBase,
      grid: { ...chartBase.grid, left, right },
      tooltip: {
        ...chartBase.tooltip,
        formatter: (params) => {
          const index = params[0]?.dataIndex,
            point = daily[index];
          if (!point) return "";
          const pricesAtDate = prices
            .map((a) => {
              const q = a.aligned[index],
                change = q.index === null ? null : q.index / 100 - 1;
              return tooltipRow(
                a.symbol + " 收盘",
                priceText(q.price, a.symbol) + (change === null ? "" : " · " + percentage(change))
              );
            })
            .join("");
          return (
            "<strong>" +
            escape(formatDate(point.date, true)) +
            "</strong>" +
            pricesAtDate +
            tooltipRow("合计日净变化", deltaText(point.delta)) +
            tooltipRow("USDT", deltaText(point.usdtDelta)) +
            tooltipRow("USDC", deltaText(point.usdcDelta))
          );
        },
      },
      xAxis: {
        type: "category",
        data: labels,
        boundaryGap: true,
        axisTick: { show: false },
        axisLine: { lineStyle: { color: palette.grid } },
        axisLabel: {
          ...axisLabels(labels, width - left - right),
          formatter: (v) => v.slice(5).replace("-", "/"),
        },
      },
      yAxis: [
        axis(compact ? "日净变化" : "USDT + USDC 日净变化", {
          nameTextStyle: { align: "left", color: palette.muted, fontSize: 10 },
        }),
        axis(compact ? "价格指数" : "价格指数 · 期初=100", {
          nameTextStyle: { align: "right", color: palette.muted, fontSize: 10 },
          scale: true,
          splitLine: { show: false },
          axisLabel: { color: palette.muted, fontSize: 10, formatter: (v) => Math.round(v) },
        }),
      ],
      series,
    },
    { notMerge: true }
  );
}

function showAnnualSnapshot(snapshot) {
  if (!window.echarts) throw new Error("图表组件未能载入");
  history = calendarHistory(snapshot);
  if (!supplyChart) supplyChart = window.echarts.init(el("supplyChart"));
  renderSummary();
  renderDetails();
  renderSupply();
}

function showDailySnapshot(snapshot) {
  if (!window.echarts) throw new Error("图表组件未能载入");
  const view = dailyFlowWindow(snapshot, flowDays);
  if (!flowChart) flowChart = window.echarts.init(el("flowChart"));
  renderFlow(view, snapshot);
  dailySnapshot = snapshot;
  for (const button of el("rangeControl").querySelectorAll("button")) button.disabled = false;
}

async function loadSnapshot(manual = false) {
  const requested = ++requestId;
  el("refreshButton").disabled = true;
  if (!history && !dailySnapshot) el("loadingLayer").classList.remove("is-hidden");
  async function update(url, previous, show) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("HTTP " + res.status);
    const next = await res.json();
    if (requested !== requestId) return;
    if (previous && next.latestObservation < previous.latestObservation) throw new Error("较旧的快照");
    if (
      !previous ||
      previous.fetchedAt !== next.fetchedAt ||
      previous.latestObservation !== next.latestObservation
    )
      show(next);
    el("loadingLayer").classList.add("is-hidden");
  }
  const [annual, daily] = await Promise.allSettled([
    update(document.body.dataset.dataUrl, history, showAnnualSnapshot),
    update(new URL("./data/cache.json", import.meta.url), dailySnapshot, showDailySnapshot),
  ]);
  if (requested !== requestId) return;
  const problems = [];
  if (annual.status === "rejected")
    problems.push(history ? "年度趋势显示上次成功载入的数据。" : "年度趋势暂时无法载入。");
  if (daily.status === "rejected")
    problems.push(dailySnapshot ? "日度铸造显示上次成功载入的数据。" : "日度铸造暂时无法载入。");
  if (annual.status === "rejected" && !history) el("signalSentence").textContent = "年度总量快照暂时无法载入。";
  if (daily.status === "rejected" && !dailySnapshot) el("flowSummary").textContent = "日度铸造快照暂时无法载入。";
  el("errorText").textContent = problems.join(" ");
  el("errorBanner").hidden = problems.length === 0;
  el("sourceStateText").textContent = problems.length ? "快照需要重载" : "按需数据快照";
  el("sourceState").classList.toggle("is-stale", problems.length > 0);
  el("loadingLayer").classList.add("is-hidden");
  el("refreshButton").disabled = false;
  if (manual && !problems.length) say("已重新载入公开数据快照");
}

el("supplyScale").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-scale]");
  if (!button || !history) return;
  scale = button.dataset.scale;
  for (const item of el("supplyScale").querySelectorAll("button")) {
    item.classList.toggle("is-active", item === button);
    item.setAttribute("aria-pressed", String(item === button));
  }
  renderSupply();
});
el("rangeControl").addEventListener("click", (event) => {
  const button = event.target.closest("button[data-range]");
  if (!button || !dailySnapshot) return;
  flowDays = Number(button.dataset.range);
  renderFlow(dailyFlowWindow(dailySnapshot, flowDays), dailySnapshot);
  for (const item of el("rangeControl").querySelectorAll("button")) {
    item.classList.toggle("is-active", item === button);
    item.setAttribute("aria-pressed", String(item === button));
  }
});
el("refreshButton").addEventListener("click", () => loadSnapshot(true));
el("retryButton").addEventListener("click", () => loadSnapshot(true));
el("methodButton").addEventListener("click", () => el("methodDialog").showModal());
el("closeMethodButton").addEventListener("click", () => el("methodDialog").close());
el("methodDialog").addEventListener("click", (event) => {
  if (event.target === el("methodDialog")) el("methodDialog").close();
});
let resizeFrame;
window.addEventListener("resize", () => {
  cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    if (history) {
      supplyChart.resize();
      renderSupply();
    }
    if (dailySnapshot) {
      flowChart.resize();
      renderFlow(dailyFlowWindow(dailySnapshot, flowDays), dailySnapshot);
    }
  });
});
window.lucide?.createIcons({ attrs: { "stroke-width": 1.8 } });
loadSnapshot();
setInterval(
  () => {
    if (!document.hidden) loadSnapshot();
  },
  5 * 60 * 1000
);
