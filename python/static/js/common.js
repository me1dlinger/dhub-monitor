/* Shared toolkit: auth, API access, theme, toasts, modal, tooltip, custom
 * select and segmented control, formatting helpers.
 *
 * Every interactive control here is a real custom component — the browser's
 * native <select> never appears in the UI.
 */
(function () {
    'use strict';

    var TOKEN_KEY = 'dhm-token';
    var THEME_KEY = 'dhm-theme';

    var body = document.body;
    var authEnabled = body.dataset.authEnabled === 'true';
    var defaultDays = parseInt(body.dataset.defaultDays, 10) || 14;

    function el(id) {
        return document.getElementById(id);
    }

    /* --------------------------------------------------------------- icons */
    var ICONS = {
        refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4.5V11h-6.5"/></svg>',
        plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
        trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="M18.5 7l-1 13h-11l-1-13"/></svg>',
        external: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6"/><path d="M10.5 13.5L20 4"/><path d="M19 15v4.5a.5.5 0 0 1-.5.5h-13a.5.5 0 0 1-.5-.5v-13a.5.5 0 0 1 .5-.5H10"/></svg>',
        check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7"/></svg>',
        alert: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 7v6"/><circle cx="12" cy="17" r=".6" fill="currentColor"/></svg>',
        info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5"/><circle cx="12" cy="8" r=".6" fill="currentColor"/></svg>',
        chevron: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 9.5l6 6 6-6"/></svg>',
        arrowLeft: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M19 12H5"/><path d="M11 6l-6 6 6 6"/></svg>',
        layers: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5l8.5 4.6-8.5 4.6-8.5-4.6L12 3.5z"/><path d="M3.5 12.6L12 17.2l8.5-4.6"/></svg>',
        trend: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 17.5l6-6 3.5 3.5 7.5-8"/><path d="M15.5 7h5v5"/></svg>',
        box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M20.5 8l-8.5-4.5L3.5 8v8l8.5 4.5L20.5 16V8z"/><path d="M3.5 8l8.5 4.5L20.5 8"/><path d="M12 12.5V20.5"/></svg>',
        clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/></svg>',
        pulse: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 12h4l2-5 3.5 10 2-5h5.5"/></svg>'
    };

    /* ------------------------------------------------------------- storage */
    function storageGet(key) {
        try { return window.localStorage.getItem(key); } catch (e) { return null; }
    }
    function storageSet(key, value) {
        try { window.localStorage.setItem(key, value); } catch (e) { /* ignore */ }
    }
    function storageRemove(key) {
        try { window.localStorage.removeItem(key); } catch (e) { /* ignore */ }
    }

    function getToken() { return storageGet(TOKEN_KEY); }
    function setToken(token) { storageSet(TOKEN_KEY, token); }
    function clearToken() { storageRemove(TOKEN_KEY); }

    /* ----------------------------------------------------------------- api */
    async function api(path, options) {
        options = options || {};
        var headers = Object.assign({}, options.headers || {});
        var token = getToken();
        if (token) headers['Authorization'] = 'Bearer ' + token;
        if (options.body && typeof options.body === 'string' && !headers['Content-Type']) {
            headers['Content-Type'] = 'application/json';
        }

        var response = await fetch(path, Object.assign({}, options, { headers: headers }));
        var text = await response.text();
        var data = null;
        if (text) {
            try { data = JSON.parse(text); } catch (e) { data = null; }
        }

        if (response.status === 401 && authEnabled) {
            clearToken();
            showLogin();
            var unauthorized = new Error('未授权');
            unauthorized.status = 401;
            throw unauthorized;
        }
        if (!response.ok) {
            var message = (data && (data.message || data.error)) || ('请求失败 (' + response.status + ')');
            var error = new Error(message);
            error.status = response.status;
            error.data = data;
            throw error;
        }
        return data;
    }

    function json(value) { return JSON.stringify(value); }

    /* -------------------------------------------------------------- screens */
    function showBoot() {
        el('boot').classList.remove('hidden', 'is-out');
        el('auth').classList.add('hidden');
        el('app').classList.add('hidden');
    }

    function showLogin() {
        el('boot').classList.add('is-out');
        window.setTimeout(function () { el('boot').classList.add('hidden'); }, 420);
        el('app').classList.add('hidden');
        el('auth').classList.remove('hidden');
        var input = el('authKey');
        if (input) setTimeout(function () { input.focus(); }, 90);
    }

    function showApp() {
        el('boot').classList.add('is-out');
        window.setTimeout(function () { el('boot').classList.add('hidden'); }, 420);
        el('auth').classList.add('hidden');
        el('app').classList.remove('hidden');
        document.dispatchEvent(new CustomEvent('app:ready'));
    }

    async function verifyToken(token) {
        try {
            var response = await fetch('/api/auth/verify', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: json({ token: token })
            });
            return response.ok;
        } catch (e) {
            return false;
        }
    }

    async function initAuth() {
        if (!authEnabled) {
            showApp();
            return;
        }
        var token = getToken();
        if (!token) {
            showLogin();
            return;
        }
        if (await verifyToken(token)) {
            showApp();
        } else {
            clearToken();
            showLogin();
        }
    }

    function bindLogin() {
        var form = el('authForm');
        if (!form) return;

        form.addEventListener('submit', async function (event) {
            event.preventDefault();
            var input = el('authKey');
            var button = el('authSubmit');
            var errorBox = el('authError');
            var key = (input.value || '').trim();
            errorBox.classList.remove('is-visible');
            if (!key) {
                errorBox.textContent = '请输入访问密钥';
                errorBox.classList.add('is-visible');
                return;
            }

            button.disabled = true;
            var original = button.innerHTML;
            button.innerHTML = '<span class="spin"></span>';

            try {
                var response = await fetch('/api/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: json({ key: key })
                });
                var data = await response.json().catch(function () { return {}; });
                if (response.ok && data.token) {
                    setToken(data.token);
                    window.location.reload();
                    return;
                }
                errorBox.textContent = response.status === 429
                    ? '尝试次数过多，请稍后再试'
                    : '密钥错误';
                errorBox.classList.add('is-visible');
                input.select();
            } catch (e) {
                errorBox.textContent = '连接失败，请检查网络';
                errorBox.classList.add('is-visible');
            } finally {
                button.disabled = false;
                button.innerHTML = original;
            }
        });
    }

    /* --------------------------------------------------------------- theme */
    function currentTheme() {
        return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light';
    }

    function themeColor(theme) {
        return theme === 'dark' ? '#08090b' : '#f6f4ef';
    }

    function applyTheme(theme) {
        var next = theme === 'dark' ? 'dark' : 'light';
        document.documentElement.setAttribute('data-theme', next);
        storageSet(THEME_KEY, next);
        var meta = document.querySelector('meta[name="theme-color"]');
        if (meta) meta.setAttribute('content', themeColor(next));
        document.dispatchEvent(new CustomEvent('theme:change', { detail: { theme: next } }));
    }

    function bindTheme() {
        var button = el('themeToggle');
        if (!button) return;
        button.addEventListener('click', function () {
            applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
        });
    }

    /* --------------------------------------------------------------- toast */
    function toast(message, type) {
        var wrap = el('toasts');
        if (!wrap) return;
        var kind = type === 'success' ? 'ok' : (type || 'info');
        var icon = kind === 'ok' ? ICONS.check : ('bad' === kind ? ICONS.alert : (kind === 'warn' ? ICONS.alert : ICONS.info));
        var node = document.createElement('div');
        node.className = 'toast toast--' + kind;
        node.setAttribute('role', 'status');
        node.innerHTML = '<span class="toast__icon">' + icon + '</span><span class="toast__text"></span>';
        node.querySelector('.toast__text').textContent = message;
        wrap.appendChild(node);
        while (wrap.children.length > 3) wrap.removeChild(wrap.firstChild);
        requestAnimationFrame(function () { node.classList.add('is-in'); });
        setTimeout(function () {
            node.classList.remove('is-in');
            node.classList.add('is-out');
            setTimeout(function () { node.remove(); }, 300);
        }, 3600);
    }

    /* -------------------------------------------------------------- confirm */
    function confirmDialog(options) {
        options = options || {};
        return new Promise(function (resolve) {
            var root = el('modalRoot');
            root.innerHTML = '';

            var backdrop = document.createElement('div');
            backdrop.className = 'modal-backdrop';

            var box = document.createElement('div');
            box.className = 'modal';
            box.setAttribute('role', 'dialog');
            box.setAttribute('aria-modal', 'true');
            box.setAttribute('aria-label', options.title || '确认操作');

            var title = document.createElement('h3');
            title.className = 'modal__title';
            title.textContent = options.title || '确认操作';

            box.appendChild(title);
            if (options.message) {
                var text = document.createElement('p');
                text.className = 'modal__text';
                text.textContent = options.message;
                box.appendChild(text);
            }

            var actions = document.createElement('div');
            actions.className = 'modal__actions';

            var cancel = document.createElement('button');
            cancel.type = 'button';
            cancel.className = 'btn btn--ghost';
            cancel.textContent = options.cancelText || '取消';

            var confirm = document.createElement('button');
            confirm.type = 'button';
            confirm.className = 'btn ' + (options.danger ? 'btn--danger' : 'btn--primary');
            confirm.textContent = options.confirmText || '确认';

            actions.appendChild(cancel);
            actions.appendChild(confirm);
            box.appendChild(actions);
            root.appendChild(backdrop);
            root.appendChild(box);
            root.classList.add('is-open');

            function onKey(event) {
                if (event.key === 'Escape') close(false);
                if (event.key === 'Tab') {
                    event.preventDefault();
                    (document.activeElement === confirm ? cancel : confirm).focus();
                }
            }

            function close(result) {
                root.classList.remove('is-open');
                root.innerHTML = '';
                document.removeEventListener('keydown', onKey);
                resolve(result);
            }

            cancel.addEventListener('click', function () { close(false); });
            confirm.addEventListener('click', function () { close(true); });
            backdrop.addEventListener('click', function () { close(false); });
            document.addEventListener('keydown', onKey);
            setTimeout(function () { confirm.focus(); }, 40);
        });
    }

    /* -------------------------------------------------------------- tooltip */
    var tipEl = el('tip');
    var tipTimer = null;
    var tipTarget = null;

    function placeTip(target) {
        if (!tipEl || !target) return;
        var rect = target.getBoundingClientRect();
        tipEl.hidden = false;
        tipEl.textContent = target.getAttribute('data-tip') || '';
        var box = tipEl.getBoundingClientRect();
        var left = rect.left + rect.width / 2 - box.width / 2;
        left = Math.max(8, Math.min(left, window.innerWidth - box.width - 8));
        var top = rect.top - box.height - 8;
        if (top < 8) top = rect.bottom + 8;
        tipEl.style.left = left + 'px';
        tipEl.style.top = top + 'px';
    }

    function hideTip() {
        clearTimeout(tipTimer);
        tipTimer = null;
        tipTarget = null;
        if (tipEl) tipEl.hidden = true;
    }

    function bindTooltip() {
        if (!tipEl) return;
        function over(event) {
            var target = event.target.closest && event.target.closest('[data-tip]');
            if (!target || target === tipTarget) return;
            hideTip();
            tipTarget = target;
            tipTimer = setTimeout(function () { placeTip(target); }, 220);
        }
        function out(event) {
            var target = event.target.closest && event.target.closest('[data-tip]');
            if (!target) return;
            if (target.contains(event.relatedTarget)) return;
            hideTip();
        }
        document.addEventListener('pointerover', over);
        document.addEventListener('pointerout', out);
        document.addEventListener('focusin', function (event) {
            if (event.target.closest && event.target.closest('[data-tip]')) placeTip(event.target.closest('[data-tip]'));
        });
        document.addEventListener('focusout', hideTip);
        window.addEventListener('scroll', hideTip, true);
    }

    /* --------------------------------------------------------------- select */
    var selectSeq = 0;

    function Select(host, options) {
        options = options || {};
        var id = 'sel-' + (++selectSeq);
        var state = { items: [], value: null, open: false, cursor: 0, disabled: false };

        host.classList.add('sel');
        host.innerHTML = '';

        var trigger = document.createElement('button');
        trigger.type = 'button';
        trigger.className = 'sel__trigger';
        trigger.setAttribute('aria-haspopup', 'listbox');
        trigger.setAttribute('aria-expanded', 'false');
        trigger.setAttribute('aria-controls', id + '-list');
        trigger.setAttribute('aria-label', options.label || '选择');
        trigger.innerHTML = '<span class="sel__dot"></span><span class="sel__value"></span>' + ICONS.chevron;
        trigger.querySelector('svg').classList.add('sel__chev');

        var pop = document.createElement('div');
        pop.className = 'sel__pop';
        pop.innerHTML = '<div class="sel__list" role="listbox" id="' + id + '-list"></div>';

        host.appendChild(trigger);
        host.appendChild(pop);

        var valueNode = trigger.querySelector('.sel__value');
        var list = pop.querySelector('.sel__list');

        function itemAt(index) {
            return state.items[index];
        }

        function renderList() {
            list.innerHTML = '';
            state.items.forEach(function (item, index) {
                var option = document.createElement('button');
                option.type = 'button';
                option.className = 'sel__opt';
                option.id = id + '-opt-' + index;
                option.setAttribute('role', 'option');
                option.setAttribute('aria-selected', item.value === state.value ? 'true' : 'false');
                if (item.meta) {
                    option.innerHTML = '<span class="sel__opt-dot"></span>'
                        + '<span class="sel__opt-label"></span><span class="sel__opt-meta"></span>';
                    option.querySelector('.sel__opt-label').textContent = item.label;
                    option.querySelector('.sel__opt-meta').textContent = item.meta;
                } else {
                    option.innerHTML = '<span class="sel__opt-dot"></span><span class="sel__opt-label"></span>';
                    option.querySelector('.sel__opt-label').textContent = item.label;
                }
                option.addEventListener('click', function () {
                    choose(item.value);
                    close();
                    trigger.focus();
                });
                list.appendChild(option);
            });
        }

        function syncCursor() {
            Array.prototype.forEach.call(list.children, function (child, index) {
                child.classList.toggle('is-cursor', index === state.cursor);
            });
            var current = list.children[state.cursor];
            if (current) {
                trigger.setAttribute('aria-activedescendant', current.id);
                current.scrollIntoView({ block: 'nearest' });
            }
        }

        function align() {
            host.classList.remove('sel--start', 'sel--end', 'sel--up');
            var triggerRect = trigger.getBoundingClientRect();
            var popWidth = Math.min(300, Math.max(240, pop.offsetWidth || 240));
            if (triggerRect.left + popWidth > window.innerWidth - 12) host.classList.add('sel--end');
            else host.classList.add('sel--start');
            var rect = pop.getBoundingClientRect();
            if (state.open && rect.bottom > window.innerHeight - 12) host.classList.add('sel--up');
        }

        function open() {
            if (state.open || state.disabled) return;
            state.open = true;
            host.classList.add('is-open');
            trigger.setAttribute('aria-expanded', 'true');
            state.cursor = Math.max(0, state.items.findIndex(function (item) { return item.value === state.value; }));
            syncCursor();
            align();
        }

        function close() {
            if (!state.open) return;
            state.open = false;
            host.classList.remove('is-open');
            trigger.setAttribute('aria-expanded', 'false');
        }

        function choose(value) {
            if (value === state.value) return;
            state.value = value;
            var item = state.items.find(function (entry) { return entry.value === value; });
            valueNode.textContent = item ? item.label : (options.placeholder || '');
            renderList();
            if (options.onChange) options.onChange(value, item);
        }

        function move(delta) {
            if (!state.open) {
                open();
                return;
            }
            state.cursor = (state.cursor + delta + state.items.length) % state.items.length;
            syncCursor();
        }

        trigger.addEventListener('click', function () {
            if (state.open) close();
            else open();
        });

        trigger.addEventListener('keydown', function (event) {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                event.preventDefault();
                move(event.key === 'ArrowDown' ? 1 : -1);
            } else if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                if (state.open) {
                    var item = itemAt(state.cursor);
                    if (item) choose(item.value);
                    close();
                } else {
                    open();
                }
            } else if (event.key === 'Escape') {
                close();
            } else if (event.key === 'Home') {
                event.preventDefault();
                state.cursor = 0;
                syncCursor();
            } else if (event.key === 'End') {
                event.preventDefault();
                state.cursor = state.items.length - 1;
                syncCursor();
            }
        });

        document.addEventListener('pointerdown', function (event) {
            if (state.open && !host.contains(event.target)) close();
        });

        window.addEventListener('resize', function () { close(); align(); });

        var api = {
            setItems: function (items, value) {
                state.items = items || [];
                if (value !== undefined) {
                    state.value = value;
                } else if (!state.items.some(function (item) { return item.value === state.value; })) {
                    state.value = state.items.length ? state.items[0].value : null;
                }
                var item = state.items.find(function (entry) { return entry.value === state.value; });
                valueNode.textContent = item ? item.label : (options.placeholder || '');
                renderList();
                align();
            },
            getValue: function () { return state.value; },
            setValue: function (value) {
                var item = state.items.find(function (entry) { return entry.value === value; });
                state.value = item ? value : state.value;
                var current = state.items.find(function (entry) { return entry.value === state.value; });
                valueNode.textContent = current ? current.label : (options.placeholder || '');
                renderList();
            },
            setDisabled: function (disabled) {
                state.disabled = !!disabled;
                trigger.disabled = state.disabled;
            }
        };

        if (options.items) api.setItems(options.items, options.value);
        requestAnimationFrame(align);
        return api;
    }

    /* ------------------------------------------------------------ segmented */
    function Segmented(host, options) {
        options = options || {};
        var items = options.items || [];
        host.classList.add('seg');
        host.setAttribute('role', 'group');
        host.setAttribute('aria-label', options.label || '选项');
        host.innerHTML = '<span class="seg__thumb"></span>';

        var buttons = items.map(function (item) {
            var button = document.createElement('button');
            button.type = 'button';
            button.className = 'seg__btn';
            button.textContent = item.label;
            button.setAttribute('data-value', item.value);
            button.setAttribute('aria-pressed', 'false');
            button.addEventListener('click', function () {
                setValue(item.value);
                if (options.onChange) options.onChange(item.value);
            });
            host.appendChild(button);
            return button;
        });

        var thumb = host.querySelector('.seg__thumb');
        var value = options.value;

        function place() {
            var active = buttons.find(function (button) { return button.getAttribute('data-value') === String(value); });
            if (!active) return;
            var hostRect = host.getBoundingClientRect();
            var rect = active.getBoundingClientRect();
            thumb.style.width = rect.width + 'px';
            thumb.style.transform = 'translateX(' + (rect.left - hostRect.left - 1) + 'px)';
        }

        function setValue(next, silent) {
            value = next;
            buttons.forEach(function (button) {
                var on = button.getAttribute('data-value') === String(next);
                button.classList.toggle('is-active', on);
                button.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            place();
            if (!silent && options.onChange) options.onChange(next);
        }

        setValue(options.value, true);
        requestAnimationFrame(place);
        window.addEventListener('resize', place);
        if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);

        host.addEventListener('keydown', function (event) {
            if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
            event.preventDefault();
            var index = buttons.findIndex(function (button) { return button.getAttribute('data-value') === String(value); });
            index = Math.max(0, Math.min(buttons.length - 1, index + (event.key === 'ArrowRight' ? 1 : -1)));
            setValue(buttons[index].getAttribute('data-value'));
        });

        return { setValue: setValue, getValue: function () { return value; }, relayout: place };
    }

    /* ---------------------------------------------------------- formatting */
    function parseDate(value) {
        if (!value) return null;
        var text = String(value);
        var date = /^\d{4}-\d{2}-\d{2}$/.test(text) ? new Date(text + 'T00:00:00') : new Date(text);
        return isNaN(date.getTime()) ? null : date;
    }

    function formatNumber(value) {
        if (value === null || value === undefined || value === '') return '--';
        var number = Number(value);
        return isNaN(number) ? String(value) : number.toLocaleString('zh-CN');
    }

    function formatCompact(value) {
        var number = Number(value) || 0;
        var abs = Math.abs(number);
        if (abs >= 1e8) return (number / 1e8).toFixed(abs >= 1e9 ? 1 : 2).replace(/\.?0+$/, '') + '亿';
        if (abs >= 1e4) return (number / 1e4).toFixed(abs >= 1e5 ? 1 : 2).replace(/\.?0+$/, '') + '万';
        return number.toLocaleString('zh-CN');
    }

    function formatDate(value) {
        var date = parseDate(value);
        if (!date) return '--';
        return (date.getMonth() + 1) + '/' + date.getDate();
    }

    function pad(number) {
        return String(number).padStart(2, '0');
    }

    function formatDateTime(value) {
        var date = parseDate(value);
        if (!date) return '--';
        return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate())
            + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
    }

    function formatTime(value) {
        var date = parseDate(value);
        if (!date) return '--';
        return pad(date.getHours()) + ':' + pad(date.getMinutes());
    }

    function formatRelative(value) {
        var date = parseDate(value);
        if (!date) return '--';
        var seconds = Math.round((Date.now() - date.getTime()) / 1000);
        if (seconds < 0) seconds = 0;
        if (seconds < 45) return '刚刚';
        var minutes = Math.round(seconds / 60);
        if (minutes < 60) return minutes + ' 分钟前';
        var hours = Math.round(minutes / 60);
        if (hours < 24) return hours + ' 小时前';
        return Math.round(hours / 24) + ' 天前';
    }

    function formatDuration(ms) {
        var value = Number(ms) || 0;
        if (value < 1000) return value + ' ms';
        if (value < 60000) return (value / 1000).toFixed(value < 10000 ? 1 : 0) + ' s';
        return Math.floor(value / 60000) + ' min ' + Math.round((value % 60000) / 1000) + ' s';
    }

    function escapeHtml(value) {
        return String(value === null || value === undefined ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function prefersReducedMotion() {
        return window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    }

    function countUp(node, target, options) {
        options = options || {};
        var value = Number(target) || 0;
        if (prefersReducedMotion()) {
            node.textContent = formatNumber(value);
            return;
        }
        var duration = options.duration || 760;
        var started = performance.now();
        function frame(now) {
            var progress = Math.min(1, (now - started) / duration);
            var eased = 1 - Math.pow(1 - progress, 4);
            node.textContent = formatNumber(Math.round(value * eased));
            if (progress < 1) requestAnimationFrame(frame);
        }
        requestAnimationFrame(frame);
    }

    function statusMeta(status) {
        switch (status) {
            case 'success': return { label: '成功', cls: 'badge--ok', dot: 'ok' };
            case 'partial': return { label: '部分成功', cls: 'badge--warn', dot: 'warn' };
            case 'failed': return { label: '失败', cls: 'badge--bad', dot: 'bad' };
            case 'running': return { label: '运行中', cls: 'badge--accent', dot: 'warn' };
            default: return { label: status || '未知', cls: '', dot: '' };
        }
    }

    /* -------------------------------------------------------------- reveal */
    function bindReveal() {
        var nodes = document.querySelectorAll('.reveal:not(.is-in)');
        if (!nodes.length) return;
        if (!('IntersectionObserver' in window) || prefersReducedMotion()) {
            nodes.forEach(function (node) { node.classList.add('is-in'); });
            return;
        }
        var observer = new IntersectionObserver(function (entries) {
            entries.forEach(function (entry) {
                if (!entry.isIntersecting) return;
                entry.target.classList.add('is-in');
                observer.unobserve(entry.target);
            });
        }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
        nodes.forEach(function (node) { observer.observe(node); });
    }

    /* ------------------------------------------------------------ bootstrap */
    document.addEventListener('DOMContentLoaded', function () {
        bindTheme();
        bindLogin();
        bindTooltip();
        bindReveal();
        initAuth();
    });

    window.Dhm = {
        api: api,
        json: json,
        getToken: getToken,
        setToken: setToken,
        clearToken: clearToken,
        authEnabled: authEnabled,
        defaultDays: defaultDays,
        showLogin: showLogin,
        toast: toast,
        confirmDialog: confirmDialog,
        Select: Select,
        Segmented: Segmented,
        formatNumber: formatNumber,
        formatCompact: formatCompact,
        formatDate: formatDate,
        formatDateTime: formatDateTime,
        formatTime: formatTime,
        formatRelative: formatRelative,
        formatDuration: formatDuration,
        escapeHtml: escapeHtml,
        countUp: countUp,
        currentTheme: currentTheme,
        applyTheme: applyTheme,
        statusMeta: statusMeta,
        prefersReducedMotion: prefersReducedMotion,
        icons: ICONS,
        reveal: bindReveal,
        el: el
    };
})();
