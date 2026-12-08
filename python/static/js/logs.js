/* Refresh logs: summary strip and expandable execution records. */
(function () {
    'use strict';

    var ICONS = Dhm.icons;

    function kpiCell(options) {
        var cell = document.createElement('div');
        cell.className = 'kpi';
        if (options.color) cell.style.setProperty('--kpi-color', options.color);
        cell.innerHTML = '<div class="kpi__label">' + (options.icon || '') + Dhm.escapeHtml(options.label) + '</div>'
            + '<div class="kpi__value">--</div>'
            + '<div class="kpi__meta">' + (options.meta || '') + '</div>';
        var valueNode = cell.querySelector('.kpi__value');
        if (typeof options.value === 'number') Dhm.countUp(valueNode, options.value);
        else valueNode.textContent = options.value == null ? '--' : options.value;
        return cell;
    }

    function renderStats(logs) {
        var wrap = Dhm.el('logStats');
        wrap.innerHTML = '';
        var total = logs.length;
        var success = logs.filter(function (log) { return log.status === 'success'; }).length;
        var rate = total ? Math.round((success / total) * 100) : 0;
        var last = logs[0] ? logs[0].started_at : null;

        wrap.appendChild(kpiCell({
            label: '采集记录',
            icon: ICONS.pulse,
            color: 'var(--c1)',
            value: total,
            meta: '<span>最近 100 条</span>'
        }));
        wrap.appendChild(kpiCell({
            label: '完全成功率',
            icon: ICONS.check,
            color: 'var(--c8)',
            value: total ? rate + '%' : '--',
            meta: '<span>成功 ' + success + ' / ' + total + '</span>'
        }));
        wrap.appendChild(kpiCell({
            label: '最近采集',
            icon: ICONS.clock,
            color: 'var(--c6)',
            value: last ? Dhm.formatRelative(last) : '--',
            meta: last ? '<span class="mono">' + Dhm.formatDateTime(last) + '</span>' : '<span>暂无记录</span>'
        }));

        Dhm.el('logsMeta').textContent = total ? '最近 ' + total + ' 条' : '暂无记录';
        Dhm.el('logsCount').textContent = '';
    }

    function parseDetails(log) {
        if (!log.details) return null;
        try {
            var parsed = JSON.parse(log.details);
            return Array.isArray(parsed) ? parsed : null;
        } catch (e) {
            return null;
        }
    }

    /* Upstream errors arrive as raw exception text; show the meaning, keep the
       original one hover away. */
    function errorNote(error) {
        var raw = String(error || '');
        if (error === 'not_found') return { text: '仓库不存在', raw: raw };
        if (/timeout|timed out/i.test(raw)) return { text: '连接超时', raw: raw };
        if (/unreachable|refused|retries|connection/i.test(raw)) return { text: '连接失败', raw: raw };
        var trimmed = raw.length > 24 ? raw.slice(0, 24) + '…' : raw;
        return { text: trimmed || '失败', raw: raw };
    }

    function detailsHtml(results) {
        if (!results || !results.length) {
            return '<div class="empty" style="padding:18px"><p class="empty__title">无逐镜像记录</p></div>';
        }
        return '<div class="run__items">' + results.map(function (item) {
            var ok = item.success;
            var failure = ok ? null : errorNote(item.error);
            var note = ok
                ? Dhm.formatCompact(item.pulls_total) + ' · ' + Dhm.formatCompact(item.pulls_per_day) + '/天'
                : failure.text;
            var tip = failure && failure.raw ? ' data-tip="' + Dhm.escapeHtml(failure.raw) + '"' : '';
            return '<div class="run__item' + (ok ? '' : ' run__item--bad') + '">'
                + '<span class="run__item-name">' + Dhm.escapeHtml(item.image) + '</span>'
                + '<span class="run__item-note"' + tip + '>' + Dhm.escapeHtml(note) + '</span>'
                + '</div>';
        }).join('') + '</div>';
    }

    function sourceLabel(source) {
        if (source === 'manual') return '手动';
        if (source === 'scheduled') return '定时';
        return source || '--';
    }

    function rowHtml(log, index) {
        var meta = Dhm.statusMeta(log.status);
        var results = parseDetails(log);
        var hasDetails = !!(results && results.length);

        return '<div class="run" data-index="' + index + '">'
            + '<div class="run__rail"><span class="run__dot ' + (meta.dot ? 'run__dot--' + meta.dot : '') + '"></span></div>'
            + '<div class="run__main" style="--run-color:var(--' + (meta.dot === 'ok' ? 'ok' : meta.dot === 'warn' ? 'warn' : meta.dot === 'bad' ? 'bad' : 'accent') + ')">'
            + '<div class="run__head" role="button" tabindex="' + (hasDetails ? '0' : '-1') + '" aria-expanded="false">'
            + '<span class="run__time">' + Dhm.escapeHtml(Dhm.formatDateTime(log.started_at)) + '</span>'
            + '<span><span class="badge">' + Dhm.escapeHtml(sourceLabel(log.source)) + '</span></span>'
            + '<span><span class="badge ' + meta.cls + '">' + Dhm.escapeHtml(meta.label) + '</span></span>'
            + '<span class="run__counts">' + (log.success_count || 0) + ' / ' + (log.total_images || 0) + '</span>'
            + '<span class="run__dur">' + Dhm.escapeHtml(Dhm.formatDuration(log.duration_ms)) + '</span>'
            + (hasDetails ? Dhm.icon('chevron-down', 'run__chev') : '<span></span>')
            + '</div>'
            + '<div class="run__body"><div>' + detailsHtml(results) + '</div></div>'
            + '</div></div>';
    }

    function render(logs) {
        renderStats(logs);
        var wrap = Dhm.el('logsList');
        if (!logs.length) {
            wrap.innerHTML = '<div class="empty">'
                + '<div class="empty__mark">' + ICONS.clock + '</div>'
                + '<p class="empty__title">暂无刷新记录</p>'
                + '<p class="empty__desc">首次采集会在启动后自动执行。</p></div>';
            return;
        }
        wrap.innerHTML = logs.map(rowHtml).join('');
    }

    function toggle(row) {
        var wasOpen = row.classList.contains('is-open');
        row.classList.toggle('is-open', !wasOpen);
        var head = row.querySelector('.run__head');
        if (head) head.setAttribute('aria-expanded', wasOpen ? 'false' : 'true');
    }

    async function load() {
        var wrap = Dhm.el('logsList');
        wrap.innerHTML = '<div style="padding:14px 12px"><div class="skeleton" style="height:120px"></div></div>';
        try {
            var logs = await Dhm.api('/api/logs?limit=100');
            render(logs);
        } catch (e) {
            if (e.status === 401) return;
            wrap.innerHTML = '<div class="empty"><p class="empty__title">'
                + Dhm.escapeHtml(e.message || '加载失败') + '</p></div>';
        }
    }

    document.addEventListener('app:ready', function () {
        Dhm.el('reloadLogs').addEventListener('click', load);
        Dhm.el('logsList').addEventListener('click', function (event) {
            var head = event.target.closest('.run__head');
            if (!head) return;
            toggle(head.closest('.run'));
        });
        Dhm.el('logsList').addEventListener('keydown', function (event) {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            var head = event.target.closest('.run__head');
            if (!head) return;
            event.preventDefault();
            toggle(head.closest('.run'));
        });
        load();
    });
})();
