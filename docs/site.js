'use strict';

// Links still open the images, release, or user guide when JavaScript is unavailable.
(() => {
  const $ = selector => document.querySelector(selector);
  const tabs = [...document.querySelectorAll('.tab')];
  const stills = tabs.filter(tab => tab.dataset.key !== 'film');
  const photo = $('.photo');
  const screen = $('#screen');
  const viewer = $('#viewer');
  const movie = $('#movie');
  const play = $('#play');
  const cinema = $('#cinema');
  const film = $('#tab-film');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const canDialog = typeof viewer.showModal === 'function';
  let current = stills[0];
  let selected;
  let wantsAutoplay = !!movie && !reduced.matches && !navigator.connection?.saveData;
  let inView = false;
  let ticket = 0;

  function select(tab) {
    selected = tab;
    for (const item of tabs) {
      item.classList.toggle('selected', item === tab);
      item.tabIndex = item === tab ? 0 : -1;
      item.setAttribute('aria-selected', String(item === tab));
    }
    $('#surface').setAttribute('aria-labelledby', tab.id);
  }

  function playFilm(restart) {
    if (selected !== film) return;
    const turn = ++ticket;
    play.hidden = true;
    movie.controls = true;
    if (restart && movie.readyState) movie.currentTime = 0;
    movie.muted = true;
    movie.play().catch(() => {
      if (turn !== ticket || selected !== film) return;
      if (movie.error) {
        show(stills[0]);
        film.href = 'media/oneledger.mp4';
        film.dataset.unavailable = 'true';
      } else {
        movie.controls = false;
        play.hidden = false;
      }
    });
  }

  function show(tab, user = false) {
    if (user) wantsAutoplay = false;
    select(tab);
    if (movie) {
      ++ticket;
      cinema.hidden = tab !== film;
      photo.hidden = tab === film;
      if (tab === film) {
        movie.controls = false;
        play.hidden = false;
        if (user) playFilm(true);
        return;
      }
      movie.pause();
    }
    current = tab;
    screen.src = current.href;
    screen.alt = current.dataset.alt;
    photo.href = current.href;
    photo.setAttribute('aria-label', '放大' + current.getAttribute('aria-label'));
    if (viewer.open) refreshViewer();
  }

  function refreshViewer() {
    const img = viewer.querySelector('img');
    img.src = current.href;
    img.alt = current.dataset.alt;
    viewer.querySelector('.controls span').textContent =
      current.querySelector('span:last-child').textContent.trim() + '  ' + (stills.indexOf(current) + 1) + ' / ' + stills.length;
  }

  function slide(step) {
    show(stills[(stills.indexOf(current) + step + stills.length) % stills.length], true);
  }

  $('.tabs').setAttribute('role', 'tablist');
  $('#surface').setAttribute('role', 'tabpanel');
  for (const tab of tabs) {
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', 'surface');
    tab.addEventListener('click', e => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || tab.dataset.unavailable) return;
      e.preventDefault();
      show(tab, true);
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
      if (!item.dataset.unavailable) {
        item.focus({preventScroll:true});
        show(item, true);
      }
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
        if (movie) movie.pause();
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

  // Play the silent introduction once, only while the showcase is in view.
  // A still image remains available without loading the movie on reduced-motion connections.
  show(tabs[0]);
  if (!movie) return;
  const checkVisibility = () => {
    if (document.hidden || !inView || $('dialog[open]')) {
      if (!document.fullscreenElement && !movie.webkitDisplayingFullscreen) movie.pause();
      return;
    }
    if (wantsAutoplay && selected === film) {
      wantsAutoplay = false;
      playFilm(false);
    }
  };
  play.addEventListener('click', () => {
    wantsAutoplay = false;
    playFilm(true);
  });
  movie.addEventListener('ended', () => {
    if (selected === film && !document.fullscreenElement && !movie.webkitDisplayingFullscreen) {
      const focused = document.activeElement === film || document.activeElement === movie;
      show(stills[0]);
      if (focused) stills[0].focus({preventScroll:true});
    }
  });
  document.addEventListener('visibilitychange', checkVisibility);
  reduced.addEventListener('change', () => {
    if (reduced.matches) {
      wantsAutoplay = false;
      if (selected === film) show(film);
      movie.pause();
    }
  });
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => {
      inView = entries[0].intersectionRatio >= .25;
      checkVisibility();
    }, {threshold:[0,.25]}).observe($('#surface'));
  } else {
    inView = true;
    checkVisibility();
  }
})();
