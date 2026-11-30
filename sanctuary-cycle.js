// The desk and the full tool share the observed daily series, halving boundaries and UTC updater.
(() => {
  'use strict';
  const model = window.BitcoinCycleModel, seasons = window.BitcoinSeasons, d3 = window.d3;
  const svg = d3.select('#cycle'), readout = document.querySelector('#readout');
  const colors = ['var(--blue)', 'var(--amber)', 'var(--green)', 'var(--rose)'];
  const bandColors = {春: 'var(--green)', 夏: 'var(--amber)', 秋: 'var(--rose)', 冬: 'var(--blue)'};
  const paper = new URLSearchParams(location.search).has('paper');
  document.documentElement.classList.toggle('paper', paper);
  let cycles, selected, lastOffset, x, y, bottom, cursor;
  const top = 16;

  function read(offset) {
    selected = Math.min(lastOffset, Math.max(0, Math.round(offset)));
    document.querySelector('#day').textContent = '减半后第 ' + selected + ' 天';
    const calendar = seasons.isCalendar();
    const readings = cycles.map((cycle, index) => {
      const point = model.pointAt(cycle, selected);
      const season = point && (calendar ? seasons.seasonForYear(seasons.toYear(point.day)) : model.seasonAt(selected));
      const span = document.createElement('span'), label = document.createElement('b');
      label.style.color = colors[index]; label.textContent = cycle.year + ' ';
      span.append(label, point ? point.multiple.toFixed(2) + '× · ' + season : '—');
      span.title = point ? model.iso(point.day) + ' · $' + point.price.toLocaleString('en-US') : '无当日收盘';
      if (paper) {
        const detail = document.createElement('small');
        detail.textContent = point ? span.title : cycle.complete ? '该轮已结束' : '尚无当日数据';
        span.append(detail);
      }
      return span;
    });
    readout.replaceChildren(...readings);
    cursor.selectAll('*').remove();
    cursor.append('line').attr('x1', x(selected)).attr('x2', x(selected)).attr('y1', top).attr('y2', bottom)
      .attr('stroke', 'var(--muted)').attr('stroke-dasharray', '2 3');
    cycles.forEach((cycle, index) => {
      const point = model.pointAt(cycle, selected);
      if (point) cursor.append('circle').attr('cx', x(selected)).attr('cy', y(point.multiple)).attr('r', 2.4).attr('fill', colors[index]);
    });
  }

  function draw() {
    const {width, height} = svg.node().getBoundingClientRect();
    if (width < 2 || height < 30) return;
    const calendar = seasons.isCalendar();
    const largeAxes = width > 600 || (paper && width >= 420);
    const left = largeAxes ? 45 : 34, right = width - 6;
    bottom = height - (largeAxes ? 29 : 23);
    const points = cycles.flatMap(cycle => cycle.points.map(point => point.multiple));
    x = d3.scaleLinear().domain([0, lastOffset + 1]).range([left, right]);
    y = d3.scaleLog().domain([Math.min(.5, d3.min(points) * .9), Math.max(100, d3.max(points) * 1.12)]).range([bottom, top]);
    svg.attr('viewBox', '0 0 ' + width + ' ' + height).selectAll('*').remove();
    const text = (px, py, value, anchor='middle', color='var(--muted)') => svg.append('text')
      .attr('x', px).attr('y', py).attr('text-anchor', anchor).attr('fill', color)
      .style('font-size', largeAxes ? '12px' : '9px').text(value);
    const reference = cycles.at(-1).halving.day;
    const bands = calendar ? seasons.calendarBands(reference, reference + lastOffset + 1)
      .map(band => ({...band, start:band.start - reference, end:band.end - reference})) : model.seasons;
    for (const band of bands) {
      const start = x(Math.max(0, band.start)), end = x(Math.min(band.end ?? lastOffset + 1, lastOffset + 1));
      svg.append('rect').attr('data-season', band.name).attr('x', start).attr('y', top)
        .attr('width', end - start).attr('height', bottom - top).attr('fill', bandColors[band.name]).attr('opacity', .10);
      if (end - start > 16) text((start + end) / 2, 11, (calendar && end - start > 60 ? band.year + ' ' : '') + band.name);
    }
    const ticks = height < 115 ? [.5,1,10,100] : height < 190 ? [.5,1,5,20,100] : [.5,1,2,5,10,20,50,100];
    for (const tick of ticks) {
      svg.append('line').attr('x1', left).attr('x2', right).attr('y1', y(tick)).attr('y2', y(tick))
        .attr('stroke', 'var(--grid)').attr('stroke-dasharray', tick === 1 ? null : '2 3');
      if (tick === 1 && y(.5) - y(1) < (largeAxes ? 16 : 12)) continue;
      text(left - 4, y(tick) + 3, tick + '×', 'end');
    }
    const dateY = height - (largeAxes ? 5 : 4);
    text(left - 2, dateY, '减半日', 'start');
    for (const tick of [365,730,1095,lastOffset]) text(x(tick), dateY, tick + '天', tick === lastOffset ? 'end' : 'middle');
    const line = d3.line().x(point => x(point.offset)).y(point => y(point.multiple));
    cycles.forEach((cycle, index) => {
      svg.append('path').attr('class','cycle-line').attr('data-year',cycle.year).attr('d', line(cycle.points))
        .attr('fill','none').attr('stroke',colors[index]).attr('stroke-width',paper ? 1.7 : 1.25)
        .attr('stroke-dasharray', cycle.complete ? null : '4 2').attr('stroke-linejoin','round');
    });
    cursor = svg.append('g').attr('pointer-events','none');
    read(selected);
  }

  function update() {
    const history = window.BTC_HISTORY;
    cycles = model.buildCycles(history);
    lastOffset = Math.max(...cycles.map(c => c.points.at(-1).offset));
    selected ??= cycles.at(-1).points.at(-1).offset;
    const time = document.querySelector('#snapshot-through');
    time.dateTime = time.textContent = history.meta.priceThrough;
    draw();
  }
  svg.on('pointermove pointerdown', event => { if (x) read(x.invert(d3.pointer(event)[0])); });
  svg.on('keydown', event => {
    if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
    event.preventDefault();
    read(event.key === 'Home' ? 0 : event.key === 'End' ? lastOffset : selected + (event.key === 'ArrowLeft' ? -1 : 1));
  });
  new ResizeObserver(draw).observe(svg.node());
  window.addEventListener('hashchange', draw);
  document.addEventListener('bitcoin-data-change', update);
  update();
  window.BitcoinDailyReader.start();
})();
