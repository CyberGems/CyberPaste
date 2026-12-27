// Runtime window-preloader checks for the desktop end-to-end run.
//
// Verifies that the hidden preloader window is warmed before any trigger, that
// Settings, About and the Viewer reveal it with the right localized card and
// then hide it once their window is visible, and that reusing an open window
// does not flash the preloader again.
import { attach, baseUrl, endpoint, waitFor } from './cdp.mjs';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// The reveal path is a warm IPC ack, so the card DOM must update right after
// the trigger. Locally it commits in ~35-55 ms; the 300 ms budget leaves room
// for a loaded Windows runner while still catching the old cold-create path.
// Native visibility is checked separately because building the target webview
// briefly blocks the Rust event loop that answers `is_visible`.
const PRELOADER_SHOW_BUDGET_MS = 300;
const PRELOADER_NATIVE_WAIT_MS = 5000;

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

export async function checkWindowPreloader({ session, port, clipId }) {
  const base = baseUrl(port);
  let pre = null;
  const isVisible = (label) => {
    const target = label === 'preloader' && pre ? pre : session;
    return target
      .evaluate(
        `window.__TAURI_INTERNALS__.invoke('plugin:window|is_visible', { label: ${JSON.stringify(label)} })`
      )
      .catch(() => null);
  };

  // The preloader webview is created hidden shortly after app start, so its
  // target must already exist before the first trigger.
  let preloaderTarget = null;
  await waitFor(
    async () => {
      const targets = await endpoint(base, '/json/list').catch(() => []);
      preloaderTarget =
        targets.find((target) => target.type === 'page' && target.url.includes('preloader.html')) ??
        null;
      return preloaderTarget;
    },
    'the warmed preloader window target',
    { timeoutMs: 15000 }
  );
  assert(
    preloaderTarget && new URL(preloaderTarget.url).searchParams.get('target') === 'main',
    `startup preloader target should be main: ${preloaderTarget?.url ?? 'missing'}`
  );

  pre = await attach(base, (target) => target.url.includes('preloader.html'), {
    timeoutMs: 10000,
    message: 'No preloader WebView target appeared',
  });

  const preloaderInfo = () =>
    pre.evaluate(`(() => {
      const card = document.querySelector('[role="status"]');
      const rect = card?.getBoundingClientRect();
      return {
        title: card?.querySelector('div.truncate')?.textContent ?? null,
        body: card?.querySelector('.text-muted-foreground')?.textContent ?? null,
        brand: document.querySelector('.brand-wordmark')?.textContent ?? null,
        width: rect ? Math.round(rect.width) : null,
        height: rect ? Math.round(rect.height) : null,
        theme: document.documentElement.className,
        lang: document.documentElement.lang,
      };
    })()`);

  const waitUntilVisible = async (label, wanted, timeoutMs) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if ((await isVisible(label)) === wanted) return true;
      await delay(15);
    }
    return false;
  };

  const waitForPreloaderBeforeTarget = async (targetLabel, timeoutMs) => {
    const probe = `(() => {
      const invoke = window.__TAURI_INTERNALS__.invoke;
      return Promise.all([
        invoke('plugin:window|is_visible', { label: 'preloader' }).catch(() => null),
        invoke('plugin:window|is_visible', { label: ${JSON.stringify(targetLabel)} }).catch(() => null),
      ]).then(([preloader, target]) => ({ preloader, target }));
    })()`;
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const state = await pre.evaluate(probe).catch(() => null);
      if (state?.preloader === true && state?.target !== true) return true;
      await delay(15);
    }
    return false;
  };

  assert(
    await waitUntilVisible('preloader', false, 8000),
    'the preloader should start hidden after the main window shows'
  );

  const cases = [
    {
      label: 'settings',
      title: 'Starting Settings…',
      trigger: async () => {
        const clicked = await session.evaluate(`(() => {
          const btn = document.querySelector('[data-el="full-titlebar"] button svg.lucide-settings')?.closest('button');
          if (!btn) return false;
          btn.click();
          return true;
        })()`);
        assert(clicked, 'the Settings button was not found in the full titlebar');
      },
    },
    {
      label: 'about',
      title: 'Starting About…',
      trigger: () =>
        session.evaluate(`window.__TAURI_INTERNALS__.invoke('open_about')`, false).catch(() => {}),
    },
    {
      label: 'image_viewer',
      title: 'Starting Viewer…',
      trigger: () =>
        session
          .evaluate(
            `window.__TAURI_INTERNALS__.invoke('open_image_viewer', { clipId: ${JSON.stringify(clipId)} })`,
            false
          )
          .catch(() => {}),
    },
  ];

  const waitForCard = async (title, timeoutMs) => {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const current = await pre
        .evaluate(`document.querySelector('[role="status"] div.truncate')?.textContent ?? null`)
        .catch(() => null);
      if (current === title) return true;
      await delay(15);
    }
    return false;
  };

  const timings = {};
  try {
    for (const item of cases) {
      const started = Date.now();
      await item.trigger();
      const cardShown = await waitForCard(item.title, PRELOADER_SHOW_BUDGET_MS);
      const cardElapsed = Date.now() - started;
      timings[item.label] = cardElapsed;
      assert(
        cardShown,
        `the preloader card should show for ${item.label} within ${PRELOADER_SHOW_BUDGET_MS}ms`
      );
      assert(
        cardElapsed <= PRELOADER_SHOW_BUDGET_MS,
        `the preloader card for ${item.label} took ${cardElapsed}ms (budget ${PRELOADER_SHOW_BUDGET_MS}ms)`
      );
      assert(
        await waitForPreloaderBeforeTarget(item.label, PRELOADER_NATIVE_WAIT_MS),
        `the preloader should be visible for ${item.label} before its window appears`
      );

      const info = await preloaderInfo();
      assert(
        info?.title === item.title,
        `${item.label} preloader title should be "${item.title}", got ${JSON.stringify(info?.title)}`
      );
      assert(
        info?.body === 'Preparing the workspace…',
        `${item.label} preloader body mismatch: ${JSON.stringify(info?.body)}`
      );
      assert(
        info?.brand === 'CyberPaste',
        `${item.label} preloader brand footer mismatch: ${JSON.stringify(info?.brand)}`
      );
      assert(
        info?.width === 340 && info?.height === 164,
        `${item.label} preloader card should be 340x164, got ${info?.width}x${info?.height}`
      );
      assert(
        info?.lang === 'en' && String(info?.theme).includes('preloader-window'),
        `${item.label} preloader language/theme mismatch: ${JSON.stringify(info)}`
      );

      await waitFor(
        async () =>
          (await isVisible(item.label)) === true && (await isVisible('preloader')) === false,
        `the ${item.label} window to replace the preloader`,
        { timeoutMs: 15000 }
      );

      if (item.label === 'about') {
        // Opening the already-open window again must not flash the preloader.
        await session
          .evaluate(`window.__TAURI_INTERNALS__.invoke('open_about')`, false)
          .catch(() => {});
        await delay(150);
        assert(
          (await isVisible('preloader')) === false,
          'reusing the open About window must not show the preloader'
        );
      }

      await session
        .evaluate(
          `window.__TAURI_INTERNALS__.invoke('plugin:window|close', { label: ${JSON.stringify(item.label)} }).catch(() => {})`
        )
        .catch(() => {});
      await waitFor(
        async () => (await isVisible(item.label)) !== true,
        `the ${item.label} window to close`,
        { timeoutMs: 8000 }
      );
      assert(
        await waitUntilVisible('preloader', false, 5000),
        `the preloader should hide after ${item.label} closes`
      );
    }
  } finally {
    pre.close();
    // The Settings click hides the main window; restore it for the checks that follow.
    await session
      .evaluate(`window.__TAURI_INTERNALS__.invoke('show_window').catch(() => {})`)
      .catch(() => {});
    await waitUntilVisible('main', true, 5000);
  }
  return timings;
}
