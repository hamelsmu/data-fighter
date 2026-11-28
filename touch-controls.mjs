/** Touch and pen contacts are independent so a thumb can hold a direction while another strikes. */
export function createTouchControls(root) {
  const directions = root.querySelector('.touch-directions');
  const controls = new Map([...root.querySelectorAll('[data-touch-action]')].map(button => [button.dataset.touchAction, button]));
  const contacts = new Map();
  const taps = new Map();
  const coarse = matchMedia('(pointer: coarse)').matches;

  function updateButtons() {
    const active = new Set([...contacts.values()].flatMap(contact => contact.actions));
    for (const [action, button] of controls) button.classList.toggle('is-pressed', active.has(action));
  }
  function reset() {
    const ids = [...contacts.keys()];
    contacts.clear();
    taps.clear();
    updateButtons();
    for (const id of ids) if (root.hasPointerCapture(id)) root.releasePointerCapture(id);
  }
  function setState(visible, blocked) {
    if (root.hidden === !visible && root.inert === blocked) return;
    root.hidden = !visible;
    root.inert = blocked;
    if (!visible || blocked) reset();
  }
  function directionAt(x, y) {
    const rect = directions.getBoundingClientRect();
    if (x < rect.left || x > rect.right || y < rect.top || y > rect.bottom) return [];
    const dx = (x - rect.left) / rect.width - .5;
    const dy = (y - rect.top) / rect.height - .5;
    const actions = [];
    if (Math.abs(dx) > .16) actions.push(dx > 0 ? 'right' : 'left');
    if (Math.abs(dy) > .18) actions.push(dy > 0 ? 'crouch' : 'jump');
    return actions;
  }
  function setActions(id, actions) {
    const contact = contacts.get(id);
    if (actions.length === contact.actions.length && actions.every((a,i) => a === contact.actions[i])) return;
    // Keep a press shorter than a render frame. If the gesture is cancelled its queued taps are discarded.
    for (const action of actions) {
      if (!contact.actions.includes(action)) {
        if (!taps.has(id)) taps.set(id, new Set());
        taps.get(id).add(action);
      }
    }
    contact.actions = actions;
    updateButtons();
  }
  root.addEventListener('pointerdown', event => {
    if (root.hidden || root.inert || event.button !== 0 || contacts.has(event.pointerId)) return;
    const direction = directions.contains(event.target);
    const action = event.target.closest('[data-touch-action]')?.dataset.touchAction;
    if (!direction && !action) return;
    event.preventDefault();
    root.setPointerCapture(event.pointerId);
    contacts.set(event.pointerId, {direction, actions:[]});
    // A labeled button is exact; the spaces between directions allow a one-thumb diagonal.
    setActions(event.pointerId, action ? [action] : directionAt(event.clientX, event.clientY));
  });
  root.addEventListener('pointermove', event => {
    if (contacts.get(event.pointerId)?.direction) setActions(event.pointerId, directionAt(event.clientX, event.clientY));
  });
  function finish(event, cancelled) {
    if (!contacts.delete(event.pointerId)) return;
    if (cancelled) taps.delete(event.pointerId);
    updateButtons();
  }
  root.addEventListener('pointerup', event => finish(event, false));
  root.addEventListener('pointercancel', event => finish(event, true));
  root.addEventListener('lostpointercapture', event => finish(event, true));
  // Assistive technologies can activate a native button without a pointer.
  root.addEventListener('click', event => {
    const action = event.target.closest('[data-touch-action]')?.dataset.touchAction;
    if (!event.detail && action && !root.hidden && !root.inert) taps.set('activate', new Set([action]));
  });
  root.addEventListener('contextmenu', event => event.preventDefault());
  function sample(actions) {
    for (const contact of contacts.values()) for (const action of contact.actions) actions[action] = true;
    for (const queued of taps.values()) for (const action of queued) actions[action] = true;
    taps.clear();
  }
  function setMoves(moves) {
    for (const key of ['s1','s2','s3','super']) controls.get(key).hidden = !moves.some(move => move.key === key);
  }
  function setMove(move) {
    const button = controls.get(move.key);
    if (move.key === 'super') {
      button.setAttribute('aria-label', 'Super: ' + move.name);
    } else {
      button.querySelector('.touch-move-name').textContent = move.shortName ?? move.name;
      button.setAttribute('aria-label', 'Signature ' + move.key.slice(1) + ': ' + move.name);
    }
    return button;
  }
  return {coarse, sample, reset, setState, setMoves, setMove};
}
