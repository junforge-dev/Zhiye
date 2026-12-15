'use strict';

// Links still open the images, release, or user guide when JavaScript is unavailable.
(() => {
  const $ = selector => document.querySelector(selector);
  const tabs = [...document.querySelectorAll('.tab')];
  const photo = $('.photo');
  const screen = $('#screen');
  const viewer = $('#viewer');
  const systems = [...viewer.querySelectorAll('[data-system]')];
  let platform = /^Win/i.test(navigator.userAgentData?.platform || navigator.platform) ? 'windows' : 'mac';
  for (const tab of tabs) tab.dataset.mac = tab.getAttribute('href');
  const canDialog = typeof viewer.showModal === 'function';
  let current = tabs[0];
  function select(tab) {
    for (const item of tabs) {
      item.classList.toggle('selected', item === tab);
      item.tabIndex = item === tab ? 0 : -1;
      item.setAttribute('aria-selected', String(item === tab));
    }
    $('#surface').setAttribute('aria-labelledby', tab.id);
  }

  function setPlatform(next) {
    platform = next;
    for (const button of systems) {
      button.setAttribute('aria-pressed', String(button.dataset.system === platform));
    }
    for (const tab of tabs) tab.href = tab.dataset[platform];
    show(current);
  }

  function show(tab) {
    select(tab);
    current = tab;
    screen.src = current.href;
    const system = platform === 'windows' ? 'Windows' : 'Mac';
    screen.alt = system + ' 版 · ' + current.dataset.alt;
    photo.href = current.href;
    photo.setAttribute('aria-label', '放大' + system + ' 版' + current.getAttribute('aria-label'));
    if (viewer.open) refreshViewer();
  }

  function refreshViewer() {
    const img = viewer.querySelector('img');
    img.src = current.href;
    img.alt = screen.alt;
    viewer.querySelector('.controls span').textContent =
      current.querySelector('span:last-child').textContent.trim() + '  ' + (tabs.indexOf(current) + 1) + ' / ' + tabs.length;
  }

  function slide(step) {
    show(tabs[(tabs.indexOf(current) + step + tabs.length) % tabs.length]);
  }

  $('.tabs').setAttribute('role', 'tablist');
  $('#surface').setAttribute('role', 'tabpanel');
  for (const tab of tabs) {
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', 'surface');
    tab.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      show(tab);
    });
    tab.addEventListener('keydown', e => {
      if (e.key === ' ') {
        e.preventDefault();
        tab.click();
        return;
      }
      const n = tabs.indexOf(tab);
      const next = {ArrowRight:n+1, ArrowLeft:n-1, Home:0, End:tabs.length-1}[e.key];
      if (next === undefined) return;
      e.preventDefault();
      const item = tabs[(next + tabs.length) % tabs.length];
      item.focus({preventScroll:true});
      show(item);
    });
  }

  if (canDialog) {
    for (const anchor of document.querySelectorAll('[data-dialog],.photo')) {
      anchor.addEventListener('click', e => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        const dialog = anchor === photo ? viewer : document.getElementById(anchor.dataset.dialog);
        if (!dialog) return;
        e.preventDefault();
        if (dialog === viewer) refreshViewer();
        dialog.showModal();
      });
    }
    for (const dialog of document.querySelectorAll('dialog')) {
      dialog.querySelector('[data-close]').addEventListener('click', () => dialog.close());
      dialog.addEventListener('click', e => {
        if (e.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        if (e.clientX < rect.left || e.clientX > rect.right ||
            e.clientY < rect.top || e.clientY > rect.bottom) dialog.close();
      });
    }
    viewer.addEventListener('keydown', e => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        slide(e.key === 'ArrowRight' ? 1 : -1);
      }
    });
    for (const button of viewer.querySelectorAll('[data-slide]')) {
      button.addEventListener('click', () => slide(Number(button.dataset.slide)));
    }
  }

  for (const button of systems) {
    button.addEventListener('click', () => setPlatform(button.dataset.system));
  }
  setPlatform(platform);
})();
