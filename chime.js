// A soft two-note chime. Browsers only allow sound after the visitor has clicked or typed something.
window.ovalChime = (function () {
  'use strict';
  let audio = null;
  function wake() {
    const Audio = window.AudioContext || window.webkitAudioContext;
    if (Audio && !audio) audio = new Audio();
    if (audio && audio.state === 'suspended') audio.resume();
  }
  ['pointerdown', 'keydown'].forEach(function (type) { document.addEventListener(type, wake); });

  return function () {
    if (!audio || audio.state !== 'running') return;
    [[660, 0], [880, 0.16]].forEach(function (note) {
      const start = audio.currentTime + note[1];
      const sound = audio.createOscillator();
      const volume = audio.createGain();
      sound.frequency.value = note[0];
      volume.gain.setValueAtTime(0, start);
      volume.gain.linearRampToValueAtTime(0.12, start + 0.02);
      volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.5);
      sound.connect(volume).connect(audio.destination);
      sound.start(start);
      sound.stop(start + 0.55);
    });
  };
})();
