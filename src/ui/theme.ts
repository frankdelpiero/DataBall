import { h, store } from './dom';

const KEY = 'ap.theme';
type Theme = 'light' | 'dark';
const SVG_NS = 'http://www.w3.org/2000/svg';

/** El script de index.html ya ha fijado el tema: el elegido o, si no hay, el del sistema. */
function currentTheme(): Theme {
  return document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
}

/** Color de la barra del navegador en el móvil (--color-superficie). */
function paintBrowserBar(theme: Theme): void {
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'light' ? '#ffffff' : '#18201b');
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
  const btn = h('button', { type: 'button', class: 'theme-btn' });
  const sync = () => {
    const dark = currentTheme() === 'dark';
    while (btn.firstChild) btn.removeChild(btn.firstChild);
    btn.append(icon(dark ? 'light' : 'dark'));
    const label = dark ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro';
    btn.setAttribute('aria-label', label);
    btn.title = label;
    paintBrowserBar(currentTheme());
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
