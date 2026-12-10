'use strict';

// Carry action results across page navigation so a redirect never hides feedback.
const Feedback = (() => {
  const storageKey = 'campuscart.notice.v2';
  const popup = Swal.mixin({
    buttonsStyling: false,
    customClass: { popup: 'cc-dialog', confirmButton: 'btn', cancelButton: 'cc-cancel' },
    reverseButtons: true,
    heightAuto: false
  });
  const toast = Swal.mixin({
    toast: true, position: 'bottom-end', showConfirmButton: false,
    timer: 2400, timerProgressBar: true,
    customClass: { popup: 'cc-toast' },
    didOpen(element) {
      element.addEventListener('mouseenter', Swal.stopTimer);
      element.addEventListener('mouseleave', Swal.resumeTimer);
    }
  });

  function notice(title, icon = 'success') {
    const current = Swal.getPopup();
    const show = () => toast.fire({ titleText: title, icon, timer: icon === 'error' ? 6500 : 2400 });
    if (Swal.isVisible() && current && !current.classList.contains('swal2-toast')) {
      if (icon === 'info' && !current.classList.contains('swal2-hide')) return;
      // A confirmation resolves before its closing animation removes the dialog.
      const observer = new MutationObserver(() => {
        if (!current.isConnected) { observer.disconnect(); show(); }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      return;
    }
    show();
  }
  function remember(title, icon = 'success') {
    try { sessionStorage.setItem(storageKey, JSON.stringify({title, icon})); } catch { /* Navigation also works without session storage. */ }
  }
  function go(href, title, icon = 'success') {
    remember(title, icon);
    location.assign(href);
  }
  async function confirm(title, text, confirmButtonText) {
    const result = await popup.fire({ titleText: title, text, icon: 'question', showCancelButton: true, confirmButtonText, cancelButtonText: 'Go back', focusCancel: true });
    if (!result.isConfirmed) notice('Action cancelled.', 'info');
    return result.isConfirmed;
  }
  function error(title, message) {
    return popup.fire({ titleText: title, text: message, icon: 'error', confirmButtonText: 'Got it' });
  }
  window.addEventListener('pageshow', () => {
    try {
      const message = JSON.parse(sessionStorage.getItem(storageKey) || 'null');
      sessionStorage.removeItem(storageKey);
      if (message) notice(message.title, message.icon);
    } catch { /* A malformed old notice must not block the page. */ }
  });
  document.addEventListener('click', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return;
    const a = event.target.closest('a[href]');
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    const dest = new URL(a.href);
    if (dest.origin !== location.origin) return;
    if (dest.pathname === location.pathname && dest.hash) {
      notice(a.textContent.trim() || 'Section opened.', 'info');
      return;
    }
    const base = dest.pathname.split('/').pop() || 'index.html';
    const names = {
      'index.html':'Marketplace home', 'products.html':'Browsing listings', 'listing.html':'Listing details',
      'sell.html':'Listing form', 'cart.html':'Your cart', 'checkout.html':'Pickup checkout',
      'wanted.html':'Campus wanted board', 'wishlist.html':'Saved listings', 'account.html':'Your account',
      'login.html':'Log in to CampusCart', 'register.html':'Create your account', 'contact.html':'Campus pickup guide',
      'confirmation.html':'Pickup details', 'profile.html':'Seller profile', 'settings.html':'Account settings',
      'messages.html':'Messages', 'forgot.html':'Password recovery'
    };
    const category = dest.searchParams.get('category');
    remember(category ? 'Browsing '+category.toLowerCase() : (names[base] || 'Page opened'), 'info');
  });
  // HTML validation can report several fields at once. Guide the visitor to the first one.
  let invalidField = null;
  document.addEventListener('invalid', event => {
    event.preventDefault();
    if (invalidField) return;
    invalidField = event.target;
    const label = invalidField.labels?.[0]?.firstChild?.textContent?.trim() || 'This field';
    const message = invalidField.validationMessage || 'Check this value and try again.';
    popup.fire({titleText:'Check the form', text:label+'. '+message, icon:'warning', confirmButtonText:'Edit field'}).then(() => {
      invalidField?.focus();
      invalidField = null;
    });
  }, true);
  return {notice, remember, go, confirm, error};
})();
