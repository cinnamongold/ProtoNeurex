// DOM builder for the owner-facing Features panel. Kept free of browser-only
// globals so Node tests can drive it with a small fake document.
import { FEATURE_GROUPS, FEATURE_PANEL_ITEMS, featureReadout } from './feature-catalog.js';
import { iconMarkup } from './icons.js';
import { capDiagnosticText } from './ui-helpers.js';

export function featurePanelCountText(brain) {
  const on = FEATURE_PANEL_ITEMS.filter(item => !!brain.settings.features[item.key]).length;
  return on + ' of ' + FEATURE_PANEL_ITEMS.length + ' on';
}

export function createFeaturePanel({ document, host, brain, countEl = null, resetButton = null, onChange = null }) {
  host.replaceChildren();
  let count = countEl;
  if (!count) {
    count = document.createElement('p');
    count.className = 'features-count';
    host.append(count);
  }
  let reset = resetButton;
  if (!reset) {
    reset = document.createElement('button');
    reset.type = 'button';
    reset.className = 'feature-reset';
    reset.textContent = 'Reset all to on';
    host.append(reset);
  }
  const rows = new Map();

  for (const group of FEATURE_GROUPS) {
    const section = document.createElement('section');
    section.className = 'feature-group';
    section.setAttribute('data-group', group.id);
    const heading = document.createElement('h3');
    heading.textContent = group.title;
    section.append(heading);
    for (const item of group.items) {
      const row = document.createElement('div');
      row.className = 'feature-row';
      row.setAttribute('data-feature', item.key);
      const main = document.createElement('div');
      main.className = 'feature-main';
      const title = document.createElement('div');
      title.className = 'feature-title';
      const number = document.createElement('span');
      number.className = 'feature-num';
      number.textContent = item.number;
      const name = document.createElement('span');
      name.className = 'feature-name';
      name.id = 'feature-name-' + item.key;
      name.textContent = item.name;
      title.append(number, name);
      const description = document.createElement('p');
      description.className = 'feature-desc';
      description.id = 'feature-desc-' + item.key;
      description.textContent = item.description;
      const readout = document.createElement('span');
      readout.className = 'feature-readout';
      readout.id = 'feature-readout-' + item.key;
      main.append(title, description, readout);
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'feature-switch';
      button.id = 'feature-switch-' + item.key;
      button.setAttribute('role', 'switch');
      button.setAttribute('aria-labelledby', name.id);
      button.setAttribute('aria-describedby', description.id + ' ' + readout.id);
      button.addEventListener('click', () => {
        brain.setFeature(item.key, !brain.settings.features[item.key]);
        paint();
        if (onChange) onChange(item.key, !!brain.settings.features[item.key]);
      });
      row.append(main, button);
      section.append(row);
      rows.set(item.key, { item, row, button, readout });
    }
    host.append(section);
  }

  function paint() {
    for (const [key, row] of rows) {
      const value = !!brain.settings.features[key];
      row.button.setAttribute('aria-checked', String(value));
      row.button.dataset.state = value ? 'on' : 'off';
      row.button.innerHTML = iconMarkup(value ? 'check' : 'x') + '<span class="btn-label">' + (value ? 'On' : 'Off') + '</span>';
      row.button.title = value ? 'Turn ' + row.item.name + ' off' : 'Turn ' + row.item.name + ' on';
      row.readout.textContent = capDiagnosticText(featureReadout(brain, key));
      row.row.dataset.state = value ? 'on' : 'off';
    }
    count.textContent = featurePanelCountText(brain);
  }

  reset.addEventListener('click', () => {
    const allOn = {};
    for (const item of FEATURE_PANEL_ITEMS) allOn[item.key] = true;
    brain.setSetting('features', allOn);
    paint();
    if (onChange) onChange(null, true);
  });

  paint();
  return { paint, rows, countEl: count, resetButton: reset, host };
}
