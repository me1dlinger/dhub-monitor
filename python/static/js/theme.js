/* Apply the saved theme before first paint to avoid a flash.
 * With no saved choice, follow the operating system. */
(function () {
    var theme = 'dark';
    try {
        var stored = window.localStorage.getItem('dhm-theme');
        if (stored === 'dark' || stored === 'light') {
            theme = stored;
        } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
            theme = 'light';
        }
    } catch (e) {
        theme = 'dark';
    }
    document.documentElement.setAttribute('data-theme', theme);
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#0c0a08' : '#f6f3ed');
})();
