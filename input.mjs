/** Standard gamepad layouts use physical button positions on both Xbox and PlayStation. */
const keyActions = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "jump", KeyW: "jump", ArrowDown: "crouch", KeyS: "crouch",
  KeyJ: "light", KeyK: "heavy", KeyL: "guard",
  KeyU: "s1", KeyI: "s2", KeyO: "s3", KeyP: "super", KeyT: "taunt",
};
const keyCommands = {
  ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
  ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down",
  Enter: "confirm", NumpadEnter: "confirm", Space: "confirm",
  KeyQ: "venuePrev", KeyE: "venueNext",
  Escape: "back", KeyH: "guide", Slash: "guide",
};
const padBindings = [
  { control: "left", action: "left", command: "left" },
  { control: "right", action: "right", command: "right" },
  { control: "up", action: "jump", command: "up" },
  { control: "down", action: "crouch", command: "down" },
  { control: "Button0", action: "light", command: "confirm" },
  { control: "Button1", action: "s1", command: "back" },
  { control: "Button2", action: "heavy" },
  { control: "Button3", action: "s2", command: "previewMoves" },
  { control: "Button4", action: "guard", command: "venuePrev" },
  { control: "Button5", action: "s3", command: "venueNext" },
  { control: "Button7", action: "super" },
  { control: "Button8", command: "guide" },
  { control: "Button9", command: "pause" },
  { control: "Button11", action: "taunt" },
];
const directionCommands = new Set(["left", "right", "up", "down"]);
const keyboard = { type: "keyboard", name: "Keyboard" };
const idle = () => ({
  left: false, right: false, jump: false, crouch: false, light: false,
  heavy: false, guard: false, s1: false, s2: false, s3: false, super: false, taunt: false,
});

function button(pad, index) {
  const b = pad.buttons?.[index];
  return b?.pressed === true || (b?.value ?? b ?? 0) >= 0.5;
}

function readControls(pad, previous = new Set()) {
  const controls = new Set();
  const [x = 0, y = 0] = pad.axes ?? [];
  // A smaller release threshold stops worn sticks from flickering at the boundary.
  const directions = [["left", -x, 14], ["right", x, 15], ["up", -y, 12], ["down", y, 13]];
  for (const [dir, axis, index] of directions) {
    if (button(pad, index) || axis >= (previous.has(dir) ? 0.36 : 0.56)) controls.add(dir);
  }
  for (const index of [0, 1, 2, 3, 4, 5, 7, 8, 9, 11]) {
    if (button(pad, index)) controls.add("Button" + index);
  }
  return controls;
}

