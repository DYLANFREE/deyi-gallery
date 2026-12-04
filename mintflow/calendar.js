// Turn the dated source snapshot into comparable UTC observations. A missing quote stays missing.
const utcDay = 86_400_000;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;
const positive = (value) => Number.isFinite(value) && value > 0;

function dateValue(date) {
  if (typeof date !== "string" || !isoDate.test(date)) throw new Error("日期格式有误");
  const time = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(time) || new Date(time).toISOString().slice(0, 10) !== date) {
    throw new Error("快照日期无效");
  }
  return time;
}

function compare(point, previous) {
  if (point.total === null || previous?.total == null) {
    return { ...point, delta: null, usdtDelta: null, usdcDelta: null, rate: null };
  }
  const delta = point.total - previous.total;
  return {
    ...point,
    delta,
    usdtDelta: point.usdt - previous.usdt,
    usdcDelta: point.usdcCounted - previous.usdcCounted,
    rate: delta / previous.total,
  };
}

export function calendarHistory(snapshot) {
  const { inception, latestObservation, usdcLaunch, days } = snapshot;
  if (
    snapshot.schemaVersion !== 1 ||
    typeof snapshot.fetchedAt !== "string" ||
    !Number.isFinite(Date.parse(snapshot.fetchedAt)) ||
    !Array.isArray(days) ||
    !days.length ||
    snapshot.columns?.join() !== "utcDate,usdtCirculating,usdcCirculating,btcCloseUSD,ethCloseUSD" ||
    !inception ||
    !positive(inception.issued) ||
    !positive(inception.yearEndIssued) ||
    days[0]?.[0] !== inception.date ||
    days.at(-1)?.[0] !== latestObservation
  ) {
    throw new Error("快照的历史区间不完整");
  }
  dateValue(usdcLaunch);
  dateValue(inception.date);
  if (inception.yearEndDate !== inception.date.slice(0, 4) + "-12-31" || usdcLaunch < inception.date) {
    throw new Error("发行时间记录无效");
  }
  let previousTime = null,
    previous = null;
  const byYear = new Map();
  for (const row of days) {
    if (!Array.isArray(row) || row.length !== 5 || !row.slice(1).every((v) => v === null || positive(v))) {
      throw new Error("供应或价格记录无效");
    }
    const [date, usdt, observedUsdc, btc, eth] = row;
    const time = dateValue(date);
    if (previousTime !== null && time <= previousTime) throw new Error("日线顺序无效");
    const usdc = date < usdcLaunch ? null : observedUsdc;
    const usdcCounted = date < usdcLaunch ? 0 : usdc;
    const total = usdt !== null && usdcCounted !== null ? usdt + usdcCounted : null;
    const year = Number(date.slice(0, 4));
    const point = { date, year, usdt, usdc, usdcCounted, total, btc, eth };
    if (!byYear.has(year)) byYear.set(year, []);
    byYear
      .get(year)
      .push(compare(point, previousTime !== null && time - previousTime === utcDay ? previous : null));
    previous = point;
    previousTime = time;
  }

  const annual = [],
    firstYear = Number(inception.date.slice(0, 4)),
    lastYear = previous.year;
  for (let year = firstYear; year <= lastYear; year++) {
    const date = year === lastYear ? latestObservation : year + "-12-31";
    const closing = byYear.get(year)?.at(-1);
    // Do not turn a midyear reading or a carry-forward into a December 31 close.
    const point =
      closing?.date === date
        ? closing
        : { date, year, usdt: null, usdc: null, usdcCounted: null, total: null, btc: null, eth: null };
    annual.push({
      ...compare(point, annual.at(-1)),
      partial: !date.endsWith("-12-31"),
      issued: date === inception.yearEndDate ? inception.yearEndIssued : null,
    });
  }
  if (annual.at(-1).total === null) throw new Error("最新一天缺少完整的流通量");
  return { annual, byYear, inception, usdcLaunch, latestObservation, fetchedAt: snapshot.fetchedAt };
}

// Both price lines share a real observation and the same 100-point starting value.
export function priceComparison(rows) {
  const first = rows.find((p) => positive(p.btc) && positive(p.eth));
  const assets = ["btc", "eth"].map((key) => ({
    symbol: key.toUpperCase(),
    endPrice: rows.at(-1)?.[key] ?? null,
    values: rows.map((p) =>
      first && p.date >= first.date && positive(p[key]) ? (p[key] / first[key]) * 100 : null
    ),
  }));
  return { baseDate: first?.date ?? null, assets };
}
