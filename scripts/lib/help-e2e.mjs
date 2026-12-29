// Runtime Help layout matrix for the desktop end-to-end check.
//
// The suite standard requires the tray Help flyout and the in-app More Help
// flyout to keep their fixed order and labels in every shipped language, grow
// to fit the longest translation without trimming, sit beside their menu with
// a small gap and stay inside the viewport. The static guard covers the source
// and catalogs; this module drives the real windows through CDP so a future
// translation or class change cannot ship clipped or overlapping rows.
import fs from 'node:fs';
import path from 'node:path';
import { attach, baseUrl } from './cdp.mjs';

const THEMES = ['cyberpaste', 'dark', 'light'];
const TRAY_ACTIONS = [
  'shortcuts',
  'docs',
  'faq',
  'changelog',
  'report-issue',
  'copy-diagnostics',
  'SEP',
  'star',
  'website',
  'donate',
  'SEP',
  'pin',
  'SEP',
  'check-updates',
  'about',
];
const MORE_ACTIONS = [
  'shortcuts',
  'docs',
  'faq',
  'changelog',
  'report-issue',
  'copy-diagnostics',
  'SEP',
  'star',
  'website',
  'SEP',
  'pin',
  'SEP',
  'check-updates',
  'about',
];
const LABEL_KEYS = {
  shortcuts: 'common.keyboardShortcuts',
  docs: 'tray.docs',
  faq: 'tray.faq',
  changelog: 'tray.changelog',
  'report-issue': 'tray.reportIssue',
  'copy-diagnostics': 'tray.copyDiagnostics',
  star: 'githubStar.idle',
  website: 'tray.website',
  donate: 'tray.donate',
  pin: 'tray.pinTrayIcon',
  'check-updates': 'tray.checkUpdates',
  about: 'tray.about',
};

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function assert(condition, message) {
  if (!condition) throw new Error(`Help layout check: ${message}`);
}

async function waitFor(check, message, timeoutMs = 15000) {
  const started = Date.now();
  let lastError = null;
  for (;;) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() - started > timeoutMs) {
      throw new Error(
        `Help layout check timed out waiting for ${message}${lastError ? `: ${lastError.message}` : ''}`
      );
    }
    await delay(150);
  }
}

function loadHelpCatalogs(root) {
  const registry = JSON.parse(
    fs.readFileSync(path.join(root, 'frontend', 'src', 'i18n', 'languages.json'), 'utf8')
  );
  const codes = registry.languages.map((language) => language.code);
  return Object.fromEntries(
    codes.map((code) => [
      code,
      JSON.parse(
        fs.readFileSync(
          path.join(root, 'frontend', 'src', 'i18n', 'locales', `${code}.json`),
          'utf8'
        )
      ),
    ])
  );
}

function expectedLabels(catalog) {
  return Object.fromEntries(
    Object.entries(LABEL_KEYS).map(([action, key]) => [
      action,
      key.split('.').reduce((value, segment) => value?.[segment], catalog),
    ])
  );
}

async function setState(session, patch) {
  const result = await session.evaluate(`(async () => {
    try {
      const settings = await window.__TAURI_INTERNALS__.invoke('get_settings');
      Object.assign(settings, ${JSON.stringify(patch)});
      try { await window.__TAURI_INTERNALS__.invoke('save_settings', { settings }); }
      catch (first) {
        try { await window.__TAURI_INTERNALS__.invoke('save_settings', settings); }
        catch (second) { return String(second && second.message ? second.message : second); }
      }
      return 'ok';
    } catch (error) {
      return String(error && error.message ? error.message : error);
    }
  })()`);
  assert(result === 'ok', `save_settings failed: ${result}`);
}

async function waitState(session, lang, theme, checkLang) {
  const langCheck = checkLang ? `document.documentElement.lang === ${JSON.stringify(lang)} && ` : '';
  await waitFor(
    () =>
      session.evaluate(
        `${langCheck}document.documentElement.classList.contains(${JSON.stringify(theme)})`
      ),
    `${lang}/${theme} theme state`
  );
}

