// Small DOM helpers shared by the feature modules in js/app/.
export const $ = s => document.querySelector(s);
// role="switch" buttons carry aria-checked; every other toggle carries aria-pressed.
export const setPressed = (b, on) => { b.setAttribute(b.getAttribute('role') === 'switch' ? 'aria-checked' : 'aria-pressed', on); b.classList.toggle('on', on); };
export const vibrate = ms => navigator.userActivation?.hasBeenActive && navigator.vibrate?.(ms); // feature-detected: not on iOS or desktop; blocked before a tap

export const button = (parent, text, onclick, label) => {
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = text; b.onclick = onclick;
  if (label) b.setAttribute('aria-label', label);
  parent.append(b);
  return b;
};
export const select = (parent, chosen) => [...parent.children].forEach(c => {
  c.classList.toggle('on', c === chosen);
  c.setAttribute('aria-pressed', c === chosen);
});
export const chips = (parent, entries, onPick, initial = 0) => {
  entries.forEach(([value, text]) => { const b = button(parent, text, () => { onPick(value); select(parent, b); }); b.dataset.v = value; });
  select(parent, parent.children[initial]);
};
