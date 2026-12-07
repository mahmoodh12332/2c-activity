const dot = document.getElementById('dot');
const status = document.getElementById('status');
const hint = document.getElementById('hint');

fetch('http://127.0.0.1:47615/v1/ping')
  .then((r) => r.json())
  .then((data) => {
    dot.className = 'dot ok';
    status.textContent = data.tracking ? 'Connected - tracking' : 'Connected - not tracking';
    hint.textContent = data.tracking
      ? 'Website addresses and RingCentral web calls are reported to the desktop app.'
      : 'Sign in to the desktop app to start tracking.';
  })
  .catch(() => {
    dot.className = 'dot bad';
    status.textContent = 'Desktop app not running';
    hint.textContent = 'Start Activity Monitor Pro on this computer.';
  });
