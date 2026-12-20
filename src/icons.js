// Small inline SVG icon helper. The SVG symbols live in index.html so every
// icon uses currentColor and needs no library, font or network request.

export function iconMarkup(name, extraClass = '') {
  const cls = 'icon' + (extraClass ? ' ' + extraClass : '');
  return '<svg class="' + cls + '" aria-hidden="true" focusable="false"><use href="#i-' + name + '"></use></svg>';
}
