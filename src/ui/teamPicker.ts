/**
 * Desplegable de equipos con camiseta: botón + lista emergente con buscador.
 * Accesible: el buscador hace de combobox (aria-activedescendant) sobre un listbox.
 */
import { h, nextId, replaceChildren } from './dom';
import { crest } from './components';
import { normName } from './text';

export interface PickerOption {
  value: string;
  label: string;
  /** Nombre con el que se busca la camiseta. */
  kitTeam: string;
  group: string;
  sublabel?: string;
  disabled?: boolean;
}

export interface TeamPicker {
  el: HTMLElement;
  button: HTMLButtonElement;
  value(): string;
  setValue(v: string): void;
}

let openPicker: { close(): void } | null = null;

export function teamPicker(opts: {
  label: string;
  placeholder: string;
  options: PickerOption[];
  value: string;
  onChange: (v: string) => void;
}): TeamPicker {
  const labelId = nextId('picker-label');
  const listId = nextId('picker-list');
  let current = opts.options.some((o) => o.value === opts.value && !o.disabled) ? opts.value : '';
  let active = -1;
  let visible: PickerOption[] = [];

  const btnBody = h('span', { class: 'picker__current' });
  const button = h(
    'button',
    { type: 'button', class: 'picker__btn', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-labelledby': `${labelId} ${labelId}-v` },
    btnBody,
    h('span', { class: 'picker__chev', 'aria-hidden': 'true' }, '▾'),
  );
  const search = h('input', {
    class: 'input picker__search',
    type: 'search',
    placeholder: 'Buscar equipo…',
    role: 'combobox',
    'aria-expanded': 'true',
    'aria-controls': listId,
    'aria-autocomplete': 'list',
    'aria-label': `${opts.label}: buscar`,
    autocomplete: 'off',
  });
  const list = h('ul', { class: 'picker__list', id: listId, role: 'listbox', 'aria-label': opts.label });
  const pop = h('div', { class: 'picker__pop', hidden: true }, search, list);
  const el = h(
    'div',
    { class: 'field picker' },
    h('span', { class: 'field__label', id: labelId }, opts.label),
    h('div', { class: 'picker__wrap' }, button, pop),
  );

  function renderButton(): void {
    const o = opts.options.find((x) => x.value === current);
    replaceChildren(
      btnBody,
      o ? crest(o.kitTeam, 'sm') : h('span', { class: 'picker__empty-shirt', 'aria-hidden': 'true' }),
      h(
        'span',
        { class: 'picker__text', id: `${labelId}-v` },
        h('span', { class: o ? 'picker__name' : 'picker__name muted' }, o ? o.label : opts.placeholder),
        o?.sublabel ? h('span', { class: 'picker__sub' }, o.sublabel) : null,
      ),
    );
  }

  const optId = (i: number) => `${listId}-o${i}`;

  function renderList(): void {
    const q = normName(search.value);
    visible = opts.options.filter((o) => !q || normName(`${o.label} ${o.sublabel ?? ''} ${o.group}`).includes(q));
    const items: HTMLElement[] = [];
    let group = '';
    visible.forEach((o, i) => {
      if (o.group !== group) {
        group = o.group;
        items.push(h('li', { class: 'picker__group', role: 'presentation' }, group));
      }
      items.push(
        h(
          'li',
          {
            id: optId(i),
            role: 'option',
            class: 'picker__opt',
            'aria-selected': o.value === current ? 'true' : 'false',
            'aria-disabled': o.disabled ? 'true' : 'false',
            'data-i': i,
            onmousedown: (ev: Event) => ev.preventDefault(),
            onclick: () => choose(i),
          },
          crest(o.kitTeam, 'xs'),
          h('span', { class: 'picker__opt-name' }, o.label),
          o.sublabel ? h('span', { class: 'picker__opt-sub' }, o.sublabel) : null,
        ),
      );
    });
    if (visible.length === 0) items.push(h('li', { class: 'picker__none', role: 'presentation' }, 'Ningún equipo coincide.'));
    replaceChildren(list, items);
    setActive(Math.max(0, visible.findIndex((o) => o.value === current)), false);
  }

  function setActive(i: number, scroll = true): void {
    list.querySelector('.is-active')?.classList.remove('is-active');
    active = visible.length ? Math.max(0, Math.min(visible.length - 1, i)) : -1;
    if (active < 0) {
      search.removeAttribute('aria-activedescendant');
      return;
    }
    const li = list.querySelector<HTMLElement>(`#${CSS.escape(optId(active))}`);
    li?.classList.add('is-active');
    search.setAttribute('aria-activedescendant', optId(active));
    if (scroll) li?.scrollIntoView({ block: 'nearest' });
  }

  function choose(i: number): void {
    const o = visible[i];
    if (!o || o.disabled) return;
    current = o.value;
    renderButton();
    close();
    button.focus();
    opts.onChange(current);
  }

  function onDocDown(ev: MouseEvent): void {
    if (!el.contains(ev.target as Node)) close();
  }

  function open(): void {
    if (!pop.hidden) return;
    openPicker?.close();
    openPicker = api;
    pop.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    search.value = '';
    renderList();
    search.focus();
    list.querySelector('.is-active')?.scrollIntoView({ block: 'nearest' });
    document.addEventListener('mousedown', onDocDown);
  }

  function close(): void {
    if (pop.hidden) return;
    pop.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    document.removeEventListener('mousedown', onDocDown);
    if (openPicker === api) openPicker = null;
  }
  const api = { close };

  function step(from: number, dir: 1 | -1): number {
    let i = from;
    for (let n = 0; n < visible.length; n++) {
      i += dir;
      if (i < 0 || i >= visible.length) return from;
      if (!visible[i].disabled) return i;
    }
    return from;
  }

  button.addEventListener('click', () => (pop.hidden ? open() : close()));
  button.addEventListener('keydown', (ev) => {
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      open();
    }
  });
  search.addEventListener('input', renderList);
  search.addEventListener('keydown', (ev) => {
    switch (ev.key) {
      case 'ArrowDown':
        ev.preventDefault();
        setActive(step(active, 1));
        break;
      case 'ArrowUp':
        ev.preventDefault();
        setActive(step(active, -1));
        break;
      case 'Home':
        ev.preventDefault();
        setActive(step(-1, 1));
        break;
      case 'End':
        ev.preventDefault();
        setActive(step(visible.length, -1));
        break;
      case 'Enter':
        ev.preventDefault();
        if (active >= 0) choose(active);
        break;
      case 'Escape':
        ev.preventDefault();
        close();
        button.focus();
        break;
      case 'Tab':
        close();
        break;
    }
  });

  renderButton();
  return {
    el,
    button,
    value: () => current,
    setValue(v) {
      current = opts.options.some((o) => o.value === v && !o.disabled) ? v : '';
      renderButton();
    },
  };
}
