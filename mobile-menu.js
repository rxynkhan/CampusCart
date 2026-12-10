'use strict';

(() => {
  const mobile = window.matchMedia('(max-width: 768px)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let toggle;
  let drawer;
  let sheet;
  let closeButton;
  let closeTimer;

  // These four links are the primary destinations in the mobile menu.
  const navigation = [
    ['Marketplace', 'products.html', '<path d="M3 10h18l-2-6H5l-2 6Zm1 0v10h16V10M9 20v-6h6v6"/>'],
    ['Content', 'products.html#buying-guides', '<path d="M12 6c-3-2-6-2-9-1v14c3-1 6-1 9 1 3-2 6-2 9-1V5c-3-1-6-1-9 1Zm0 0v14"/>'],
    ['Saved', 'wishlist.html', '<path d="M6 3h12v18l-6-4-6 4V3Z"/>'],
    ['Cart', 'cart.html', '<path d="M2 4h3l3 12h10l3-9H6"/><circle cx="9" cy="20" r="1"/><circle cx="18" cy="20" r="1"/>']
  ];

  function showCurrentPage() {
    const url = new URL(location.href);
    const page = url.pathname.split('/').pop();
    const category = url.searchParams.get('category');
    for (const link of sheet.querySelectorAll('a')) {
      const target = new URL(link.href);
      const selected = target.pathname.split('/').pop() === page &&
        target.searchParams.get('category') === category && target.hash === url.hash;
      if (selected) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
  }

  function finishClose() {
    window.clearTimeout(closeTimer);
    if (!drawer?.open) return;
    drawer.close();
    document.documentElement.classList.remove('mobile-menu-open');
  }

  function closeMenu(immediately = false) {
    if (!drawer?.open) return;
    drawer.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
    window.clearTimeout(closeTimer);
    if (immediately || reducedMotion.matches) finishClose();
    else closeTimer = window.setTimeout(finishClose, 220);
  }

  function openMenu() {
    if (!mobile.matches || drawer.open) return;
    showCurrentPage();
    document.documentElement.classList.add('mobile-menu-open');
    drawer.showModal();
    toggle.setAttribute('aria-expanded', 'true');
    // Commit the starting transform before animating the sheet into view.
    sheet.getBoundingClientRect();
    drawer.classList.add('is-open');
    closeButton.focus({preventScroll: true});
  }

  function mountMenu() {
    const bar = document.querySelector('header .bar');
    toggle = document.createElement('button');
    toggle.type = 'button';
    toggle.className = 'mobile-menu-toggle';
    toggle.setAttribute('aria-label', 'Open navigation menu');
    toggle.setAttribute('aria-controls', 'mobile-menu');
    toggle.setAttribute('aria-haspopup', 'dialog');
    toggle.setAttribute('aria-expanded', 'false');
    toggle.innerHTML = '<svg aria-hidden="true" width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M3 6h18M3 12h18M3 18h18"/></svg>';

    const mainLinks = navigation.map(([label, url, icon]) =>
      `<a href="${url}"><svg aria-hidden="true" width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icon}</svg>${label}</a>`
    ).join('');
    const categoryLinks = categories.map(category =>
      `<a href="products.html?category=${encodeURIComponent(category)}">${category === 'Lab supplies' ? 'Lab Supplies' : category}</a>`
    ).join('');
    drawer = document.createElement('dialog');
    drawer.id = 'mobile-menu';
    drawer.className = 'mobile-menu-dialog';
    drawer.setAttribute('aria-labelledby', 'mobile-menu-heading');
    drawer.innerHTML = `<div class="mobile-menu-sheet">
      <div class="mobile-menu-top"><h2 id="mobile-menu-heading">Menu</h2><button type="button" class="mobile-menu-close" aria-label="Close navigation menu"><span aria-hidden="true">✕</span></button></div>
      <nav class="mobile-main-links" aria-label="Main navigation">${mainLinks}</nav>
      <hr>
      <h3 id="mobile-categories-heading">Categories</h3>
      <nav class="mobile-category-links" aria-labelledby="mobile-categories-heading">${categoryLinks}</nav>
    </div>`;
    sheet = drawer.firstElementChild;
    closeButton = drawer.querySelector('.mobile-menu-close');
    bar.prepend(toggle);
    document.body.append(drawer);
    toggle.addEventListener('click', openMenu);
    closeButton.addEventListener('click', () => closeMenu());
    drawer.addEventListener('click', event => {
      if (event.target === drawer) closeMenu();
      else if (event.target.closest('a[href]')) closeMenu(true);
    });
    drawer.addEventListener('cancel', event => {
      event.preventDefault();
      closeMenu();
    });
    window.addEventListener('pagehide', () => closeMenu(true));
  }

  function syncViewport() {
    if (mobile.matches && !toggle) mountMenu();
    if (!toggle) return;
    const wasOpen = drawer.open;
    if (!mobile.matches) closeMenu(true);
    toggle.hidden = !mobile.matches;
    document.documentElement.classList.toggle('has-mobile-menu', mobile.matches);
    if (wasOpen && !mobile.matches) document.querySelector('header .brand').focus({preventScroll: true});
  }

  mobile.addEventListener('change', syncViewport);
  syncViewport();
})();
