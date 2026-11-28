import {drawPortrait} from './fighters.mjs';
import {VENUES} from './venues.mjs';

export function paintPortrait(canvas, id) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawPortrait(ctx, id, 0, 0, canvas.width, canvas.height, {time: 0});
}

export function fillFighterCards(list, fighters, width, height, onPick) {
  list.replaceChildren(...fighters.map((fighter, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'card';
    button.dataset.fighter = fighter.id;
    button.setAttribute('aria-label', fighter.name);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const label = document.createElement('span');
    label.textContent = fighter.name.split(' ')[0];
    button.append(canvas, label);
    paintPortrait(canvas, fighter.id);
    button.onclick = () => onPick(fighter.id, index);
    return button;
  }));
}

export function markFighterCards(list, selected, disabled) {
  for (const button of list.children) {
    const id = button.dataset.fighter;
    button.classList.toggle('active', id === selected);
    button.setAttribute('aria-pressed', String(id === selected));
    button.disabled = disabled(id);
  }
}

export function fillVenueChoices(select, initial) {
  select.add(new Option('Random conference', 'auto'));
  for (const {name, id} of VENUES) select.add(new Option(name, id));
  select.value = initial;
}
