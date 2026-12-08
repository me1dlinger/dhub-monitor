/* Dashboard: overview and per-image detail. */
(function () {
    'use strict';

    var SCALE_KEY = 'dhm-totals-scale';
    var ICONS = Dhm.icons;

    var state = {
        days: Dhm.defaultDays,
        view: 'overall',
        data: null,
        hidden: {},
        scale: 'auto',
        charts: {}
    };

    try {
        var storedScale = window.localStorage.getItem(SCALE_KEY);
        if (storedScale === 'linear' || storedScale === 'log' || storedScale === 'auto') {
            state.scale = storedScale;
        }
    } catch (e) { /* storage unavailable */ }

    var daysSeg;
    var scaleSeg;
    var imageSelect;

    /* ------------------------------------------------------------- helpers */
    function el(id) { return document.getElementById(id); }

    function imageColor(images, id) {
        var index = images.findIndex(function (img) { return img.id === id; });
        return DhmChart.palette()[(index < 0 ? 0 : index) % 9];
    }

    function destroyCharts() {
        Object.keys(state.charts).forEach(function (key) {
            DhmChart.cleanup(state.charts[key]);
        });
        state.charts = {};
    }

    function unionDates(images) {
        var seen = {};
        images.forEach(function (img) {
            (img.series || []).forEach(function (point) { seen[point.date] = true; });
        });
        return Object.keys(seen).sort();
    }

    function seriesFor(images, dates, key) {
        return images.map(function (img) {
            var map = {};
            (img.series || []).forEach(function (point) { map[point.date] = point[key]; });
            return {
                name: img.display_name,
                label: img.display_name,
                color: imageColor(images, img.id),
                values: dates.map(function (date) {
                    return map[date] === undefined ? null : map[date];
                })
            };
        });
    }

    function sumOf(series) {
        return series.reduce(function (total, item) { return total + (item || 0); }, 0);
    }

    function pctChange(current, previous) {
        if (!previous) return null;
        return ((current - previous) / previous) * 100;
    }

    function deltaHtml(percent, note) {
        if (percent === null || percent === undefined || !isFinite(percent)) return note || '';
        var rounded = Math.round(percent);
        var cls = rounded > 0 ? 'up' : (rounded < 0 ? 'down' : 'flat');
        var sign = rounded > 0 ? '+' : (rounded < 0 ? '−' : '');
        return '<span class="' + cls + '">' + sign + Math.abs(rounded) + '%</span>'
            + (note ? '<span>' + Dhm.escapeHtml(note) + '</span>' : '');
    }

    /* Aggregate observed daily rate across all images, split into two windows
       of `days` calendar days so the comparison only uses real observations. */
    function windowRate(images, from, to) {
        var total = 0;
        var observed = 0;
        images.forEach(function (img) {
            (img.series || []).forEach(function (point) {
                if (point.date < from || point.date > to) return;
                if (point.pulls_per_day === null || point.pulls_per_day === undefined) return;
                total += point.pulls_per_day;
                observed += 1;
            });
        });
        return observed ? { rate: total / observed, observed: observed } : null;
    }

    function isoDaysAgo(days) {
        var date = new Date();
        date.setDate(date.getDate() - days);
        var month = String(date.getMonth() + 1).padStart(2, '0');
        var day = String(date.getDate()).padStart(2, '0');
        return date.getFullYear() + '-' + month + '-' + day;
    }

    function todayIso() {
        var date = new Date();
        return date.getFullYear() + '-' + String(date.getMonth() + 1).padStart(2, '0')
            + '-' + String(date.getDate()).padStart(2, '0');
    }

    /* ------------------------------------------------------------- kpi build */
    function compactParts(value) {
        var number = Number(value) || 0;
        var abs = Math.abs(number);
        if (abs >= 1e8) {
            return { text: (number / 1e8).toFixed(2).replace(/\.?0+$/, ''), unit: '亿', decimals: 2 };
        }
        if (abs >= 1e5) {
            return { text: (number / 1e4).toFixed(1).replace(/\.?0+$/, ''), unit: '万', decimals: 1 };
        }
        return { text: number.toLocaleString('zh-CN'), unit: '', decimals: 0 };
    }

    function countUpCompact(node, value, parts) {
        if (Dhm.prefersReducedMotion()) {
            node.innerHTML = '<span class="num">' + parts.text + '</span>'
                + (parts.unit ? '<span class="unit">' + parts.unit + '</span>' : '');
            return;
        }
        var target = Number(value) / (parts.unit === '亿' ? 1e8 : 1e4);
        var started = performance.now();
        var duration = 780;
        node.innerHTML = '<span class="num">0</span>'
            + (parts.unit ? '<span class="unit">' + parts.unit + '</span>' : '');
        var num = node.querySelector('.num');
        function frame(now) {
            var progress = Math.min(1, (now - started) / duration);
            var eased = 1 - Math.pow(1 - progress, 4);
            num.textContent = (target * eased).toFixed(parts.decimals);
            if (progress < 1) requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    }

    function kpiCell(options) {
        var cell = document.createElement('div');
        cell.className = 'kpi';
        if (options.color) cell.style.setProperty('--kpi-color', options.color);
        cell.innerHTML = '<div class="kpi__label">' + (options.icon || '') + Dhm.escapeHtml(options.label) + '</div>'
            + '<div class="kpi__value">--</div>'
            + '<div class="kpi__meta">' + (options.meta || '') + '</div>';
        var valueNode = cell.querySelector('.kpi__value');
        if (typeof options.value === 'number') {
            var parts = compactParts(options.value);
            if (parts.unit) countUpCompact(valueNode, options.value, parts);
            else Dhm.countUp(valueNode, options.value);
        } else {
            valueNode.textContent = options.value == null ? '--' : options.value;
        }
        return cell;
    }

    function renderKpis(images, summary, dates) {
        var wrap = el('kpiStrip');
        wrap.innerHTML = '';

        var gain = 0;
        var gainFrom = isoDaysAgo(7);
        images.forEach(function (img) {
            (img.series || []).forEach(function (point) {
                if (point.date >= gainFrom && point.date <= todayIso()) {
                    gain += point.pulls_delta || 0;
                }
            });
        });
        var hasGain = dates.length > 0;

        var lastWindow = windowRate(images, isoDaysAgo(7), todayIso());
        var prevWindow = windowRate(images, isoDaysAgo(14), isoDaysAgo(8));
        var change = (lastWindow && prevWindow && lastWindow.observed >= 2 && prevWindow.observed >= 2)
            ? pctChange(lastWindow.rate, prevWindow.rate)
            : null;

        wrap.appendChild(kpiCell({
            label: '累计拉取',
            icon: ICONS.layers,
            color: 'var(--c1)',
            value: summary.total_pulls || 0,
            meta: hasGain
                ? '<span class="mono">近 7 天 +' + Dhm.formatCompact(gain) + '</span>'
                : '<span>全部仓库</span>'
        }));

        wrap.appendChild(kpiCell({
            label: '日均新增',
            icon: ICONS.trend,
            color: 'var(--c8)',
            value: summary.avg_pulls_per_day || 0,
            meta: change === null
                ? '<span>近 ' + state.days + ' 天平均</span>'
                : deltaHtml(change, '较前 7 天')
        }));

        wrap.appendChild(kpiCell({
            label: '监控仓库',
            icon: ICONS.box,
            color: 'var(--c3)',
            value: summary.image_count || 0,
            meta: dates.length
                ? '<span>观测 ' + dates.length + ' 天</span>'
                : '<span>尚无采集记录</span>'
        }));
    }

    /* ---------------------------------------------------------------- trend */
    var LOG_SPREAD_RATIO = 10;

    function hasWideSpread(images) {
        var values = images
            .map(function (img) { return (img.latest && img.latest.pulls_total) || 0; })
            .filter(function (value) { return value > 0; });
        if (values.length < 2) return false;
        return Math.max.apply(null, values) / Math.min.apply(null, values) >= LOG_SPREAD_RATIO;
    }

    function logSafe(images) {
        var safe = true;
        images.forEach(function (img) {
            (img.series || []).forEach(function (point) {
                if (point.pulls_total != null && point.pulls_total <= 0) safe = false;
            });
        });
        return safe;
    }

    function totalsScaleMode(images) {
        var requested = (state.scale === 'linear' || state.scale === 'log')
            ? state.scale
            : (hasWideSpread(images) ? 'log' : 'linear');
        if (requested === 'log' && !logSafe(images)) return 'linear';
        return requested;
    }

    function renderTrend(images, dates) {
        var totalByImage = {};
        images.forEach(function (img) {
            totalByImage[img.id] = (img.latest && img.latest.pulls_total) || 0;
        });

        var legend = el('trendLegend');
        legend.innerHTML = '';
        images.forEach(function (img) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'legend__item' + (state.hidden[img.id] ? ' is-off' : '');
            button.setAttribute('aria-pressed', state.hidden[img.id] ? 'false' : 'true');
            button.innerHTML = '<span class="legend__dot"></span><span></span><span class="legend__val"></span>';
            button.querySelector('.legend__dot').style.background = imageColor(images, img.id);
            button.querySelector('span:nth-child(2)').textContent = img.display_name;
            button.querySelector('.legend__val').textContent = Dhm.formatCompact(totalByImage[img.id]);
            button.addEventListener('click', function () {
                state.hidden[img.id] = !state.hidden[img.id];
                renderTrend(images, dates);
            });
            legend.appendChild(button);
        });

        drawTrendChart(visibleImages(images), dates);
    }

    function visibleImages(images) {
        return images.filter(function (img) { return !state.hidden[img.id]; });
    }

    function drawTrendChart(images, dates) {
        var host = el('chartTotals');
        DhmChart.cleanup(state.charts.totals);
        var mode = totalsScaleMode(images);
        if (!images.length) {
            host.innerHTML = '';
            var empty = document.createElement('div');
            empty.className = 'chart-empty';
            empty.style.minHeight = '340px';
            empty.textContent = '未选择仓库';
            host.appendChild(empty);
            state.charts.totals = host;
            return;
        }
        if (!dates.length) {
            host.innerHTML = '';
            var pending = document.createElement('div');
            pending.className = 'chart-empty';
            pending.style.minHeight = '340px';
            pending.textContent = '数据收集中';
            host.appendChild(pending);
            state.charts.totals = host;
            return;
        }
        state.charts.totals = DhmChart.line(host, {
            dates: dates,
            series: seriesFor(images, dates, 'pulls_total'),
            height: 340,
            log: mode === 'log',
            area: images.length <= 2,
            formatX: Dhm.formatDate,
            formatHead: Dhm.formatDate,
            formatY: DhmChart.compact,
            formatTip: Dhm.formatNumber,
            label: '累计拉取趋势'
        });
    }

    function renderDaily(images, dates) {
        var host = el('chartDaily');
        DhmChart.cleanup(state.charts.daily);

        var hasData = dates.some(function (date) {
            return images.some(function (img) {
                var point = (img.series || []).find(function (p) { return p.date === date; });
                return point && point.pulls_per_day > 0;
            });
        });

        if (!images.length) {
            emptyInto(host, '未选择仓库', 300);
            state.charts.daily = host;
            return;
        }
        if (!dates.length || !hasData) {
            emptyInto(host, '数据收集中', 300);
            state.charts.daily = host;
            return;
        }

        state.charts.daily = DhmChart.bars(host, {
            dates: dates,
            series: seriesFor(images, dates, 'pulls_per_day'),
            height: 480,
            stacked: images.length > 1,
            formatX: Dhm.formatDate,
            formatHead: Dhm.formatDate,
            formatY: DhmChart.compact,
            formatTip: Dhm.formatNumber,
            label: '每日拉取速率'
        });
    }

    function emptyInto(host, text, height) {
        host.innerHTML = '';
        var empty = document.createElement('div');
        empty.className = 'chart-empty';
        empty.style.minHeight = height + 'px';
        empty.textContent = text;
        host.appendChild(empty);
    }

    /* ----------------------------------------------------------- distribution */
    function renderDistribution(images) {
        var host = el('chartDistribution');
        var legend = el('distributionLegend');
        DhmChart.cleanup(state.charts.distribution);

        var ranked = images.slice().map(function (img) {
            return {
                label: img.display_name,
                color: imageColor(images, img.id),
                value: (img.latest && img.latest.pulls_total) || 0
            };
        }).sort(function (a, b) { return b.value - a.value; });

        var total = ranked.reduce(function (sum, item) { return sum + item.value; }, 0);
        legend.innerHTML = '';

        if (!images.length || total <= 0) {
            emptyInto(host, '暂无拉取数据', 240);
            state.charts.distribution = host;
            return;
        }

        ranked.forEach(function (item) {
            var share = (item.value / total) * 100;
            var row = document.createElement('div');
            row.className = 'dist-legend__item';
            row.innerHTML = '<span class="dist-legend__dot"></span>'
                + '<span class="dist-legend__name"></span>'
                + '<span class="dist-legend__pct"></span>'
                + '<span class="dist-legend__bar"><span></span></span>';
            row.querySelector('.dist-legend__dot').style.background = item.color;
            row.querySelector('.dist-legend__name').textContent = item.label;
            row.querySelector('.dist-legend__pct').textContent = (share >= 10 ? Math.round(share) : share.toFixed(1)) + '%';
            var bar = row.querySelector('.dist-legend__bar span');
            bar.style.background = item.color;
            bar.style.width = share + '%';
            bar.style.minWidth = '3px';
            legend.appendChild(row);
        });

        state.charts.distribution = DhmChart.donut(host, {
            items: ranked,
            size: 240,
            thickness: 22,
            formatValue: DhmChart.compact,
            centerLabel: '累计拉取',
            label: '拉取分布'
        });
    }

    /* -------------------------------------------------------------- ranking */
    function renderRanking(images) {
        var wrap = el('ranking');
        wrap.innerHTML = '';
        var ranked = images.slice().sort(function (a, b) {
            return ((b.latest && b.latest.pulls_total) || 0) - ((a.latest && a.latest.pulls_total) || 0);
        });
        var max = (ranked[0] && ranked[0].latest && ranked[0].latest.pulls_total) || 0;
        var total = ranked.reduce(function (sum, img) {
            return sum + ((img.latest && img.latest.pulls_total) || 0);
        }, 0);

        if (!ranked.length || total <= 0) {
            wrap.innerHTML = '<div class="empty" style="padding:34px 22px">'
                + '<p class="empty__title">暂无排行数据</p></div>';
            return;
        }

        ranked.forEach(function (img, index) {
            var value = (img.latest && img.latest.pulls_total) || 0;
            var row = document.createElement('button');
            row.type = 'button';
            row.className = 'rank';
            row.innerHTML = '<span class="rank__no">' + String(index + 1).padStart(2, '0') + '</span>'
                + '<span class="rank__main"><span class="rank__top"><span class="rank__name"></span>'
                + '<span class="rank__share">' + Math.round((value / total) * 100) + '%</span></span>'
                + '<span class="rank__track"><span class="rank__fill"></span></span></span>'
                + '<span class="rank__val">' + Dhm.formatCompact(value) + '</span>';
            row.querySelector('.rank__name').textContent = img.display_name;
            var fill = row.querySelector('.rank__fill');
            fill.style.background = imageColor(images, img.id);
            fill.style.width = (max ? Math.max(4, (value / max) * 100) : 0) + '%';
            row.addEventListener('click', function () { setView(img.id); });
            wrap.appendChild(row);
        });
    }

    /* --------------------------------------------------------------- status */
    function renderStatus(summary) {
        var online = !!(summary && summary.scheduler_online);
        var card = el('schedCard');
        var title = el('schedTitle');
        var meta = el('schedMeta');
        card.classList.toggle('is-online', online);
        card.classList.toggle('is-offline', !online);
        if (online) {
            title.textContent = '自动采集';
            meta.textContent = '每 ' + summary.refresh_interval_hours + ' 小时'
                + (summary.next_refresh_at ? ' · 下次 ' + Dhm.formatTime(summary.next_refresh_at) : '');
        } else {
            title.textContent = '自动采集已停止';
            meta.textContent = summary && summary.last_refresh_at
                ? '上次 ' + Dhm.formatRelative(summary.last_refresh_at)
                : '等待首次采集';
        }

        var parts = [];
        if (summary && summary.last_refresh_at) {
            parts.push('上次采集 ' + Dhm.formatRelative(summary.last_refresh_at));
        } else {
            parts.push('尚无采集记录');
        }
        if (online) {
            parts.push('每 ' + summary.refresh_interval_hours + ' 小时');
            if (summary.next_refresh_at) parts.push('下次 ' + Dhm.formatTime(summary.next_refresh_at));
        } else {
            parts.push('自动采集未运行');
        }
        var metaNode = el('pageMeta');
        metaNode.innerHTML = parts.map(function (part, index) {
            return (index ? '<span class="sep"></span>' : '') + '<span>' + Dhm.escapeHtml(part) + '</span>';
        }).join('');
    }

    /* --------------------------------------------------------------- views */
    function renderOverall() {
        el('overallView').classList.remove('hidden');
        el('detailView').classList.add('hidden');
        el('pageTitle').textContent = '仪表盘';
        destroyCharts();

        var data = state.data;
        if (!data) return;
        renderStatus(data.summary);

        var images = data.images || [];
        var dates = unionDates(images);
        var empty = !images.length;
        el('kpiStrip').classList.toggle('hidden', empty);
        el('overviewGrid').classList.toggle('hidden', empty);
        el('emptyPanel').classList.toggle('hidden', !empty);
        if (empty) {
            destroyCharts();
            return;
        }

        renderKpis(images, data.summary, dates);
        renderTrend(images, dates);
        renderDaily(images, dates);
        renderDistribution(images);
        renderRanking(images);
        Dhm.reveal();
    }

    function renderDetail(imageId) {
        el('overallView').classList.add('hidden');
        el('detailView').classList.remove('hidden');
        destroyCharts();

        var images = state.data ? state.data.images : [];
        var img = images.find(function (item) { return item.id === imageId; });
        if (!img) {
            Dhm.toast('镜像不存在', 'error');
            setView('overall');
            return;
        }

        el('pageTitle').textContent = '镜像详情';
        el('detailName').textContent = img.display_name;
        el('detailRepo').textContent = img.namespace + '/' + img.name;
        el('detailUpdated').textContent = img.latest && img.latest.last_updated
            ? 'Docker Hub 更新于 ' + Dhm.formatDateTime(img.latest.last_updated)
            : 'Docker Hub 无更新时间';

        var latest = img.latest || {};
        var stats = el('detailStats');
        stats.innerHTML = '';

        var series = img.series || [];
        var gain = series.reduce(function (sum, point) { return sum + (point.pulls_delta || 0); }, 0);

        stats.appendChild(kpiCell({
            label: '累计拉取',
            icon: ICONS.layers,
            color: 'var(--c1)',
            value: latest.pulls_total || 0,
            meta: series.length
                ? '<span class="mono">近 ' + state.days + ' 天 +' + Dhm.formatCompact(gain) + '</span>'
                : '<span>等待采集</span>'
        }));
        stats.appendChild(kpiCell({
            label: '日均新增',
            icon: ICONS.trend,
            color: 'var(--c8)',
            value: latest.avg_pulls_per_day || 0,
            meta: '<span>' + (series.length > 1 ? '近 ' + state.days + ' 天平均' : '首个观测日，无增量') + '</span>'
        }));
        stats.appendChild(kpiCell({
            label: '最近采集',
            icon: ICONS.clock,
            color: 'var(--c6)',
            value: latest.captured_at ? Dhm.formatRelative(latest.captured_at) : '--',
            meta: latest.captured_at
                ? '<span class="mono">' + Dhm.formatDateTime(latest.captured_at) + '</span>'
                : '<span>等待采集</span>'
        }));

        var color = imageColor(images, imageId);
        var dates = series.map(function (point) { return point.date; });

        if (series.length < 2) {
            emptyInto(el('chartDetailTotal'), '数据收集中，至少需要两次观测', 300);
            emptyInto(el('chartDetailDaily'), '数据收集中，至少需要两次观测', 300);
        } else {
            state.charts.detailTotal = DhmChart.line(el('chartDetailTotal'), {
                dates: dates,
                series: [{ name: img.display_name, color: color, values: series.map(function (p) { return p.pulls_total; }) }],
                height: 300,
                formatX: Dhm.formatDate,
                formatY: DhmChart.compact,
                formatTip: Dhm.formatNumber,
                label: '累计拉取趋势'
            });
            state.charts.detailDaily = DhmChart.bars(el('chartDetailDaily'), {
                dates: dates,
                series: [{ name: img.display_name, color: color, values: series.map(function (p) { return p.pulls_per_day; }) }],
                height: 300,
                formatX: Dhm.formatDate,
                formatY: DhmChart.compact,
                formatTip: Dhm.formatNumber,
                label: '每日拉取速率'
            });
        }

        loadTags(imageId, false);
    }

    /* ----------------------------------------------------------------- tags */
    function renderTags(tags, cachedAt) {
        var wrap = el('detailTags');
        el('tagsMeta').textContent = '';
        if (!tags || !tags.length) {
            wrap.innerHTML = '<div class="empty" style="padding:30px 0">'
                + '<p class="empty__title">暂无版本信息</p></div>';
            return;
        }
        el('tagsMeta').textContent = tags.length + ' 个版本'
            + (cachedAt ? ' · 缓存 ' + Dhm.formatRelative(new Date(cachedAt * 1000).toISOString()) : '');
        wrap.innerHTML = tags.map(function (tag) {
            var active = tag.status === 'active';
            return '<span class="tag' + (active ? ' is-active' : '') + '">'
                + '<span class="tag__dot"></span>'
                + '<span>' + Dhm.escapeHtml(tag.name) + '</span>'
                + '<span class="tag__date">' + Dhm.escapeHtml(Dhm.formatDate(tag.tag_last_pushed)) + '</span>'
                + '</span>';
        }).join('');
    }

    async function loadTags(imageId, force) {
        var wrap = el('detailTags');
        wrap.innerHTML = '<div class="skeleton" style="height:32px;width:180px"></div>';
        try {
            var data = await Dhm.api('/api/images/' + imageId + '/tags' + (force ? '?force=1' : ''));
            renderTags(data.tags, data.cached_at);
        } catch (e) {
            wrap.innerHTML = '<div class="empty" style="padding:30px 0">'
                + '<p class="empty__title">版本信息获取失败</p>'
                + '<p class="empty__desc">' + Dhm.escapeHtml(e.message || '请稍后重试') + '</p></div>';
        }
    }

    /* ----------------------------------------------------------------- view */
    function setView(view) {
        var next = (view === 'overall') ? 'overall' : parseInt(view, 10);
        state.view = next;
        if (imageSelect) imageSelect.setValue(next === 'overall' ? 'overall' : String(next));
        try {
            if (next === 'overall') {
                if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
            } else {
                window.history.replaceState(null, '', '#image-' + next);
            }
        } catch (e) { /* history may be unavailable */ }
        if (next === 'overall') renderOverall();
        else renderDetail(next);
    }

    function syncSelector(images) {
        var items = [{ value: 'overall', label: '总览' }].concat(images.map(function (img) {
            return { value: String(img.id), label: img.display_name };
        }));
        var current = state.view === 'overall' ? 'overall' : String(state.view);
        if (current !== 'overall' && !images.some(function (img) { return String(img.id) === current; })) {
            current = 'overall';
            state.view = 'overall';
        }
        imageSelect.setItems(items, current);
    }

    /* ---------------------------------------------------------------- load */
    async function loadOverview(soft) {
        if (!soft) {
            skeleton();
        }
        try {
            var data = await Dhm.api('/api/overview?days=' + state.days);
            state.data = data;
            syncSelector(data.images || []);
            if (state.view === 'overall') renderOverall();
            else renderDetail(state.view);
        } catch (e) {
            if (e.status === 401) return;
            Dhm.toast(e.message || '加载失败', 'error');
        }
    }

    function skeleton() {
        var wrap = el('kpiStrip');
        wrap.classList.remove('hidden');
        wrap.innerHTML = '';
        for (var i = 0; i < 3; i++) {
            var cell = document.createElement('div');
            cell.className = 'kpi';
            cell.innerHTML = '<div class="skeleton" style="height:10px;width:80px"></div>'
                + '<div class="skeleton" style="height:38px;width:60%;margin-top:14px"></div>'
                + '<div class="skeleton" style="height:10px;width:70px;margin-top:12px"></div>';
            wrap.appendChild(cell);
        }
        el('emptyPanel').classList.add('hidden');
        el('overviewGrid').classList.remove('hidden');
        ['chartTotals', 'chartDaily', 'chartDistribution'].forEach(function (id) {
            var host = el(id);
            if (!host) return;
            host.innerHTML = '<div class="skeleton" style="height:' + (id === 'chartTotals' ? 340 : 280) + 'px"></div>';
        });
        el('trendLegend').innerHTML = '';
        el('distributionLegend').innerHTML = '';
        el('ranking').innerHTML = '<div class="skeleton" style="height:150px;margin:8px 0"></div>';
    }

    /* -------------------------------------------------------------- actions */
    async function refreshAll(button) {
        var label = button.querySelector('.btn__label');
        button.classList.add('is-busy');
        if (label) label.textContent = '刷新中';
        try {
            var result = await Dhm.api('/api/refresh', { method: 'POST' });
            var message = result.status === 'success'
                ? '已刷新 ' + result.total + ' 个镜像'
                : '成功 ' + result.success + ' / 失败 ' + result.failed;
            Dhm.toast(message, result.failed > 0 ? 'warning' : 'success');
            await loadOverview(true);
        } catch (e) {
            Dhm.toast(e.message || '刷新失败', 'error');
        } finally {
            button.classList.remove('is-busy');
            if (label) label.textContent = '刷新';
        }
    }

    async function refreshOne(button) {
        if (state.view === 'overall') return;
        var label = button.querySelector('.btn__label');
        button.classList.add('is-busy');
        if (label) label.textContent = '刷新中';
        try {
            await Dhm.api('/api/images/' + state.view + '/refresh', { method: 'POST' });
            Dhm.toast('镜像已刷新', 'success');
            await loadOverview(true);
        } catch (e) {
            Dhm.toast(e.message || '刷新失败', 'error');
        } finally {
            button.classList.remove('is-busy');
            if (label) label.textContent = '刷新此镜像';
        }
    }

    async function pollHealth() {
        try {
            var health = await fetch('/api/health').then(function (r) { return r.json(); });
            if (state.data) renderStatus(Object.assign({}, state.data.summary, health));
            else renderStatus(health);
        } catch (e) {
            renderStatus({ scheduler_online: false });
        }
    }

    /* ---------------------------------------------------------------- bind */
    function bind() {
        daysSeg = Dhm.Segmented(el('daysSeg'), {
            label: '时间范围',
            value: state.days,
            items: [
                { value: 7, label: '7 天' },
                { value: 14, label: '14 天' },
                { value: 30, label: '30 天' },
                { value: 90, label: '90 天' }
            ],
            onChange: function (value) {
                state.days = value;
                loadOverview(false);
            }
        });

        scaleSeg = Dhm.Segmented(el('totalsScaleSeg'), {
            label: '纵轴刻度',
            value: state.scale,
            items: [
                { value: 'auto', label: '自动' },
                { value: 'linear', label: '线性' },
                { value: 'log', label: '对数' }
            ],
            onChange: function (value) {
                state.scale = value;
                try { window.localStorage.setItem(SCALE_KEY, value); } catch (e) { /* ignore */ }
                if (state.data && state.view === 'overall') renderOverall();
            }
        });

        imageSelect = Dhm.Select(el('imageSelect'), {
            label: '选择镜像',
            items: [{ value: 'overall', label: '总览' }],
            value: 'overall',
            onChange: function (value) { setView(value); }
        });

        el('refreshAll').addEventListener('click', function () { refreshAll(this); });
        el('refreshOne').addEventListener('click', function () { refreshOne(this); });
        el('refreshTags').addEventListener('click', function () {
            if (state.view !== 'overall') loadTags(state.view, true);
        });
        el('backToOverview').addEventListener('click', function () { setView('overall'); });

        window.addEventListener('hashchange', function () {
            var match = /^#image-(\d+)$/.exec(window.location.hash);
            setView(match ? match[1] : 'overall');
        });
    }

    document.addEventListener('app:ready', function () {
        bind();
        var match = /^#image-(\d+)$/.exec(window.location.hash);
        if (match) state.view = parseInt(match[1], 10);
        skeleton();
        loadOverview(true);
        pollHealth();
        setInterval(pollHealth, 45000);
    });

    document.addEventListener('theme:change', function () {
        if (!state.data) return;
        if (state.view === 'overall') renderOverall();
        else renderDetail(state.view);
    });
})();