function inspectHelpPanel(args) {
  const { mode, expectedActions, expectedLabels: labels, theme, lang, checkLang, margin } = args;
  const panel =
    mode === 'tray'
      ? document.querySelector('[data-help-action="shortcuts"]')?.closest('[role="menu"]')
      : document.querySelector('[role="menu"][data-titlebar-help]');
  if (!panel) return { error: 'Help panel missing' };
  const menu =
    mode === 'tray'
      ? document.querySelector('[data-flyout-trigger="help"]')?.closest('[role="menu"]')
      : document.querySelector('button[data-titlebar-help]')?.closest('[role="menu"]');
  if (!menu) return { error: 'Menu beside Help panel is missing' };

  const panelRect = panel.getBoundingClientRect();
  const menuRect = menu.getBoundingClientRect();
  const slotRect = mode === 'tray' ? panel.parentElement?.getBoundingClientRect() ?? null : null;
  const tokens = [...panel.querySelectorAll('[data-help-action], [role="separator"]')];
  const entries = tokens.map((el) => {
    const isSep = el.getAttribute('role') === 'separator' && !el.hasAttribute('data-help-action');
    if (isSep) return { kind: 'sep' };
    const action = el.getAttribute('data-help-action');
    let labelSpan = null;
    if (el.children.length >= 2 && el.children[1]?.tagName === 'SPAN') {
      labelSpan = el.children[1].querySelector('span');
    }
    if (!labelSpan) labelSpan = el.querySelector('span');
    const label = labelSpan ? labelSpan.textContent.trim() : '';
    const style = labelSpan ? getComputedStyle(labelSpan) : null;
    const btnRect = el.getBoundingClientRect();
    const labelRect = labelSpan ? labelSpan.getBoundingClientRect() : null;
    const range = labelSpan ? document.createRange() : null;
    if (range && labelSpan) range.selectNodeContents(labelSpan);
    const textWidth = range ? range.getBoundingClientRect().width : null;
    const svg = el.querySelector('svg');
    return {
      kind: 'item',
      action,
      label,
      labelClientWidth: labelSpan ? labelSpan.clientWidth : null,
      labelScrollWidth: labelSpan ? labelSpan.scrollWidth : null,
      textWidth,
      whiteSpace: style?.whiteSpace ?? null,
      textOverflow: style?.textOverflow ?? null,
      overflowX: style?.overflowX ?? null,
      labelLeft: labelRect?.left ?? null,
      labelRight: labelRect?.right ?? null,
      buttonLeft: btnRect.left,
      buttonRight: btnRect.right,
      iconClass: svg?.getAttribute('class') ?? '',
    };
  });
  const sequence = entries.map((entry) => (entry.kind === 'sep' ? 'SEP' : entry.action));
  const overlapsMenu =
    panelRect.left < menuRect.right - 1 && panelRect.right > menuRect.left + 1;
  let gap = null;
  if (panelRect.left >= menuRect.right - 1) gap = panelRect.left - menuRect.right;
  else if (panelRect.right <= menuRect.left + 1) gap = menuRect.left - panelRect.right;

  return {
    sequence,
    entries,
    panel: {
      left: panelRect.left,
      top: panelRect.top,
      right: panelRect.right,
      bottom: panelRect.bottom,
      width: panelRect.width,
      height: panelRect.height,
    },
    menu: {
      left: menuRect.left,
      top: menuRect.top,
      right: menuRect.right,
      bottom: menuRect.bottom,
      height: menuRect.height,
    },
    slot: slotRect
      ? {
          left: slotRect.left,
          top: slotRect.top,
          right: slotRect.right,
          bottom: slotRect.bottom,
          width: slotRect.width,
          height: slotRect.height,
        }
      : null,
    gap,
    overlapsMenu,
    viewportW: window.innerWidth,
    viewportH: window.innerHeight,
    scrollWidth: panel.scrollWidth,
    clientWidth: panel.clientWidth,
    portalToBody: panel.parentElement === document.body,
    panelBackground: getComputedStyle(panel).backgroundColor,
    rootHasTheme: document.documentElement.classList.contains(theme),
    htmlLang: document.documentElement.lang,
    checkLang,
    margin,
  };
}

