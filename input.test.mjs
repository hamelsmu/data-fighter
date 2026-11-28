import test from "node:test";
import assert from "node:assert/strict";
import { createInput } from "./input.mjs";

function fixture(onCommand) {
  const target = new EventTarget();
  const document = new EventTarget();
  const commands = [], devices = [], controllers = [];
  let time = 0;
  const input = createInput({
    target, document, now: () => time, getGamepads: () => controllers,
    onCommand: (cmd, meta) => { commands.push([cmd, meta]); onCommand?.(cmd, input); },
    onDeviceChange: d => devices.push(d),
  });
  const key = (direction, code, props = {}) => {
    const e = Object.assign(new Event(direction, { cancelable: true }), { code, ...props });
    target.dispatchEvent(e);
    return e;
  };
  const addPad = (name, index = 0) => {
    const p = { id: name, index, mapping: "standard", axes: [0, 0], buttons: Array(17).fill(0) };
    controllers[index] = p;
    return p;
  };
  return {input, target, document, commands, devices, controllers, key, addPad, advance: ms => time += ms};
}
const actionNames = state => Object.keys(state).filter(k => state[k]);

test("both keyboard layouts and every combat action", () => {
  const f = fixture();
  const mapping = {
    ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right",
    ArrowUp: "jump", KeyW: "jump", ArrowDown: "crouch", KeyS: "crouch",
    KeyJ: "light", KeyK: "heavy", KeyL: "guard", KeyU: "s1", KeyI: "s2", KeyO: "s3", KeyP: "super", KeyT: "taunt",
  };
  for (const [code, name] of Object.entries(mapping)) {
    const down = f.key("keydown", code);
    assert.equal(down.defaultPrevented, true);
    assert.deepEqual(actionNames(f.input.poll()), [name]);
    assert.equal(f.input.poll()[name], true);
    f.key("keyup", code);
    assert.deepEqual(actionNames(f.input.poll()), []);
  }
});

test("sub-frame tap arrives once and a held alias survives release of the primary key", () => {
  const f = fixture();
  f.key("keydown", "KeyK"); f.key("keyup", "KeyK");
  assert.equal(f.input.poll().heavy, true);
  assert.equal(f.input.poll().heavy, false);
  f.key("keydown", "KeyD"); f.key("keydown", "ArrowRight");
  f.input.poll(); f.key("keyup", "KeyD");
  assert.equal(f.input.poll().right, true);
});

test("standard controller buttons and directions", () => {
  const f = fixture();
  const p = f.addPad("DualSense");
  for (const [index, action] of Object.entries({
    0:"light", 1:"s1", 2:"heavy", 3:"s2", 4:"guard", 5:"s3", 7:"super", 11:"taunt",
    12:"jump", 13:"crouch", 14:"left", 15:"right",
  })) {
    p.buttons[index] = {pressed:true, value:1};
    assert.deepEqual(actionNames(f.input.poll()), [action]);
    assert.deepEqual(actionNames(f.input.poll()), [action]);
    p.buttons[index] = {pressed:false, value:0};
    assert.deepEqual(actionNames(f.input.poll()), []);
  }
  for (const index of [8, 9]) {
    p.buttons[index] = 1; f.input.poll(); f.input.poll(); p.buttons[index] = 0; f.input.poll();
  }
  assert.deepEqual(f.commands.map(([c]) => c), ["confirm", "back", "previewMoves", "venuePrev", "venueNext", "up", "down", "left", "right", "guide", "pause"]);
  assert.deepEqual(f.devices, [{type:"gamepad",name:"DualSense"}]);
});

test("stick hysteresis, mixed D-pad and stick, menu auto-repeat", () => {
  const f = fixture();
  const p = f.addPad("Xbox");
  p.axes[0] = 0.35;
  assert.equal(f.input.poll().right, false);
  p.axes[0] = 0.61;
  assert.equal(f.input.poll().right, true);
  p.buttons[15] = 1; p.axes[0] = 0.42;
  assert.equal(f.input.poll().right, true);
  p.buttons[15] = 0;
  assert.equal(f.input.poll().right, true);
  f.advance(374); f.input.poll();
  assert.equal(f.commands.length, 1);
  f.advance(2); f.input.poll();
  f.advance(130); f.input.poll();
  assert.deepEqual(f.commands.map(([cmd]) => cmd), ["right","right","right"]);
  p.axes[0] = 0.3; assert.equal(f.input.poll().right, false);
  p.axes[1] = 0.8; assert.equal(f.input.poll().crouch,true);
  p.axes[1] = -0.8; assert.equal(f.input.poll().jump,true);
});

test("mixed-device opposites neutralize and most recent device supplies prompts", () => {
  const f = fixture(); const p = f.addPad("Xbox");
  p.buttons[15] = 1; f.input.poll();
  f.key("keydown", "KeyA");
  assert.deepEqual(actionNames(f.input.poll()), []);
  assert.equal(f.input.device.type, "keyboard");
  p.buttons[3] = 1; assert.equal(f.input.poll().s2,true);
  assert.equal(f.input.device.name, "Xbox");
});

