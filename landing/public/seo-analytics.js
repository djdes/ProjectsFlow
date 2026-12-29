// Included by Express only for public HTML with explicitly configured counter IDs.
(() => {
  const { ga, ym } = document.currentScript.dataset;
  if (!ga && !ym) return;
  const key = 'pf.analytics.v1';
  // A new analytics service or a new ID needs a fresh decision.
  const consent = 'yes:' + (ym || '') + ':' + (ga || '');
  const locale = document.documentElement.lang.split('-')[0];
  const copy = ({
    en: ['Site analytics', 'Analytics settings', 'Privacy policy', 'Allow analytics cookies for', 'Allow', 'Decline'],
    uz: ['Sayt tahlili', 'Tahlil sozlamalari', 'Maxfiylik siyosati', 'Tahlil uchun cookie fayllariga ruxsat berasizmi?', 'Ruxsat berish', 'Rad etish'],
  })[locale] || ['Аналитика сайта', 'Настроить аналитику', 'Политика конфиденциальности',
    'Разрешить аналитику посещений с использованием файлов cookie?', 'Разрешить', 'Отказаться'];
  const stored = () => {
    try { return localStorage.getItem(key); } catch { return null; }
  };
  const load = src => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    document.head.append(script);
  };
  let active = false;
  function enable() {
    if (active) return;
    active = true;
    const url = location.origin + location.pathname;
    function gtag() { window.dataLayer.push(arguments); }
    if (ga) {
      window.dataLayer = window.dataLayer || [];
      gtag('js', new Date());
      gtag('config', ga, { page_location: url, allow_google_signals: false, allow_ad_personalization_signals: false });
      load('https://www.googletagmanager.com/gtag/js?id=' + ga);
    }
    if (ym) {
      window.ym = function () { (window.ym.a = window.ym.a || []).push(arguments); };
      window.ym.l = Date.now();
      window.ym(Number(ym), 'init', { defer:true, webvisor:false, clickmap:false, trackLinks:false });
      window.ym(Number(ym), 'hit', url);
      load('https://mc.yandex.ru/metrika/tag.js');
    }
    // Send only named actions. Text, form values, link targets and query strings are excluded.
    const goal = name => {
      if (!active) return;
      if (ga) gtag('event', name, { page_location: url });
      if (ym) window.ym(Number(ym), 'reachGoal', name);
    };
    document.addEventListener('click', event => {
      if (!(event.target instanceof Element)) return;
      const link = event.target.closest('a[href]');
      if (!link) return;
      if (link.origin === location.origin && link.pathname === '/register') goal('registration_click');
      if (link.hasAttribute('download') && location.pathname.startsWith('/templates/')) goal('template_download');
    }, true);
    const firstChange = event => {
      if (!(event.target instanceof HTMLInputElement) || !event.target.closest('.calc')) return;
      if (!event.target.validity.valid) return;
      document.removeEventListener('change', firstChange);
      goal('calculator_used');
    };
    document.addEventListener('change', firstChange);
  }

  const panel = document.createElement('aside');
  panel.setAttribute('aria-label', copy[0]);
  const style = 'box-sizing:border-box;background:#161619;color:#fff;font:14px/1.5 system-ui;overflow-wrap:anywhere;z-index:60;';
  function button(label, fn) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'color:inherit;background:transparent;cursor:pointer;text-decoration:underline;padding:10px';
    b.addEventListener('click', fn);
    return b;
  }
  function disable() {
    if (active) {
      active = false;
      if (ga) window['ga-disable-' + ga] = true;
      if (ym) window.ym(Number(ym), 'destruct');
      location.reload();
    }
  }
  window.addEventListener('storage', event => {
    if ((event.key === key || event.key === null) && stored() !== consent) disable();
  });
  function choose(agree, persist = true) {
    if (persist) {
      try { localStorage.setItem(key, agree ? consent : 'no'); } catch { /* this page only */ }
    }
    if (!agree) disable();
    if (agree) enable();
    panel.style.cssText = style + 'padding:4px 12px;position:relative;text-align:center';
    panel.replaceChildren(button(copy[1], () => { ask(); panel.querySelector('button').focus(); }));
  }
  function ask() {
    const services = [ga && 'Google Analytics', ym && (locale === 'en' || locale === 'uz' ? 'Yandex Metrica' : 'Яндекс Метрика')].filter(Boolean).join(', ');
    const policy = document.createElement('a');
    policy.textContent = copy[2];
    policy.href = '/privacy';
    policy.style.cssText = 'color:inherit;text-decoration:underline';
    panel.style.cssText = style + 'position:fixed;inset-inline-end:12px;bottom:12px;width:min(410px,calc(100% - 24px));' +
      'padding:16px;border:1px solid #494950;border-radius:16px;box-shadow:0 6px 26px #0005;max-height:50vh;overflow:auto';
    const actions = document.createElement('div');
    actions.append(button(copy[4], () => choose(true)), button(copy[5], () => choose(false)));
    panel.replaceChildren(copy[3] + ' ' + services + (locale === 'en' ? '? ' : '. '), policy, actions);
  }
  document.body.append(panel);
  const answer = stored();
  if (answer === consent || answer === 'no') choose(answer === consent, false);
  else ask();
})();
