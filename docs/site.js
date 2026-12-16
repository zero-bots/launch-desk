(function () {
  // theme toggle (initial theme is set inline in <head> before paint)
  var tb = document.getElementById('theme');
  function syncLabel() { tb.textContent = document.documentElement.dataset.theme === 'dark' ? 'Light theme' : 'Dark theme'; }
  tb.addEventListener('click', function () {
    var t = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = t; localStorage.setItem('theme', t); syncLabel();
  });
  syncLabel();

  // click-to-load video: nothing is requested from YouTube until the visitor presses play
  [].forEach.call(document.querySelectorAll('.play[data-yt]'), function (b) {
    b.addEventListener('click', function () {
      var f = document.createElement('iframe');
      f.src = 'https://www.youtube-nocookie.com/embed/' + b.dataset.yt + '?autoplay=1&rel=0';
      f.title = b.getAttribute('aria-label');
      f.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen';
      f.referrerPolicy = 'strict-origin-when-cross-origin'; // YouTube refuses embeds with no referrer (error 153)
      f.allowFullscreen = true;
      b.replaceWith(f);
    });
  });
})();
