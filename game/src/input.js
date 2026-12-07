// Keyboard and pointer input. The controller owns all game mutations, so this
// file only translates events and never touches state directly.

const DIRECTIONS = {
  arrowup: [0, -1],
  w: [0, -1],
  arrowdown: [0, 1],
  s: [0, 1],
  arrowleft: [-1, 0],
  a: [-1, 0],
  arrowright: [1, 0],
  d: [1, 0],
};

export function attachInput(controller) {
  const mapCanvas = document.getElementById('map-canvas');
  const systemCanvas = document.getElementById('system-canvas');

  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const raw = event.key;
    const normalised = raw.length === 1 ? raw.toLowerCase() : raw.toLowerCase();
    if (DIRECTIONS[normalised]) {
      event.preventDefault();
      controller.handleDirection(DIRECTIONS[normalised][0], DIRECTIONS[normalised][1]);
      return;
    }
    let handled = false;
    if (raw === 'Enter') handled = controller.handleEnter();
    else if (raw === ' ' || raw === 'Spacebar') handled = controller.handleScan();
    else if (raw === 'Escape') handled = controller.handleEscape();
    else if (/^[1-9]$/.test(raw)) handled = controller.handleNumber(Number(raw) - 1);
    else if (normalised === 'f') handled = controller.handleRefuel();
    else if (normalised === 'r') handled = controller.handleRestart();
    if (handled) event.preventDefault();
  }, { passive: false });

  if (mapCanvas) {
    mapCanvas.addEventListener('click', (event) => {
      const rect = mapCanvas.getBoundingClientRect();
      controller.handleMapClick(event.clientX - rect.left, event.clientY - rect.top);
    });
    mapCanvas.addEventListener('mousemove', (event) => {
      const rect = mapCanvas.getBoundingClientRect();
      controller.handleMapHover(event.clientX - rect.left, event.clientY - rect.top);
    });
  }

  if (systemCanvas) {
    systemCanvas.addEventListener('click', (event) => {
      const rect = systemCanvas.getBoundingClientRect();
      controller.handleBodyClick(event.clientX - rect.left, event.clientY - rect.top);
    });
    systemCanvas.addEventListener('mousemove', (event) => {
      const rect = systemCanvas.getBoundingClientRect();
      controller.handleBodyHover(event.clientX - rect.left, event.clientY - rect.top);
    });
  }
}
