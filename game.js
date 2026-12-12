import('./src/game.js').catch(error => {
  console.error('The Last Night failed to load:', error);
  document.getElementById('status').textContent = 'The arena could not load. Refresh the page or try another browser.';
  document.getElementById('start').textContent = 'Game unavailable';
});