test("reset in confirm callback suppresses menu button in next fight", () => {
  const f = fixture((command,input) => {if (command === "confirm") input.reset();});
  const p = f.addPad("Xbox"); p.buttons[0] = 1;
  assert.deepEqual(actionNames(f.input.poll()), []);
  f.input.poll(); f.input.poll();
  assert.equal(f.commands.length,1);
  assert.equal(f.input.poll().light,false);
  p.buttons[0] = 0; f.input.poll();
  p.buttons[2] = 1; assert.equal(f.input.poll().heavy,true);
  f.key("keydown","KeyJ"); f.input.reset();
  assert.deepEqual(actionNames(f.input.poll()),[]);
  f.key("keydown","KeyJ",{repeat:true}); assert.equal(f.input.poll().light,false);
  f.key("keyup","KeyJ"); f.key("keydown","KeyJ"); assert.equal(f.input.poll().light,true);
});

test("disconnection and replacement cannot leave stuck actions", () => {
  const f = fixture();
  const a = f.addPad("Xbox"); a.buttons[4] = 1;
  assert.equal(f.input.poll().guard,true);
  f.controllers[0] = null;
  assert.equal(f.input.poll().guard,false); assert.equal(f.input.device.type,"keyboard");
  const b = f.addPad("DualSense"); b.buttons[2] = 1;
  assert.equal(f.input.poll().heavy,true); assert.equal(f.input.device.name,"DualSense");
  const c = f.addPad("Second",1); c.buttons[3] = 1;
  assert.deepEqual(actionNames(f.input.poll()),["s2"]);
  assert.equal(f.input.device.name,"Second");
});

test("blur releases keyboard inputs, holds controller until released, and disposal removes listeners", () => {
  const f = fixture(); const p = f.addPad("DualSense");
  f.key("keydown","KeyL"); p.buttons[1] = 1; f.input.poll();
  f.target.dispatchEvent(new Event("blur"));
  assert.deepEqual(actionNames(f.input.poll()), []);
  f.target.dispatchEvent(new Event("focus"));
  assert.deepEqual(actionNames(f.input.poll()), []);
  p.buttons[1]=0; f.input.poll(); p.buttons[1]=1; assert.equal(f.input.poll().s1,true);
  f.key("keydown","KeyL"); assert.equal(f.input.poll().guard,true);
  f.input.dispose();
  const count = f.commands.length; f.key("keydown","Enter"); f.input.poll();
  assert.equal(f.commands.length,count); assert.deepEqual(actionNames(f.input.poll()),[]);
});

test("menu commands have source metadata, modifier shortcuts and unmapped keys stay native", () => {
  const f = fixture();
  for (const key of ["Enter","Escape","KeyH","Slash","Space","KeyQ","KeyE"]) {
    f.key("keydown",key); f.key("keydown",key,{repeat:true}); f.key("keyup",key);
  }
  assert.deepEqual(f.commands.map(([c])=>c),["confirm","back","guide","guide","confirm","venuePrev","venueNext"]);
  assert.deepEqual(f.commands[1][1], {type:"keyboard",code:"Escape"});
  assert.equal(f.key("keydown","KeyL",{metaKey:true}).defaultPrevented,false);
  assert.equal(f.key("keydown","KeyG").defaultPrevented,false);
});

test("privacy restricted gamepad access leaves keyboard usable", () => {
  const target = new EventTarget();
  const input = createInput({target, getGamepads:()=>{throw new Error("SecurityError");}});
  target.dispatchEvent(Object.assign(new Event("keydown"), {code:"KeyI"}));
  assert.equal(input.poll().s2,true);
  input.reset(); assert.equal(input.poll().s2,false);
  input.dispose();
});

test("links and the music credits disclosure keep their native keyboard activation", () => {
  for (const tag of ["a[href]", "summary"]) {
    const f = fixture();
    f.target.closest = selector => selector.split(",").includes(tag) ? f.target : null;
    const keys = tag === "summary" ? ["Enter", "NumpadEnter", "Space"] : ["Enter", "NumpadEnter"];
    for (const code of keys) {
      assert.equal(f.key("keydown", code).defaultPrevented, false);
      f.key("keyup", code);
    }
    assert.deepEqual(f.commands, []);
  }
});

test("key repeats cannot restart held actions or navigate menus after refocus", () => {
  const f = fixture();
  f.key("keydown", "KeyU"); f.key("keydown", "ArrowRight");
  f.input.poll();
  f.target.dispatchEvent(new Event("blur"));
  f.target.dispatchEvent(new Event("focus"));
  f.key("keydown", "KeyU", {repeat:true}); f.key("keydown", "ArrowRight", {repeat:true});
  assert.deepEqual(actionNames(f.input.poll()), []);
  assert.equal(f.commands.length, 1);
  f.key("keyup", "KeyU"); f.key("keydown", "KeyU");
  assert.equal(f.input.poll().s1, true);
});

test("reset suppresses buttons held on a replacement pad reusing the same slot", () => {
  const f = fixture();
  f.addPad("Xbox");
  f.input.poll();
  const replacement = f.addPad("DualSense");
  replacement.buttons[1] = 1;
  f.input.reset();
  assert.equal(f.input.poll().s1, false);
  assert.deepEqual(f.commands, []);
  replacement.buttons[1] = 0; f.input.poll();
  replacement.buttons[1] = 1;
  assert.equal(f.input.poll().s1, true);
  assert.equal(f.commands[0][0], "back");
});