/** poll() every animation frame, including menus. reset() on scene changes. */
export function createInput({
  onCommand = () => {}, onDeviceChange = () => {},
  target = globalThis.window, document = globalThis.document,
  getGamepads = () => globalThis.navigator?.getGamepads?.() ?? [],
  now = () => performance.now(), touchControls = null,
} = {}) {
  const touchDevice = {type:'touch', name:'Touch controls'};
  let device = touchControls?.coarse ? touchDevice : keyboard;
  let activePad = null;
  let disposed = false;
  let blurred = false;
  let revision = 0;
  const keys = new Set();
  const tapped = new Set();
  const mutedKeys = new Set();
  const pads = new Map();

  function setDevice(next) {
    if (device.type === next.type && device.name === next.name) return;
    device = next;
    onDeviceChange({ ...device });
  }
  function standardPads() {
    try {
      return Array.from(getGamepads() ?? []).filter(p => p && p.connected !== false && p.mapping === "standard");
    } catch {
      // Embedded or privacy-restricted pages may deny Gamepad API access.
      return [];
    }
  }
  function keyDown(e) {
    if (disposed || blurred || document?.hidden || e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (e.target?.closest?.("input,textarea,select,[contenteditable=true]")) return;
    const code = e.code;
    if (!Object.hasOwn(keyActions, code) && !Object.hasOwn(keyCommands, code)) return;
    if (keyCommands[code] === "confirm" && e.target?.closest?.(code === "Space" ? "summary" : "a[href],summary")) return;
    e.preventDefault();
    const held = keys.has(code);
    if (mutedKeys.has(code) || (e.repeat && !held)) return;
    keys.add(code);
    const command = keyCommands[code];
    if (!held) {
      setDevice(keyboard);
      if (keyActions[code]) tapped.add(code);
    }
    if (command && (!held || directionCommands.has(command))) onCommand(command, { type: "keyboard", code });
  }
  function keyUp(e) {
    keys.delete(e.code);
    mutedKeys.delete(e.code);
  }
  function stateFor(pad) {
    let state = pads.get(pad.index);
    if (!state || state.id !== pad.id) {
      state = { id: pad.id, controls: new Set(), blocked: new Set(), repeatAt: new Map() };
      pads.set(pad.index, state);
    }
    return state;
  }
  function reset() {
    revision++;
    for (const k of keys) mutedKeys.add(k);
    keys.clear();
    tapped.clear();
    touchControls?.reset();
    for (const pad of standardPads()) {
      const state = stateFor(pad);
      state.controls = readControls(pad, state.controls);
      state.blocked = new Set(state.controls);
      state.repeatAt.clear();
    }
  }
  function blur() {
    blurred = true;
    reset();
    // Keyup might happen in another window. A fresh keydown after focus is valid.
    mutedKeys.clear();
  }
  function focus() {
    blurred = false;
    reset();
  }
  function visibility() { document.hidden ? blur() : focus(); }
  function disconnect(e) {
    pads.delete(e.gamepad?.index);
    if (activePad !== e.gamepad?.index) return;
    activePad = null;
    setDevice(touchControls?.coarse ? touchDevice : keyboard);
  }
  function poll() {
    const actions = idle();
    if (disposed || blurred || document?.hidden) return actions;
    const seen = standardPads();
    const connected = new Set(seen.map(p => p.index));
    for (const index of pads.keys()) if (!connected.has(index)) pads.delete(index);
    if (activePad !== null && !connected.has(activePad)) {
      activePad = null;
      setDevice(touchControls?.coarse ? touchDevice : keyboard);
    }
    const time = now();
    const version = revision;
    const queued = [];
    for (const pad of seen) {
      const state = stateFor(pad);
      const previous = state.controls;
      state.controls = readControls(pad, previous);
      for (const code of state.blocked) if (!state.controls.has(code)) state.blocked.delete(code);
      for (const { control, command } of padBindings) {
        if (!state.controls.has(control) || state.blocked.has(control)) {
          state.repeatAt.delete(control);
          continue;
        }
        if (!previous.has(control)) {
          activePad = pad.index;
          setDevice({ type: "gamepad", name: pad.id || "Controller" });
          if (command) queued.push({ command, control, index: pad.index });
          if (directionCommands.has(command)) state.repeatAt.set(control, time + 375);
        } else if (directionCommands.has(command) && time >= (state.repeatAt.get(control) ?? Infinity)) {
          queued.push({ command, control, index: pad.index });
          state.repeatAt.set(control, time + 130);
        }
      }
    }
    for (const event of queued) {
      if (event.index !== activePad) continue;
      onCommand(event.command, { type: "gamepad", code: event.control });
      if (revision !== version) return idle();
    }
    for (const code of [...keys, ...tapped]) {
      if (keyActions[code]) actions[keyActions[code]] = true;
    }
    tapped.clear();
    const state = pads.get(activePad);
    if (state) {
      for (const { control, action } of padBindings) {
        if (action && state.controls.has(control) && !state.blocked.has(control)) actions[action] = true;
      }
    }
    touchControls?.sample(actions);
    if (actions.left && actions.right) actions.left = actions.right = false;
    if (actions.jump && actions.crouch) actions.jump = actions.crouch = false;
    return actions;
  }

  function pointerDevice(event) {
    if (!touchControls) return;
    if (event.pointerType === 'touch' || event.pointerType === 'pen') setDevice(touchDevice);
    else if (device.type === 'touch' && !event.target?.closest?.('#touchControls')) setDevice(keyboard);
  }
  const subscriptions = [
    [target, "pointerdown", pointerDevice], [target, "keydown", keyDown], [target, "keyup", keyUp],
    [target, "blur", blur], [target, "focus", focus],
    [target, "gamepaddisconnected", disconnect], [document, "visibilitychange", visibility],
  ];
  for (const [emitter, name, handler] of subscriptions) emitter?.addEventListener(name, handler);
  return {
    poll, reset, get device() { return { ...device }; },
    dispose() {
      disposed = true;
      for (const [emitter, name, handler] of subscriptions) emitter?.removeEventListener(name, handler);
      keys.clear(); tapped.clear(); mutedKeys.clear(); pads.clear();
    },
  };
}