async function measurePanel(session, args, tag) {
  const result = await session.evaluate(
    `(${inspectHelpPanel.toString()})(${JSON.stringify(args)})`
  );
  assert(!result.error, `${tag}: ${result.error}`);
  assert(
    JSON.stringify(result.sequence) === JSON.stringify(args.expectedActions),
    `${tag}: row layout ${JSON.stringify(result.sequence)} !== ${JSON.stringify(args.expectedActions)}`
  );
  for (const entry of result.entries) {
    if (entry.kind !== 'item') continue;
    const rowTag = `${tag} row "${entry.label}"`;
    assert(
      entry.label === args.expectedLabels[entry.action],
      `${tag} label ${entry.action}=${JSON.stringify(entry.label)} expected ${JSON.stringify(args.expectedLabels[entry.action])}`
    );
    assert(entry.whiteSpace === 'nowrap', `${rowTag}: whiteSpace is ${entry.whiteSpace}`);
    assert(entry.textOverflow === 'clip', `${rowTag}: textOverflow is ${entry.textOverflow}`);
    assert(entry.overflowX === 'visible', `${rowTag}: overflow-x is ${entry.overflowX}`);
    assert(
      entry.labelScrollWidth <= entry.labelClientWidth + 1,
      `${rowTag}: clipped (${entry.labelScrollWidth} > ${entry.labelClientWidth})`
    );
    assert(
      entry.textWidth <= entry.labelClientWidth + 1,
      `${rowTag}: text width ${entry.textWidth} exceeds ${entry.labelClientWidth}`
    );
    assert(
      entry.labelLeft >= result.panel.left + 4 &&
        entry.labelRight <= result.panel.right - 4 &&
        entry.buttonLeft >= result.panel.left - 0.5 &&
        entry.buttonRight <= result.panel.right + 0.5,
      `${rowTag}: overflows the flyout`
    );
    if (entry.action === 'website') {
      assert(
        entry.iconClass.includes('lucide-gem') && !entry.iconClass.includes('lucide-globe'),
        `${tag} website row does not use the suite gem: ${entry.iconClass}`
      );
    }
  }
  assert(
    result.panel.width + 0.5 >= (args.mode === 'tray' ? 360 : 224),
    `${tag}: flyout width ${result.panel.width} is too narrow`
  );
  assert(
    result.scrollWidth <= result.clientWidth + 1,
    `${tag}: flyout overflows horizontally (${result.scrollWidth} > ${result.clientWidth})`
  );
  assert(
    !result.overlapsMenu,
    `${tag}: flyout overlaps its menu (${JSON.stringify({ panel: result.panel, menu: result.menu })})`
  );
  assert(
    result.gap !== null &&
      result.gap >= args.gapMin &&
      result.gap <= args.gapMax,
    `${tag}: gap to menu is ${result.gap}, expected ${args.gapMin}-${args.gapMax}px`
  );
  const margin = args.margin;
  assert(
    result.panel.left >= margin - 1 &&
      result.panel.top >= margin - 1 &&
      result.panel.right <= result.viewportW - margin + 1 &&
      result.panel.bottom <= result.viewportH - margin + 1,
    `${tag}: flyout leaves the viewport: ${JSON.stringify({ panel: result.panel, viewportW: result.viewportW, viewportH: result.viewportH })}`
  );
  assert(result.rootHasTheme, `${tag}: root theme class ${args.theme} missing`);
  if (args.checkLang) {
    assert(result.htmlLang === args.lang, `${tag}: html lang=${result.htmlLang}, expected ${args.lang}`);
  }
  assert(
    result.panelBackground &&
      result.panelBackground !== 'rgba(0, 0, 0, 0)' &&
      result.panelBackground !== 'transparent',
    `${tag}: flyout background is transparent (${result.panelBackground})`
  );
  if (args.mode === 'tray') {
    assert(result.slot, `${tag}: tray flyout slot missing`);
    assert(
      Math.abs(result.slot.width - 360) <= 1,
      `${tag}: tray flyout slot width ${result.slot.width}, expected 360`
    );
    assert(
      result.panel.left >= result.slot.left - 0.5 &&
        result.panel.right <= result.slot.right + 0.5,
      `${tag}: tray flyout leaves its slot: ${JSON.stringify({ panel: result.panel, slot: result.slot })}`
    );
  } else {
    assert(result.portalToBody, `${tag}: More Help flyout must be portalled to document.body`);
    assert(
      Math.abs(result.menu.height - args.menuHeightBefore) <= 0.5,
      `${tag}: opening Help changed the More menu height (${args.menuHeightBefore} -> ${result.menu.height})`
    );
  }
}

