(() => {
  const portrait = matchMedia('(orientation: portrait) and (max-width: 800px)');
  const layout = () => portrait.matches
    ? { width: 700, height: 924 }
    : { width: 1280, height: 720 };
  Reveal.initialize({
    ...layout(), minScale: 0.1, margin: 0.08, scrollActivationWidth: null,
    controls: true, controlsTutorial: false, progress: true,
    slideNumber: 'c/t', transition: 'none',
    center: false, hash: false, respondToHashChanges: false,
    postMessage: false, postMessageEvents: false, plugins: []
  });
  portrait.addEventListener('change', () => Reveal.configure(layout()));
})();
