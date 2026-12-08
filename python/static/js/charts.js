/* Hand-rendered SVG charts.
 *
 * ApexCharts was generic-looking and heavy, so the three chart shapes this app
 * needs are drawn directly: a multi-series area/line, a grouped bar chart and a
 * donut. Everything — grid, ticks, tooltip, draw-in animation, hover crosshair —
 * is styled by the design tokens, and each chart tears itself down cleanly.
 */
(function () {
    'use strict';

    var NS = 'http://www.w3.org/2000/svg';

    function node(tag, attrs, parent) {
        var element = document.createElementNS(NS, tag);
        if (attrs) {
            Object.keys(attrs).forEach(function (key) {
                element.setAttribute(key, attrs[key]);
            });
        }
        if (parent) parent.appendChild(element);
        return element;
    }

    function cssVar(name, fallback) {
        var value = getComputedStyle(document.documentElement).getPropertyValue(name);
        return (value || '').trim() || fallback;
    }

    function palette() {
        var colors = [];
        for (var i = 1; i <= 9; i++) colors.push(cssVar('--c' + i, '#ff7a45'));
        return colors;
    }

    function esc(value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function compact(value) {
        var number = Number(value) || 0;
        var abs = Math.abs(number);
        if (abs >= 1e8) return (number / 1e8).toFixed(abs >= 1e9 ? 1 : 2).replace(/\.?0+$/, '') + '亿';
        if (abs >= 1e4) return (number / 1e4).toFixed(abs >= 1e5 ? 1 : 2).replace(/\.?0+$/, '') + '万';
        if (abs >= 1000) return (number / 1000).toFixed(abs >= 1e4 ? 0 : 1).replace(/\.0$/, '') + 'k';
        return String(Math.round(number));
    }

    function group(value) {
        return (Number(value) || 0).toLocaleString('zh-CN');
    }

    function niceTicks(min, max, target) {
        var span = max - min;
        if (!isFinite(span) || span <= 0) span = Math.max(1, Math.abs(max) || 1);
        var step = Math.pow(10, Math.floor(Math.log10(span / target)));
        var error = span / target / step;
        if (error >= 7.5) step *= 10;
        else if (error >= 3.5) step *= 5;
        else if (error >= 1.5) step *= 2;
        var ticks = [];
        for (var value = Math.floor(min / step) * step; value <= max + step * 0.5; value += step) {
            ticks.push(Number(value.toFixed(10)));
        }
        if (ticks.length > 12) ticks = ticks.filter(function (_, i) { return i % 2 === 0; });
        return ticks;
    }

    function logTicks(min, max) {
        var lo = Math.floor(Math.log10(Math.max(1, min)));
        var hi = Math.ceil(Math.log10(Math.max(10, max)));
        var ticks = [];
        for (var power = lo; power <= hi; power++) {
            var value = Math.pow(10, power);
            if (value < min * 0.999 || value > max * 1.0001) continue;
            ticks.push(value);
        }
        if (!ticks.length) ticks = [min, max];
        return ticks;
    }

    /* Fritsch–Carlson monotone cubic: smooth without overshooting the data. */
    function monotonePath(points) {
        var n = points.length;
        if (n === 0) return '';
        if (n === 1) return 'M' + points[0][0] + ',' + points[0][1];
        if (n === 2) return 'M' + points[0][0] + ',' + points[0][1] + 'L' + points[1][0] + ',' + points[1][1];

        var dx = [];
        var slope = [];
        var tangent = [];
        var i;
        for (i = 0; i < n - 1; i++) {
            dx[i] = points[i + 1][0] - points[i][0];
            slope[i] = dx[i] === 0 ? 0 : (points[i + 1][1] - points[i][1]) / dx[i];
        }
        tangent[0] = slope[0];
        tangent[n - 1] = slope[n - 2];
        for (i = 1; i < n - 1; i++) {
            tangent[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2;
        }
        for (i = 0; i < n - 1; i++) {
            if (slope[i] === 0) {
                tangent[i] = 0;
                tangent[i + 1] = 0;
                continue;
            }
            var a = tangent[i] / slope[i];
            var b = tangent[i + 1] / slope[i];
            var s = a * a + b * b;
            if (s > 9) {
                var k = 3 / Math.sqrt(s);
                tangent[i] = k * a * slope[i];
                tangent[i + 1] = k * b * slope[i];
            }
        }

        var d = 'M' + points[0][0] + ',' + points[0][1];
        for (i = 0; i < n - 1; i++) {
            var h = dx[i] / 3;
            d += 'C' + (points[i][0] + h) + ',' + (points[i][1] + tangent[i] * h)
                + ' ' + (points[i + 1][0] - h) + ',' + (points[i + 1][1] - tangent[i + 1] * h)
                + ' ' + points[i + 1][0] + ',' + points[i + 1][1];
        }
        return d;
    }

    function segments(values, xOf, yOf) {
        var runs = [];
        var current = [];
        for (var i = 0; i < values.length; i++) {
            var value = values[i];
            if (value === null || value === undefined || !isFinite(value)) {
                if (current.length) runs.push(current);
                current = [];
                continue;
            }
            current.push([xOf(i), yOf(value)]);
        }
        if (current.length) runs.push(current);
        return runs;
    }

    function reduced() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function mount(host, draw) {
        var frame = null;
        var observer = new ResizeObserver(function () {
            if (frame) cancelAnimationFrame(frame);
            frame = requestAnimationFrame(function () {
                frame = null;
                draw();
            });
        });
        observer.observe(host);
        host._dhmCleanup = function () { observer.disconnect(); };
        draw();
        return host;
    }

    function cleanup(host) {
        if (host && host._dhmCleanup) {
            host._dhmCleanup();
            host._dhmCleanup = null;
        }
        if (host) host.innerHTML = '';
    }

    /* ------------------------------------------------------------------ line */
    function line(host, options) {
        cleanup(host);
        var opts = Object.assign({
            dates: [],
            series: [],
            height: 300,
            log: false,
            area: true,
            formatX: function (v) { return v; },
            formatHead: null,
            formatY: compact,
            formatTip: group,
            minY: 0
        }, options || {});

        var dates = opts.dates;
        var series = opts.series.filter(function (s) { return s && s.values; });

        function draw() {
            var width = Math.max(280, host.clientWidth || 640);
            var height = opts.height;
            var pad = { top: 12, right: 14, bottom: 26, left: 46 };
            if (width < 520) pad.left = 38;

            host.innerHTML = '';
            if (!dates.length || !series.length) {
                var empty = document.createElement('div');
                empty.className = 'chart-empty';
                empty.style.minHeight = height + 'px';
                empty.textContent = opts.emptyText || '暂无数据';
                host.appendChild(empty);
                return;
            }

            var values = [];
            series.forEach(function (s) {
                s.values.forEach(function (v) {
                    if (v !== null && v !== undefined && isFinite(v) && (!opts.log || v > 0)) values.push(v);
                });
            });
            if (!values.length) {
                var empty2 = document.createElement('div');
                empty2.className = 'chart-empty';
                empty2.style.minHeight = height + 'px';
                empty2.textContent = opts.emptyText || '暂无数据';
                host.appendChild(empty2);
                return;
            }

            var maxValue = Math.max.apply(null, values);
            var minValue = Math.min.apply(null, values);
            var domainMin;
            var domainMax;
            var ticks;
            if (opts.log) {
                domainMin = Math.max(1, minValue / 1.6);
                domainMax = Math.max(domainMin * 10, maxValue * 1.35);
                ticks = logTicks(domainMin, domainMax);
            } else {
                domainMin = Math.max(0, Math.min(opts.minY, minValue));
                domainMax = maxValue * 1.08 || 1;
                ticks = niceTicks(domainMin, domainMax, 4);
                domainMax = Math.max(domainMax, ticks[ticks.length - 1]);
            }

            var innerW = width - pad.left - pad.right;
            var innerH = height - pad.top - pad.bottom;
            var n = dates.length;
            var xOf = function (i) {
                return n === 1 ? pad.left + innerW / 2 : pad.left + (innerW * i) / (n - 1);
            };
            var yOf = function (value) {
                var t;
                if (opts.log) {
                    var lo = Math.log10(domainMin);
                    var hi = Math.log10(domainMax);
                    t = (Math.log10(Math.max(domainMin, value)) - lo) / (hi - lo || 1);
                } else {
                    t = (value - domainMin) / (domainMax - domainMin || 1);
                }
                return Math.max(pad.top, Math.min(pad.top + innerH, pad.top + innerH - t * innerH));
            };

            var svg = node('svg', {
                width: width,
                height: height,
                viewBox: '0 0 ' + width + ' ' + height,
                role: 'img',
                'aria-label': opts.label || '趋势图'
            }, host);

            var defs = node('defs', null, svg);
            series.forEach(function (s, index) {
                var id = 'dhm-grad-' + index + '-' + Math.random().toString(36).slice(2, 7);
                var gradient = node('linearGradient', {
                    id: id,
                    x1: '0', y1: '0', x2: '0', y2: '1'
                }, defs);
                node('stop', { offset: '0%', 'stop-color': s.color, 'stop-opacity': series.length > 1 ? 0.30 : 0.38 }, gradient);
                node('stop', { offset: '100%', 'stop-color': s.color, 'stop-opacity': 0 }, gradient);
                s._gradient = id;
            });

            ticks.forEach(function (tick) {
                var y = yOf(tick);
                node('line', {
                    x1: pad.left, y1: y, x2: width - pad.right, y2: y,
                    class: 'chart__grid-line'
                }, svg);
                node('text', {
                    x: pad.left - 10, y: y + 3.5,
                    'text-anchor': 'end',
                    class: 'chart__axis'
                }, svg).textContent = opts.formatY(tick);
            });

            var labelStep = Math.max(1, Math.ceil(n / (width < 560 ? 4 : 7)));
            for (var i = 0; i < n; i++) {
                if (i !== 0 && i !== n - 1 && i % labelStep !== 0) continue;
                if (i === n - 1 && n > 1 && (n - 1) % labelStep !== 0 && (n - 1 - (Math.floor((n - 1) / labelStep) * labelStep)) < labelStep * 0.45) {
                    /* keep the last label from colliding with its neighbour */
                }
                node('text', {
                    x: xOf(i),
                    y: height - 8,
                    'text-anchor': i === 0 ? 'start' : (i === n - 1 ? 'end' : 'middle'),
                    class: 'chart__axis'
                }, svg).textContent = opts.formatX(dates[i]);
            }

            var animate = !reduced();
            var linePaths = [];
            series.forEach(function (s) {
                var runs = segments(s.values, xOf, yOf);
                runs.forEach(function (run) {
                    if (opts.area && run.length > 1) {
                        var areaPath = monotonePath(run)
                            + 'L' + run[run.length - 1][0] + ',' + (pad.top + innerH)
                            + 'L' + run[0][0] + ',' + (pad.top + innerH) + 'Z';
                        node('path', {
                            d: areaPath,
                            fill: 'url(#' + s._gradient + ')',
                            stroke: 'none',
                            'data-area': '1'
                        }, svg);
                    }
                    var path = node('path', {
                        d: monotonePath(run),
                        class: 'chart__line',
                        stroke: s.color,
                        'stroke-width': 2
                    }, svg);
                    linePaths.push(path);
                });
            });

            if (animate) {
                linePaths.forEach(function (path) {
                    var length = path.getTotalLength();
                    path.style.strokeDasharray = length + ' ' + length;
                    path.style.strokeDashoffset = length;
                    path.style.transition = 'stroke-dashoffset .85s cubic-bezier(.22,1,.36,1)';
                    requestAnimationFrame(function () {
                        path.style.strokeDashoffset = '0';
                    });
                });
                svg.querySelectorAll('[data-area]').forEach(function (area, index) {
                    area.style.opacity = '0';
                    area.style.transition = 'opacity .7s ease ' + (80 + index * 40) + 'ms';
                    requestAnimationFrame(function () { area.style.opacity = '1'; });
                });
            }

            /* hover layer */
            var cross = node('line', {
                class: 'chart__cross',
                x1: 0, y1: pad.top, x2: 0, y2: pad.top + innerH,
                opacity: 0
            }, svg);
            var dots = series.map(function (s) {
                var dot = node('circle', {
                    r: 3.6,
                    fill: s.color,
                    class: 'chart__dot',
                    opacity: 0
                }, svg);
                return dot;
            });
            var overlay = node('rect', {
                x: pad.left, y: pad.top,
                width: innerW, height: innerH,
                fill: 'transparent',
                style: 'cursor:crosshair'
            }, svg);

            var tip = document.createElement('div');
            tip.className = 'chart__tip';
            host.appendChild(tip);

            function hide() {
                cross.setAttribute('opacity', 0);
                dots.forEach(function (d) { d.setAttribute('opacity', 0); });
                tip.classList.remove('is-on');
            }

            function show(event) {
                var rect = host.getBoundingClientRect();
                var x = event.clientX - rect.left;
                var ratio = n === 1 ? 0 : (x - pad.left) / innerW;
                var index = Math.round(Math.max(0, Math.min(1, ratio)) * (n - 1));
                var cx = xOf(index);
                cross.setAttribute('x1', cx);
                cross.setAttribute('x2', cx);
                cross.setAttribute('opacity', 1);

                var rows = '';
                series.forEach(function (s, i) {
                    var value = s.values[index];
                    var visible = value !== null && value !== undefined && isFinite(value);
                    dots[i].setAttribute('opacity', visible ? 1 : 0);
                    if (!visible) return;
                    dots[i].setAttribute('cx', cx);
                    dots[i].setAttribute('cy', yOf(value));
                    rows += '<div class="chart__tip-row">'
                        + '<span class="chart__tip-dot" style="background:' + s.color + '"></span>'
                        + '<span>' + esc(s.name) + '</span>'
                        + '<b>' + esc(opts.formatTip(value)) + '</b></div>';
                });
                var head = '<div class="chart__tip-head"><span>' + esc(opts.formatHead ? opts.formatHead(dates[index]) : dates[index]) + '</span>'
                    + (opts.tipNote ? '<span>' + esc(opts.tipNote) + '</span>' : '') + '</div>';
                tip.innerHTML = head + rows;
                tip.classList.add('is-on');

                var tipRect = tip.getBoundingClientRect();
                var left = cx + 14;
                if (left + tipRect.width > width - 4) left = Math.max(4, cx - tipRect.width - 14);
                var top = Math.max(0, Math.min(height - tipRect.height - 6, (event.clientY - rect.top) - tipRect.height / 2));
                tip.style.left = left + 'px';
                tip.style.top = top + 'px';
            }

            overlay.addEventListener('pointermove', show);
            overlay.addEventListener('pointerleave', hide);
        }

        if (!host._dhmDraw) host._dhmDraw = draw;
        mount(host, draw);
        return host;
    }

    /* ------------------------------------------------------------------ bars */
    function bars(host, options) {
        cleanup(host);
        var opts = Object.assign({
            dates: [],
            series: [],
            height: 300,
            stacked: false,
            formatX: function (v) { return v; },
            formatHead: null,
            formatY: compact,
            formatTip: group
        }, options || {});

        var dates = opts.dates;
        var series = opts.series;

        function draw() {
            var width = Math.max(280, host.clientWidth || 640);
            var height = opts.height;
            var pad = { top: 14, right: 14, bottom: 26, left: 46 };
            if (width < 520) pad.left = 38;

            host.innerHTML = '';
            if (!dates.length || !series.length) {
                var empty = document.createElement('div');
                empty.className = 'chart-empty';
                empty.style.minHeight = height + 'px';
                empty.textContent = opts.emptyText || '暂无数据';
                host.appendChild(empty);
                return;
            }

            var totals = dates.map(function (_, index) {
                var sum = 0;
                series.forEach(function (s) {
                    var value = s.values[index];
                    if (isFinite(value) && value > 0) sum += value;
                });
                return sum;
            });
            var maxValue = Math.max.apply(null, totals.concat([0]));
            var ticks = niceTicks(0, maxValue * 1.08 || 1, 4);
            var domainMax = Math.max(ticks[ticks.length - 1], 1);

            var innerW = width - pad.left - pad.right;
            var innerH = height - pad.top - pad.bottom;
            var n = dates.length;
            var slot = innerW / Math.max(1, n);
            var groupW = Math.min(slot * 0.68, opts.stacked ? 34 : 54);
            var barW = opts.stacked
                ? Math.max(2, groupW)
                : Math.max(2, Math.min(16, (groupW - (series.length - 1) * 2) / series.length));
            var groupTotal = opts.stacked ? barW : barW * series.length + (series.length - 1) * 2;

            var svg = node('svg', {
                width: width,
                height: height,
                viewBox: '0 0 ' + width + ' ' + height,
                role: 'img',
                'aria-label': opts.label || '柱状图'
            }, host);

            var yOf = function (value) {
                return Math.max(pad.top, pad.top + innerH - (value / domainMax) * innerH);
            };

            ticks.forEach(function (tick) {
                var y = yOf(tick);
                node('line', {
                    x1: pad.left, y1: y, x2: width - pad.right, y2: y,
                    class: 'chart__grid-line'
                }, svg);
                node('text', {
                    x: pad.left - 10, y: y + 3.5,
                    'text-anchor': 'end',
                    class: 'chart__axis'
                }, svg).textContent = opts.formatY(tick);
            });

            var labelStep = Math.max(1, Math.ceil(n / (width < 560 ? 4 : 7)));
            for (var i = 0; i < n; i++) {
                if (i !== 0 && i !== n - 1 && i % labelStep !== 0) continue;
                node('text', {
                    x: pad.left + slot * (i + 0.5),
                    y: height - 8,
                    'text-anchor': 'middle',
                    class: 'chart__axis'
                }, svg).textContent = opts.formatX(dates[i]);
            }

            var animate = !reduced();
            var rects = [];
            var baseline = pad.top + innerH;

            for (var index = 0; index < n; index++) {
                var center = pad.left + slot * (index + 0.5);
                var stack = 0;
                series.forEach(function (s, si) {
                    var value = s.values[index];
                    if (!isFinite(value) || value <= 0) return;
                    var x;
                    var y;
                    var h;
                    if (opts.stacked) {
                        x = center - groupTotal / 2;
                        var top = yOf(stack + value);
                        var bottom = yOf(stack);
                        y = top;
                        h = Math.max(1, bottom - top - (stack > 0 ? 1 : 0));
                        stack += value;
                    } else {
                        x = center - groupTotal / 2 + si * (barW + 2);
                        y = yOf(value);
                        h = Math.max(1.5, baseline - y);
                    }
                    var rect = node('rect', {
                        x: x,
                        y: y,
                        width: barW,
                        height: h,
                        rx: Math.min(opts.stacked ? 1.5 : 3, barW / 2),
                        fill: s.color,
                        class: 'chart__bar',
                        'data-index': index
                    }, svg);
                    rects.push({ node: rect, index: index });
                });
            }

            if (animate) {
                rects.forEach(function (item) {
                    item.node.style.transformBox = 'fill-box';
                    item.node.style.transformOrigin = 'bottom';
                    item.node.style.transform = 'scaleY(0)';
                    item.node.style.transition = 'transform .55s cubic-bezier(.22,1,.36,1) ' + Math.min(220, item.index * 7) + 'ms';
                    requestAnimationFrame(function () {
                        item.node.style.transform = 'scaleY(1)';
                    });
                });
            }

            var highlight = node('rect', {
                x: 0, y: pad.top,
                width: slot, height: innerH,
                fill: 'currentColor',
                opacity: 0,
                style: 'pointer-events:none;color:var(--text)'
            }, svg);

            var tip = document.createElement('div');
            tip.className = 'chart__tip';
            host.appendChild(tip);

            function show(event) {
                var rect = host.getBoundingClientRect();
                var x = event.clientX - rect.left;
                var index = Math.floor((x - pad.left) / slot);
                index = Math.max(0, Math.min(n - 1, index));
                highlight.setAttribute('x', pad.left + slot * index);
                highlight.setAttribute('opacity', 0.035);

                var rows = '';
                series.forEach(function (s) {
                    var value = s.values[index];
                    if (!isFinite(value) || value <= 0) return;
                    rows += '<div class="chart__tip-row">'
                        + '<span class="chart__tip-dot" style="background:' + s.color + '"></span>'
                        + '<span>' + esc(s.name) + '</span>'
                        + '<b>' + esc(opts.formatTip(value)) + '</b></div>';
                });
                if (opts.stacked && totals[index] > 0) {
                    rows += '<div class="chart__tip-row chart__tip-total">'
                        + '<span>合计</span><b>' + esc(opts.formatTip(totals[index])) + '</b></div>';
                }
                tip.innerHTML = '<div class="chart__tip-head"><span>' + esc(opts.formatHead ? opts.formatHead(dates[index]) : dates[index]) + '</span></div>'
                    + (rows || '<div class="chart__tip-row"><span>无数据</span></div>');
                tip.classList.add('is-on');

                var tipRect = tip.getBoundingClientRect();
                var left = x + 14;
                if (left + tipRect.width > width - 4) left = Math.max(4, x - tipRect.width - 14);
                var top = Math.max(0, Math.min(height - tipRect.height - 6, (event.clientY - rect.top) - tipRect.height / 2));
                tip.style.left = left + 'px';
                tip.style.top = top + 'px';
            }

            function hide() {
                highlight.setAttribute('opacity', 0);
                tip.classList.remove('is-on');
            }

            var overlay = node('rect', {
                x: pad.left, y: pad.top,
                width: innerW, height: innerH,
                fill: 'transparent'
            }, svg);
            overlay.addEventListener('pointermove', show);
            overlay.addEventListener('pointerleave', hide);
        }

        mount(host, draw);
        return host;
    }

    /* ----------------------------------------------------------------- donut */
    function donut(host, options) {
        cleanup(host);
        var opts = Object.assign({
            items: [],
            size: 260,
            thickness: 24,
            formatValue: compact,
            centerLabel: '',
            label: '分布图'
        }, options || {});

        function draw() {
            var box = Math.min(opts.size, Math.max(170, host.clientWidth || opts.size));
            host.innerHTML = '';
            var items = opts.items.filter(function (item) { return item && item.value > 0; });
            if (!items.length) {
                var empty = document.createElement('div');
                empty.className = 'chart-empty';
                empty.style.minHeight = '190px';
                empty.textContent = opts.emptyText || '暂无数据';
                host.appendChild(empty);
                return;
            }

            var total = items.reduce(function (sum, item) { return sum + item.value; }, 0);
            var cx = box / 2;
            var cy = box / 2;
            var thickness = opts.thickness;
            var radius = box / 2 - thickness / 2 - 3;
            var circumference = 2 * Math.PI * radius;
            var gapPx = items.length > 1 ? 4 : 0;

            var svg = node('svg', {
                width: box,
                height: box,
                viewBox: '0 0 ' + box + ' ' + box,
                role: 'img',
                'aria-label': opts.label
            }, host);
            svg.style.width = box + 'px';
            svg.style.height = box + 'px';
            svg.style.margin = '0 auto';

            node('circle', {
                cx: cx, cy: cy, r: radius,
                fill: 'none',
                stroke: 'var(--surface-3)',
                'stroke-width': thickness
            }, svg);

            var animate = !reduced();
            var offset = 0;
            var arcs = [];
            items.forEach(function (item, index) {
                var fraction = item.value / total;
                var length = Math.max(1.2, fraction * circumference - gapPx);
                var arc = node('circle', {
                    cx: cx, cy: cy, r: radius,
                    fill: 'none',
                    stroke: item.color,
                    'stroke-width': thickness,
                    'stroke-dasharray': length + ' ' + (circumference - length),
                    'stroke-dashoffset': -offset,
                    transform: 'rotate(-90 ' + cx + ' ' + cy + ')',
                    style: 'transition:stroke-width .22s,opacity .22s;cursor:pointer'
                }, svg);
                arcs.push({ node: arc, item: item, fraction: fraction });
                if (animate) {
                    arc.style.opacity = '0';
                    arc.style.transition = 'opacity .5s ease ' + (100 + index * 45) + 'ms';
                    requestAnimationFrame(function () { arc.style.opacity = '1'; });
                }
                offset += fraction * circumference;
            });

            var tip = document.createElement('div');
            tip.className = 'chart__tip';
            host.appendChild(tip);

            var center = document.createElement('div');
            center.className = 'donut-center';
            center.innerHTML = '<span class="donut-center__value">' + esc(opts.formatValue(total)) + '</span>'
                + (opts.centerLabel ? '<span class="donut-center__label">' + esc(opts.centerLabel) + '</span>' : '');
            host.appendChild(center);

            arcs.forEach(function (entry) {
                entry.node.addEventListener('pointerenter', function () {
                    arcs.forEach(function (other) {
                        other.node.style.opacity = other === entry ? '1' : '.28';
                        other.node.style.strokeWidth = other === entry ? (thickness + 8) + 'px' : thickness + 'px';
                    });
                    tip.innerHTML = '<div class="chart__tip-row">'
                        + '<span class="chart__tip-dot" style="background:' + entry.item.color + '"></span>'
                        + '<span>' + esc(entry.item.label) + '</span>'
                        + '<b>' + esc(opts.formatValue(entry.item.value)) + '</b></div>'
                        + '<div class="chart__tip-head" style="margin:6px 0 0"><span>'
                        + Math.round(entry.fraction * 1000) / 10 + '%</span></div>';
                    tip.classList.add('is-on');
                    var hostRect = host.getBoundingClientRect();
                    var arcRect = entry.node.getBoundingClientRect();
                    tip.style.left = Math.max(4, Math.min(hostRect.width - 140,
                        arcRect.left - hostRect.left + arcRect.width / 2 - 50)) + 'px';
                    tip.style.top = Math.max(0, arcRect.top - hostRect.top - 56) + 'px';
                });
                entry.node.addEventListener('pointerleave', function () {
                    arcs.forEach(function (other) {
                        other.node.style.opacity = '1';
                        other.node.style.strokeWidth = thickness + 'px';
                    });
                    tip.classList.remove('is-on');
                });
            });
        }

        mount(host, draw);
        return host;
    }

    window.DhmChart = {
        line: line,
        bars: bars,
        donut: donut,
        cleanup: cleanup,
        palette: palette,
        compact: compact,
        group: group
    };
})();