async function closeMoreMenus(session) {
  await session.evaluate(`(() => {
    for (let i = 0; i < 3; i++) {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    }
    return true;
  })()`);
  await delay(100);
}

async function openMoreHelp(session, tag = 'More Help') {
  await closeMoreMenus(session);
  const opened = await session.evaluate(`(() => {
    const buttons = [...document.querySelectorAll('button[aria-haspopup="true"]')]
      .filter((button) => button.getBoundingClientRect().width > 0);
    const button = buttons[0] ?? document.querySelector('button[aria-haspopup="true"]');
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert(opened, `${tag}: More menu button is missing`);
  await waitFor(
    () => session.evaluate(`!!document.querySelector('button[data-titlebar-help]')`),
    `${tag}: More menu Help trigger`
  );
  const menuHeightBefore = await session.evaluate(`(() => {
    const trigger = document.querySelector('button[data-titlebar-help]');
    const menu = trigger?.closest('[role="menu"]');
    return menu ? menu.getBoundingClientRect().height : null;
  })()`);
  assert(
    typeof menuHeightBefore === 'number' && menuHeightBefore > 0,
    `${tag}: More menu height could not be measured`
  );
  const helpFocused = await session.evaluate(`(() => {
    const trigger = document.querySelector('button[data-titlebar-help]');
    if (!trigger) return false;
    trigger.click();
    return true;
  })()`);
  assert(helpFocused, `${tag}: More menu Help trigger disappeared`);
  try {
    await waitFor(
      () =>
        session.evaluate(`(() => {
          const panel = document.querySelector('[role="menu"][data-titlebar-help]');
          return !!panel && panel.getBoundingClientRect().width > 0;
        })()`),
      `${tag}: More Help flyout`
    );
  } catch (error) {
    const dump = await session
      .evaluate(`(() => ({
        href: location.href,
        trigger: !!document.querySelector('button[data-titlebar-help]'),
        triggerExpanded: document.querySelector('button[data-titlebar-help]')?.getAttribute('aria-expanded'),
        panel: !!document.querySelector('[role="menu"][data-titlebar-help]'),
        bodyMenuOpen: document.body.dataset.titlebarMenuOpen,
        visibleMoreButtons: [...document.querySelectorAll('button[aria-haspopup="true"]')].filter((button) => {
          const rect = button.getBoundingClientRect();
          return rect && rect.width > 0;
        }).length,
        roleMenus: [...document.querySelectorAll('[role="menu"]')].map((menu) => ({
          label: menu.getAttribute('aria-labelledby'),
          height: Math.round(menu.getBoundingClientRect().height),
        })),
        root: document.documentElement.className,
      }))()`)
      .catch((evalError) => ({ evalError: evalError.message }));
    throw new Error(`${error.message} (${JSON.stringify(dump)})`);
  }
  await delay(220);
  return menuHeightBefore;
}

async function checkMoreHelpHoverPath(session) {
  const tag = 'More Help hover path';
  await closeMoreMenus(session);
  const opened = await session.evaluate(`(() => {
    const button = [...document.querySelectorAll('button[aria-haspopup="true"]')]
      .find((candidate) => candidate.getBoundingClientRect().width > 0);
    if (!button) return false;
    button.click();
    return true;
  })()`);
  assert(opened, `${tag}: More menu button is missing`);
  await waitFor(
    () => session.evaluate(`!!document.querySelector('button[data-titlebar-help]')`),
    `${tag}: More menu Help trigger`
  );
  const trigger = await session.evaluate(`(() => {
    const rect = document.querySelector('button[data-titlebar-help]')?.getBoundingClientRect();
    return rect ? { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } : null;
  })()`);
  assert(trigger, `${tag}: Help trigger rect is missing`);
  await session.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: trigger.x, y: trigger.y });
  await waitFor(
    () =>
      session.evaluate(`(() => {
        const panel = document.querySelector('[role="menu"][data-titlebar-help]');
        return !!panel && panel.getBoundingClientRect().width > 0;
      })()`),
    `${tag}: Help flyout did not open on hover`
  );
  await delay(200);
  const geometry = await session.evaluate(`(() => {
    const trigger = document.querySelector('button[data-titlebar-help]');
    const menu = trigger?.closest('[role="menu"]');
    const panel = document.querySelector('[role="menu"][data-titlebar-help]');
    if (!trigger || !menu || !panel) return null;
    const menuRect = menu.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const gap =
      panelRect.left >= menuRect.right
        ? panelRect.left - menuRect.right
        : menuRect.left - panelRect.right;
    return {
      panelTop: panelRect.top,
      panelLeft: panelRect.left,
      gap,
    };
  })()`);
  assert(geometry, `${tag}: flyout geometry could not be measured`);
  assert(
    geometry.gap >= 1 && geometry.gap <= 3,
    `${tag}: gap to menu is ${geometry.gap}, expected 1-3px`
  );
  // Cross the menu rows diagonally toward the top of the flyout, as a real
  // cursor does when the flyout shifts to stay inside the viewport.
  const end = { x: geometry.panelLeft + 12, y: geometry.panelTop + 14 };
  for (let step = 1; step <= 12; step += 1) {
    await session.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: trigger.x + ((end.x - trigger.x) * step) / 12,
      y: trigger.y + ((end.y - trigger.y) * step) / 12,
    });
    await delay(20);
  }
  await delay(260);
  const stillOpen = await session.evaluate(
    `!!document.querySelector('[role="menu"][data-titlebar-help]')`
  );
  assert(stillOpen, `${tag}: flyout closed while moving the pointer from Help to the submenu`);
  await closeMoreMenus(session);
}

async function showTray(main, port, anchorRatio) {
  const anchor = await main.evaluate(`(() => {
    const dpr = window.devicePixelRatio || 1;
    return {
      x: Math.round(window.screen.availWidth * ${anchorRatio} * dpr),
      y: Math.round(window.screen.availHeight * 0.45 * dpr),
    };
  })()`);
  // Startup warms the hidden tray window asynchronously. If the show request
  // lands while that creation is in flight, Rust reports the label already
  // exists; retry until the warm window settles instead of racing it.
  let shown = '';
  for (let attempt = 0; attempt < 20; attempt += 1) {
    shown = await main.evaluate(`(async () => {
      try {
        try { await window.__TAURI_INTERNALS__.invoke('hide_tray_menu'); } catch {}
        await window.__TAURI_INTERNALS__.invoke('debug_show_tray_menu', { anchorX: ${anchor.x}, anchorY: ${anchor.y} });
        return 'ok';
      } catch (error) {
        return String(error && error.message ? error.message : error);
      }
    })()`);
    if (shown === 'ok' || !shown.includes('already exists')) break;
    await delay(250);
  }
  assert(shown === 'ok', `debug_show_tray_menu failed: ${shown}`);
  const tray = await attach(baseUrl(port), (target) => target.url.includes('window=tray_menu'), {
    timeoutMs: 30000,
    message: 'Tray menu did not appear for the Help layout check',
  });
  await waitFor(
    () => tray.evaluate(`!!document.querySelector('[data-flyout-trigger="help"]')`),
    'Tray menu Help trigger'
  );
  await waitFor(
    () =>
      tray.evaluate(`(() => {
        const trigger = document.querySelector('[data-flyout-trigger="help"]');
        const rect = trigger?.getBoundingClientRect();
        return !!rect && rect.width > 0 && getComputedStyle(trigger).visibility !== 'hidden';
      })()`),
    'Tray menu stage reveal'
  );
  return tray;
}

async function openTrayHelp(main, port) {
  const tray = await showTray(main, port, 0.25);
  let opened = false;
  for (let attempt = 0; attempt < 30 && !opened; attempt += 1) {
    await tray.evaluate(
      `document.querySelector('[data-flyout-trigger="help"]')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))`
    );
    await delay(180);
    opened = await tray
      .evaluate(
        `(() => {
          const panel = document.querySelector('[data-help-action="shortcuts"]')?.closest('[role="menu"]');
          return panel?.getAttribute('aria-hidden') === 'false';
        })()`
      )
      .catch(() => false);
  }
  assert(opened, 'Tray Help flyout never opened');
  // The flyout fades/scales in over 150 ms; measure after it settles.
  await delay(260);
  return tray;
}

async function checkTrayLeftSide(main, port) {
  await setState(main, { language: 'en', theme: 'cyberpaste', show_app_recommendations: true });
  await waitState(main, 'en', 'cyberpaste', true);
  const tray = await showTray(main, port, 0.85);
  try {
    await delay(300);
    const layout = await tray.evaluate(`(() => {
      const card = document.querySelector('[data-flyout-trigger="help"]')?.closest('[role="menu"]');
      const slot = card?.nextElementSibling;
      if (!card || !slot) return null;
      const cardRect = card.getBoundingClientRect();
      const slotRect = slot.getBoundingClientRect();
      return {
        cardLeft: cardRect.left,
        slotRight: slotRect.right,
        slotWidth: slotRect.width,
      };
    })()`);
    assert(layout, 'left-side tray layout was not found');
    assert(
      layout.slotRight <= layout.cardLeft + 0.5,
      `tray flyout slot must sit left of the card: ${JSON.stringify(layout)}`
    );
    assert(
      Math.abs(layout.slotWidth - 360) <= 1,
      `left-side tray flyout slot width is ${layout.slotWidth}, expected 360`
    );

    const checks = [
      ['help', 360, 'Tray Help'],
      ['pauseNotifications', 268, 'Tray Pause notifications'],
      ['suite', 268, 'Tray Suite'],
    ];
    for (const [id, expectedWidth, label] of checks) {
      const present = await tray.evaluate(
        `!!document.querySelector('[data-flyout-trigger="${id}"]')`
      );
      if (!present) {
        if (id === 'suite') continue;
        assert(false, `${label} trigger is missing on the left side`);
      }
      await tray.evaluate(`(() => {
        const trigger = document.querySelector('[data-flyout-trigger="${id}"]');
        if (trigger && trigger.getAttribute('aria-expanded') !== 'true') trigger.click();
        return !!trigger;
      })()`);
      await waitFor(
        () =>
          tray.evaluate(`(() => {
            const trigger = document.querySelector('[data-flyout-trigger="${id}"]');
            const card = document.querySelector('[data-flyout-trigger="help"]')?.closest('[role="menu"]');
            const slot = card?.nextElementSibling;
            const active = slot?.querySelector('[role="menu"][aria-hidden="false"]');
            return trigger?.getAttribute('aria-expanded') === 'true' && !!active;
          })()`),
        `${label} left-side flyout`
      );
      await delay(260);
      const info = await tray.evaluate(`(() => {
        const card = document.querySelector('[data-flyout-trigger="help"]')?.closest('[role="menu"]');
        const slot = card?.nextElementSibling;
        const panel = slot?.querySelector('[role="menu"][aria-hidden="false"]');
        if (!card || !slot || !panel) return null;
        const cardRect = card.getBoundingClientRect();
        const slotRect = slot.getBoundingClientRect();
        const panelRect = panel.getBoundingClientRect();
        return {
          cardLeft: cardRect.left,
          slotLeft: slotRect.left,
          slotRight: slotRect.right,
          panelLeft: panelRect.left,
          panelRight: panelRect.right,
          panelWidth: panelRect.width,
          gap: cardRect.left - panelRect.right,
          viewportOk:
            panelRect.left >= -0.5 &&
            panelRect.top >= -0.5 &&
            panelRect.right <= window.innerWidth + 0.5 &&
            panelRect.bottom <= window.innerHeight + 0.5,
        };
      })()`);
      assert(info, `${label} left-side flyout could not be measured`);
      assert(
        Math.abs(info.panelWidth - expectedWidth) <= 0.6,
        `${label} left-side width is ${info.panelWidth}, expected ${expectedWidth}`
      );
      assert(
        info.panelRight <= info.slotRight + 0.5 && info.panelRight >= info.slotRight - 0.5,
        `${label} left-side flyout must stay anchored to the card-adjacent slot edge: ${JSON.stringify(info)}`
      );
      assert(
        Math.abs(info.gap - 4) <= 0.6,
        `${label} left-side gap to the card is ${info.gap}, expected 4`
      );
      assert(
        info.panelLeft >= info.slotLeft - 0.5,
        `${label} left-side flyout leaves its slot on the left: ${JSON.stringify(info)}`
      );
      assert(info.viewportOk, `${label} left-side flyout leaves the viewport`);
    }
  } finally {
    await main
      .evaluate(`window.__TAURI_INTERNALS__.invoke('hide_tray_menu')`)
      .catch(() => {});
    tray.close();
  }
}

export async function checkHelpMenus({ session, port, root }) {
  const catalogs = loadHelpCatalogs(root);
  const languages = Object.keys(catalogs);

  const tray = await openTrayHelp(session, port);
  try {
    for (const lang of languages) {
      for (const theme of THEMES) {
        await setState(session, { language: lang, theme });
        await waitState(tray, lang, theme, false);
        const labels = expectedLabels(catalogs[lang]);
        await waitFor(
          () =>
            tray.evaluate(
              `document.querySelector('[data-help-action="shortcuts"]')?.textContent?.includes(${JSON.stringify(labels.shortcuts)})`
            ),
          `tray Help translation ${lang}`
        );
        await measurePanel(
          tray,
          {
            mode: 'tray',
            expectedActions: TRAY_ACTIONS,
            expectedLabels: labels,
            theme,
            lang,
            checkLang: false,
            margin: 0,
            gapMin: 3,
            gapMax: 5,
          },
          `tray Help ${theme}/${lang}`
        );
      }
    }
  } finally {
    await session
      .evaluate(`window.__TAURI_INTERNALS__.invoke('hide_tray_menu')`)
      .catch(() => {});
    tray.close();
  }

  for (const lang of languages) {
    for (const theme of THEMES) {
      await setState(session, { language: lang, theme });
      await waitState(session, lang, theme, true);
      const menuHeightBefore = await openMoreHelp(session, `More Help ${theme}/${lang}`);
      try {
        await measurePanel(
          session,
          {
            mode: 'more',
            expectedActions: MORE_ACTIONS,
            expectedLabels: expectedLabels(catalogs[lang]),
            theme,
            lang,
            checkLang: true,
            margin: 8,
            gapMin: 1,
            gapMax: 3,
            menuHeightBefore,
          },
          `More Help ${theme}/${lang}`
        );
      } finally {
        await closeMoreMenus(session);
      }
    }
  }

  await checkMoreHelpHoverPath(session);
  await checkTrayLeftSide(session, port);
}
