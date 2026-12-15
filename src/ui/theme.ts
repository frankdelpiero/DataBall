import { h, store } from './dom';

const KEY = 'ap.theme';
type Theme = 'light' | 'dark';
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Tema actual: oscuro por defecto salvo que el usuario haya elegido el claro. */
function currentTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

export function initTheme(): void {
  const saved = store.get(KEY);
  document.documentElement.setAttribute('data-theme', saved === 'light' ? 'light' : 'dark');
}

function icon(kind: Theme): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'theme-btn__icon');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  if (kind === 'light') {
    // Sol
    const c = document.createElementNS(SVG_NS, 'circle');
    c.setAttribute('cx', '12');
    c.setAttribute('cy', '12');
    c.setAttribute('r', '4');
    const rays = document.createElementNS(SVG_NS, 'path');
    rays.setAttribute('d', 'M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4');
    svg.append(c, rays);
  } else {
    // Luna
    const p = document.createElementNS(SVG_NS, 'path');
    p.setAttribute('d', 'M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z');
    svg.append(p);
  }
  return svg;
}

/** Botón conmutador claro/oscuro (guarda la elección). */
export function themeToggle(): HTMLButtonElement {
  const btn = h('button', { type: 'button', class: 'btn btn--ghost theme-btn' });
  const sync = () => {
    const dark = currentTheme() === 'dark';
    const label = h('span', null, dark ? 'Tema claro' : 'Tema oscuro');
    while (btn.firstChild) btn.removeChild(btn.firstChild);
    btn.append(icon(dark ? 'light' : 'dark'), label);
    btn.setAttribute('aria-label', dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro');
  };
  btn.addEventListener('click', () => {
    const next: Theme = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    store.set(KEY, next);
    sync();
  });
  sync();
  return btn;
}
