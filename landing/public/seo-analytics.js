// Included by Express only for public HTML with explicitly configured counter IDs.
(() => {
  const { ga, ym } = document.currentScript.dataset;
  if (!ga && !ym) return;
  const key = 'pf.analytics.v1';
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
  panel.setAttribute('aria-label', 'Аналитика сайта');
  panel.style.cssText = 'background:#161619;color:#fff;padding:16px;font:15px/1.5 system-ui;position:relative;z-index:60';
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
    if ((event.key === key || event.key === null) && stored() !== 'yes') disable();
  });
  function choose(agree) {
    try { localStorage.setItem(key, agree ? 'yes' : 'no'); } catch { /* this page only */ }
    if (!agree) disable();
    if (agree) enable();
    panel.replaceChildren(button('Настроить аналитику', ask));
  }
  function ask() {
    const services = [ga && 'Google Analytics', ym && 'Яндекс Метрика'].filter(Boolean).join(', ');
    const policy = document.createElement('a');
    policy.textContent = 'Политика конфиденциальности';
    policy.href = '/privacy';
    policy.style.cssText = 'color:inherit;text-decoration:underline';
    panel.replaceChildren('Разрешить аналитику посещений с использованием файлов cookie? Сервисы — ' + services + '. ',
      policy, button('Разрешить', () => choose(true)), button('Отказаться', () => choose(false)));
  }
  document.body.append(panel);
  const answer = stored();
  if (answer === 'yes' || answer === 'no') choose(answer === 'yes');
  else ask();
})();
