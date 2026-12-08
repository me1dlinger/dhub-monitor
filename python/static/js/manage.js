/* Image management: add, list, refresh one, remove. */
(function () {
    'use strict';

    var ICONS = Dhm.icons;

    function hubUrl(img) {
        var path = img.namespace === 'library'
            ? '_/' + encodeURIComponent(img.name)
            : 'r/' + encodeURIComponent(img.namespace) + '/' + encodeURIComponent(img.name);
        return 'https://hub.docker.com/' + path;
    }

    function seriesColor(index) {
        var value = getComputedStyle(document.documentElement)
            .getPropertyValue('--c' + ((index % 9) + 1)).trim();
        return value || 'var(--accent)';
    }

    function markText(img) {
        return (img.namespace === 'library' ? img.name : img.namespace).slice(0, 2);
    }

    function skeleton() {
        var body = Dhm.el('imagesBody');
        body.innerHTML = '';
        for (var i = 0; i < 3; i++) {
            var row = document.createElement('div');
            row.className = 'list__row';
            row.innerHTML = '<div class="list__cell" style="grid-column:1/-1">'
                + '<div class="skeleton" style="height:34px"></div></div>';
            body.appendChild(row);
        }
        Dhm.el('imagesCount').textContent = '';
    }

    function rowHtml(img, index) {
        var latest = img.latest;
        var total = latest ? Dhm.formatNumber(latest.pulls_total) : '--';
        var rate = latest ? Dhm.formatCompact(latest.avg_pulls_per_day) : '--';
        var observed = latest ? Dhm.formatRelative(latest.captured_at) : '等待采集';

        return '<div class="list__row" data-id="' + img.id + '" style="--row-color:' + seriesColor(index) + '">'
            + '<div class="list__cell list__img">'
            + '<span class="list__mark">' + Dhm.escapeHtml(markText(img)) + '</span>'
            + '<span class="list__names"><span class="list__name">' + Dhm.escapeHtml(img.display_name) + '</span>'
            + '<span class="list__slug">' + Dhm.escapeHtml(img.namespace + '/' + img.name) + '</span></span></div>'
            + '<div class="list__cell list__cell--num" data-label="累计">' + total + '</div>'
            + '<div class="list__cell list__cell--num" data-label="日均">' + rate + '</div>'
            + '<div class="list__cell list__cell--time" data-label="最近"><span class="badge">' + Dhm.escapeHtml(observed) + '</span></div>'
            + '<div class="list__cell list__actions">'
            + '<a class="icon-btn icon-btn--sm" href="' + hubUrl(img) + '" target="_blank" rel="noopener noreferrer"'
            + ' aria-label="在 Docker Hub 打开" data-tip="在 Docker Hub 打开">' + ICONS.external + '</a>'
            + '<button type="button" class="icon-btn icon-btn--sm" data-action="refresh" aria-label="刷新" data-tip="刷新">' + ICONS.refresh + '</button>'
            + '<button type="button" class="icon-btn icon-btn--sm icon-btn--danger" data-action="delete" aria-label="移除" data-tip="移除">' + ICONS.trash + '</button>'
            + '</div></div>';
    }

    function render(images) {
        var body = Dhm.el('imagesBody');
        Dhm.el('imagesCount').textContent = images.length ? images.length + ' 个' : '';
        Dhm.el('manageMeta').textContent = images.length ? '' : '暂无监控仓库';

        if (!images.length) {
            body.innerHTML = '<div class="empty">'
                + '<div class="empty__mark">' + ICONS.box + '</div>'
                + '<p class="empty__title">还没有监控仓库</p>'
                + '<p class="empty__desc">在上方填写命名空间与仓库名即可开始采集。</p></div>';
            return;
        }
        body.innerHTML = images.map(function (img, index) { return rowHtml(img, index); }).join('');
    }

    async function load() {
        skeleton();
        try {
            var images = await Dhm.api('/api/images');
            render(images);
        } catch (e) {
            if (e.status === 401) return;
            Dhm.el('imagesBody').innerHTML = '<div class="empty"><p class="empty__title">'
                + Dhm.escapeHtml(e.message || '加载失败') + '</p></div>';
        }
    }

    function bindForm() {
        var form = Dhm.el('addForm');
        var note = Dhm.el('addNote');

        form.addEventListener('submit', async function (event) {
            event.preventDefault();
            var button = Dhm.el('addSubmit');
            var label = button.querySelector('.btn__label');
            note.className = 'note';
            note.textContent = '';

            var payload = {
                namespace: Dhm.el('namespace').value.trim().toLowerCase(),
                name: Dhm.el('name').value.trim().toLowerCase(),
                display_name: Dhm.el('displayName').value.trim()
            };
            if (!payload.namespace || !payload.name) {
                note.className = 'note note--err';
                note.textContent = '请填写命名空间与仓库名';
                (payload.namespace ? Dhm.el('name') : Dhm.el('namespace')).focus();
                return;
            }

            button.classList.add('is-busy');
            if (label) label.textContent = '添加中';
            try {
                var created = await Dhm.api('/api/images', { method: 'POST', body: Dhm.json(payload) });
                note.className = 'note note--ok';
                note.textContent = '已添加';
                Dhm.toast('镜像已添加', 'success');
                form.reset();
                await load();
                if (created && created.id) {
                    var row = document.querySelector('.list__row[data-id="' + created.id + '"]');
                    if (row) row.classList.add('is-new');
                }
                Dhm.el('namespace').focus();
            } catch (e) {
                note.className = 'note note--err';
                note.textContent = e.message || '添加失败';
            } finally {
                button.classList.remove('is-busy');
                if (label) label.textContent = '添加';
            }
        });
    }

    function bindTable() {
        Dhm.el('imagesBody').addEventListener('click', async function (event) {
            var button = event.target.closest('button[data-action]');
            if (!button) return;
            var row = button.closest('.list__row[data-id]');
            var id = row ? row.dataset.id : null;
            if (!id) return;
            var action = button.dataset.action;

            if (action === 'refresh') {
                button.classList.add('is-busy');
                button.innerHTML = '<span class="spin"></span>';
                try {
                    await Dhm.api('/api/images/' + id + '/refresh', { method: 'POST' });
                    Dhm.toast('镜像已刷新', 'success');
                    await load();
                } catch (e) {
                    Dhm.toast(e.message || '刷新失败', 'error');
                    button.classList.remove('is-busy');
                    button.innerHTML = ICONS.refresh;
                }
                return;
            }

            if (action === 'delete') {
                var name = row.querySelector('.list__name');
                var confirmed = await Dhm.confirmDialog({
                    title: '移除镜像',
                    message: '停止监控「' + (name ? name.textContent : '该镜像') + '」？已有的历史数据会一并删除。',
                    confirmText: '移除',
                    danger: true
                });
                if (!confirmed) return;
                try {
                    await Dhm.api('/api/images/' + id, { method: 'DELETE' });
                    Dhm.toast('镜像已移除', 'success');
                    await load();
                } catch (e) {
                    Dhm.toast(e.message || '移除失败', 'error');
                }
            }
        });
    }

    document.addEventListener('app:ready', function () {
        bindForm();
        bindTable();
        Dhm.el('reloadImages').addEventListener('click', load);
        load();
    });

    document.addEventListener('theme:change', load);
})();
