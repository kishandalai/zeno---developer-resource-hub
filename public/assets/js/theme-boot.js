(function () {
  try {
    var t = localStorage.getItem('zeno-theme');
    if (!t && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) t = 'dark';
    if (t === 'dark') document.documentElement.setAttribute('data-theme', 'dark');
    if (!document.documentElement.getAttribute('data-auth-status')) {
      document.documentElement.setAttribute('data-auth-status', 'loading');
    }
    window.dataLayer = window.dataLayer || [];
    if (typeof window.gtag !== 'function') {
      window.gtag = function () {
        window.dataLayer.push(arguments);
      };
    }
    window.gtag('consent', 'default', {
      analytics_storage: 'denied',
      ad_storage: 'denied',
      personalization_storage: 'denied',
    });
  } catch (e) {}
})();
