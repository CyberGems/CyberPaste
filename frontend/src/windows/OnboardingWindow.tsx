import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  Check,
  ClipboardCheck,
  Copy,
  Grid2X2,
  Loader2,
  Rows,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useSettingsSnapshot } from '../hooks/useSettingsSnapshot';
import { resolveLanguage, useLanguage } from '../hooks/useLanguage';
import { LANGUAGES } from '../i18n/languages';
import { useTheme } from '../hooks/useTheme';
import { BrandIcon, BrandWordmark } from '../components/BrandIcon';
import { ThemeCard, type ThemeMode } from '../components/ThemeCard';
import { EnterGlyph, EscGlyph, useDialogFocusTrap } from '../components/ModalActions';
import { TINTS } from '../lib/tints';
import Tooltip from '../components/Tooltip';
import artwork from '../assets/sample-collection.png';
import './OnboardingWindow.css';

interface Draft {
  language: string;
  theme: ThemeMode;
  tint?: string;
  view_mode: 'compact' | 'full';
  step: number;
  include_samples: boolean;
}

type RetryAction = 'save' | 'ready' | 'skip' | 'finish';

const THEMES: ThemeMode[] = ['cyberpaste', 'dark', 'light', 'system'];
const LAST_STEP = 2;

function clampStep(step: unknown): number {
  const value = typeof step === 'number' && Number.isFinite(step) ? Math.trunc(step) : 0;
  return Math.min(LAST_STEP, Math.max(0, value));
}

// Radio options keep the app's button styling and support standard arrow keys.
function radioKeys(event: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  // Arrow navigation skips any disabled radio option.
  const options = [
    ...event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="radio"]:not(:disabled)'),
  ];
  const index = options.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return;
  event.preventDefault();
  const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
  const next = options[(index + direction + options.length) % options.length];
  next.focus();
  next.click();
}

export function OnboardingWindow() {
  const settings = useSettingsSnapshot();
  const { t } = useTranslation();
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const saveSeq = useRef(0);
  const retryActionRef = useRef<RetryAction>('save');
  const [error, setError] = useState(false);
  const [copyError, setCopyError] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [copied, setCopied] = useState(false);
  const [copying, setCopying] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shellRef = useRef<HTMLDivElement>(null);
  const shownRef = useRef(false);
  const readyPendingRef = useRef(false);
  const replay = settings?.onboarding_completed === true;
  const effectiveTheme = useTheme(
    draft?.theme ?? settings?.theme ?? 'cyberpaste',
    draft?.tint ?? settings?.tint
  );
  useLanguage(draft?.language ?? settings?.language);

  useEffect(() => {
    if (!settings || draftRef.current) return;
    const initial: Draft = {
      language: resolveLanguage(settings.language),
      theme: (THEMES.includes(settings.theme as ThemeMode)
        ? settings.theme
        : 'cyberpaste') as ThemeMode,
      tint: settings.tint,
      view_mode: settings.view_mode === 'full' ? 'full' : 'compact',
      step: settings.onboarding_completed ? 0 : clampStep(settings.onboarding_step),
      include_samples: settings.onboarding_samples !== false,
    };
    draftRef.current = initial;
    setDraft(initial);
  }, [settings]);

  const requestReady = useCallback(() => {
    if (shownRef.current || readyPendingRef.current) return;
    readyPendingRef.current = true;
    void invoke('onboarding_ready')
      .then(() => {
        shownRef.current = true;
      })
      .catch(() => {
        shownRef.current = false;
        retryActionRef.current = 'ready';
        setError(true);
      })
      .finally(() => {
        readyPendingRef.current = false;
      });
  }, []);

  useEffect(() => {
    if (!draft || shownRef.current) return;
    let cancelled = false;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (cancelled || !document.documentElement.classList.contains(effectiveTheme)) return;
        requestReady();
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [draft, effectiveTheme, requestReady]);

  const enqueueSave = useCallback((next: Draft) => {
    const id = ++saveSeq.current;
    setError(false);
    const pending = saveQueue.current
      .catch(() => undefined)
      .then(() => invoke<void>('save_onboarding_draft', { draft: next }));
    saveQueue.current = pending;
    return { pending, id };
  }, []);

  const update = useCallback(
    (patch: Partial<Draft>) => {
      if (!draftRef.current) return;
      const next = { ...draftRef.current, ...patch };
      if (patch.step !== undefined) next.step = clampStep(next.step);
      draftRef.current = next;
      // The local state changes first. Theme and language never wait for disk I/O.
      setDraft(next);
      setCopied(false);
      setCopyError(false);
      // Serialize full draft snapshots so rapid selections cannot save out of order.
      const { pending, id } = enqueueSave(next);
      void pending.catch(() => {
        if (id === saveSeq.current) {
          retryActionRef.current = 'save';
          setError(true);
        }
      });
    },
    [enqueueSave]
  );

  const flushDraft = useCallback(async () => {
    try {
      await saveQueue.current;
    } catch {
      if (!draftRef.current) throw new Error('No onboarding draft to save');
      // A previous draft write failed: retry with the latest values before
      // finishing or closing so the saved choices are never stale.
      await enqueueSave(draftRef.current).pending;
    }
  }, [enqueueSave]);

  const skip = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(false);
    try {
      await flushDraft();
      await invoke('dismiss_onboarding');
    } catch {
      retryActionRef.current = 'skip';
      setError(true);
      busyRef.current = false;
      setBusy(false);
    }
  }, [flushDraft]);

  const finish = useCallback(async () => {
    if (!draftRef.current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(false);
    try {
      if (replay) {
        await flushDraft();
      } else {
        // Persist the ready step before committing the profile and samples.
        const finalDraft = { ...draftRef.current, step: LAST_STEP };
        draftRef.current = finalDraft;
        setDraft(finalDraft);
        await enqueueSave(finalDraft).pending;
      }
      await invoke('finish_onboarding');
    } catch {
      retryActionRef.current = 'finish';
      setError(true);
      busyRef.current = false;
      setBusy(false);
    }
  }, [enqueueSave, flushDraft, replay]);

  const applyRetry = useCallback(() => {
    if (busyRef.current) return;
    const action = retryActionRef.current;
    if (action === 'ready') {
      setError(false);
      requestReady();
      return;
    }
    if (action === 'skip') {
      void skip();
      return;
    }
    if (action === 'finish') {
      void finish();
      return;
    }
    if (!draftRef.current) return;
    const { pending, id } = enqueueSave(draftRef.current);
    void pending.catch(() => {
      if (id === saveSeq.current) {
        retryActionRef.current = 'save';
        setError(true);
      }
    });
  }, [enqueueSave, finish, requestReady, skip]);

  const primaryAction = useCallback(() => {
    if (!draftRef.current || busyRef.current) return;
    if (draftRef.current.step < LAST_STEP) {
      update({ step: draftRef.current.step + 1 });
    } else {
      void finish();
    }
  }, [finish, update]);

  const handleEscape = useCallback(() => {
    if (!busyRef.current) void skip();
  }, [skip]);

  useDialogFocusTrap(shellRef, {
    enabled: Boolean(draft),
    initialFocus: 'none',
    onEscape: handleEscape,
  });

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        event.preventDefault();
        void skip();
      })
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [skip]);

  const draftStep = draft?.step;
  useEffect(() => {
    if (draftStep !== undefined) headingRef.current?.focus({ preventScroll: true });
  }, [draftStep]);

  const copyExample = async () => {
    setCopying(true);
    setCopyError(false);
    try {
      await invoke('write_clipboard_text', { text: t('onboarding.practiceText') });
      setCopied(true);
    } catch {
      setCopyError(true);
    } finally {
      setCopying(false);
    }
  };

  const handleShellKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.altKey ||
      event.nativeEvent.isComposing
    ) {
      return;
    }
    const target = event.target as HTMLElement | null;
    // A focused button, radio, checkbox or text field handles its own Enter.
    if (
      target?.closest(
        'button, a[href], input, textarea, select, [role="button"], [role="radio"], [contenteditable="true"]'
      )
    ) {
      return;
    }
    event.preventDefault();
    primaryAction();
  };

  if (!draft || !settings)
    return (
      <div
        className="onboarding-loading"
        role="dialog"
        aria-modal="true"
        aria-busy="true"
        aria-label={t('common.loading')}
      >
        <Loader2 size={22} className="animate-spin" aria-hidden="true" />
        <span>{t('common.loading')}</span>
      </div>
    );
  const titles = [
    t('onboarding.welcomeTitle'),
    t('onboarding.viewTitle'),
    t('onboarding.readyTitle'),
  ];
  const stepLabels = [
    t('onboarding.stepWelcome'),
    t('onboarding.stepView'),
    t('onboarding.stepReady'),
  ];
  const descriptions = [
    t('onboarding.welcomeDesc'),
    t(replay ? 'onboarding.viewReplayDesc' : 'onboarding.viewDesc'),
    t(replay ? 'onboarding.replayDesc' : 'onboarding.readyDesc'),
  ];

  return (
    <div
      ref={shellRef}
      className="onboarding-shell"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      aria-describedby="onboarding-description"
      data-onboarding-step={draft.step}
      onKeyDown={handleShellKeyDown}
    >
      <header className="onboarding-titlebar" data-tauri-drag-region>
        <div className="onboarding-brand" data-tauri-drag-region>
          <BrandIcon className="h-5 w-5 shrink-0 select-none" />
          <BrandWordmark />
        </div>
        <Tooltip label={t('onboarding.closeHint')} placement="bottom">
          <button
            type="button"
            className="onboarding-close"
            aria-label={t('onboarding.closeHint')}
            disabled={busy}
            onClick={() => void skip()}
          >
            <X size={18} />
          </button>
        </Tooltip>
      </header>
      <div className="onboarding-body">
        <aside className="onboarding-art">
          <img src={artwork} alt="" className="onboarding-illustration" />
          <div className="onboarding-local">
            <ShieldCheck size={17} aria-hidden="true" />
            <span>{t('onboarding.localNote')}</span>
          </div>
        </aside>
        <main className="onboarding-main" aria-busy={busy}>
          <nav className="onboarding-progress" aria-label={t('onboarding.progress')}>
            {titles.map((title, step) => (
              <button
                type="button"
                key={step}
                className="onboarding-progress-step"
                aria-current={step === draft.step ? 'step' : undefined}
                disabled={busy || step > draft.step}
                onClick={() => update({ step })}
                aria-label={t('onboarding.stepLabel', { step: step + 1, title })}
              >
                <span className={step <= draft.step ? 'is-reached' : ''}>
                  {step < draft.step ? <Check size={12} aria-hidden="true" /> : step + 1}
                </span>
                <em>{stepLabels[step]}</em>
                {step < titles.length - 1 && <i aria-hidden="true" />}
              </button>
            ))}
            <span className="onboarding-progress-text" aria-live="polite">
              {t('onboarding.stepOf', { step: draft.step + 1, total: titles.length })}
            </span>
          </nav>
          <fieldset
            className="onboarding-content custom-scrollbar"
            disabled={busy}
            key={draft.step}
            aria-label={titles[draft.step]}
          >
            <div className="onboarding-heading">
              <h1 id="onboarding-title" tabIndex={-1} ref={headingRef}>
                {titles[draft.step]}
              </h1>
              <p id="onboarding-description">{descriptions[draft.step]}</p>
            </div>
            {draft.step === 0 && (
              <>
                <div className="onboarding-group">
                  <span className="onboarding-group-label" id="onboarding-language-label">
                    {t('onboarding.languageLabel')}
                  </span>
                  <div
                    className="onboarding-language-grid"
                    role="radiogroup"
                    aria-labelledby="onboarding-language-label"
                    onKeyDown={radioKeys}
                  >
                    {LANGUAGES.map((language) => (
                      <button
                        type="button"
                        key={language.code}
                        role="radio"
                        aria-checked={draft.language === language.code}
                        tabIndex={draft.language === language.code ? 0 : -1}
                        className="onboarding-choice"
                        onClick={() => update({ language: language.code })}
                      >
                        <span lang={language.code}>{language.nativeName}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="onboarding-group">
                  <span className="onboarding-group-label" id="onboarding-theme-label">
                    {t('onboarding.themeLabel')}
                  </span>
                  <div
                    className="onboarding-themes"
                    role="radiogroup"
                    aria-labelledby="onboarding-theme-label"
                    onKeyDown={radioKeys}
                  >
                    {THEMES.map((theme) => (
                      <ThemeCard
                        key={theme}
                        mode={theme}
                        caption={
                          theme === 'cyberpaste' ? 'CyberPaste' : t(`onboarding.theme_${theme}`)
                        }
                        selected={draft.theme === theme}
                        onSelect={(theme) => update({ theme })}
                        cardWidth={88}
                        tabIndex={draft.theme === theme ? 0 : -1}
                      />
                    ))}
                  </div>
                </div>
                <div className="onboarding-group">
                  <span className="onboarding-group-label" id="onboarding-tint-label">
                    {t('settings.tintTitle')}
                  </span>
                  <div
                    className="onboarding-tints"
                    role="radiogroup"
                    aria-labelledby="onboarding-tint-label"
                    onKeyDown={radioKeys}
                  >
                    {TINTS.map((tint) => (
                      <Tooltip key={tint.id} label={t(`settings.tints.${tint.id}`)} placement="top">
                        <button
                          type="button"
                          role="radio"
                          aria-checked={(draft.tint ?? 'cyan') === tint.id}
                          aria-label={t(`settings.tints.${tint.id}`)}
                          tabIndex={(draft.tint ?? 'cyan') === tint.id ? 0 : -1}
                          className="onboarding-tint"
                          onClick={() => update({ tint: tint.id })}
                        >
                          <span
                            aria-hidden="true"
                            className="onboarding-tint-dot"
                            style={{
                              background:
                                effectiveTheme === 'light'
                                  ? `hsl(${tint.light.hsl})`
                                  : `hsl(${tint.cyberpaste.hsl})`,
                            }}
                          />
                          <Check
                            size={13}
                            aria-hidden="true"
                            className={
                              (draft.tint ?? 'cyan') === tint.id
                                ? 'choice-check'
                                : 'choice-check is-hidden'
                            }
                          />
                        </button>
                      </Tooltip>
                    ))}
                  </div>
                </div>
              </>
            )}
            {draft.step === 1 && (
              <>
                <div
                  className="onboarding-view-choices"
                  role="radiogroup"
                  aria-label={t('onboarding.viewLabel')}
                  onKeyDown={radioKeys}
                >
                  {(['compact', 'full'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={draft.view_mode === mode}
                      tabIndex={draft.view_mode === mode ? 0 : -1}
                      className="onboarding-view-choice"
                      onClick={() => update({ view_mode: mode })}
                    >
                      <span className="onboarding-view-label">
                        {mode === 'compact' ? (
                          <Rows size={17} aria-hidden="true" />
                        ) : (
                          <Grid2X2 size={17} aria-hidden="true" />
                        )}
                        <span>{t(`onboarding.view_${mode}`)}</span>
                        <Check
                          size={15}
                          aria-hidden="true"
                          className={
                            draft.view_mode === mode ? 'choice-check' : 'choice-check is-hidden'
                          }
                        />
                      </span>
                      <span
                        className="onboarding-view-schematic"
                        aria-hidden="true"
                        data-preview-mode={mode}
                      >
                        <span className="onboarding-sketch-window">
                          <span className="onboarding-sketch-toolbar">
                            <i />
                            <i />
                            <i />
                          </span>
                          <span className="onboarding-sketch-search" />
                          <span className="onboarding-sketch-clips">
                            {Array.from({ length: mode === 'compact' ? 4 : 6 }, (_, index) => (
                              <span className="onboarding-sketch-clip" key={index}>
                                <i />
                                <i />
                              </span>
                            ))}
                          </span>
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                {!replay && (
                  <label className="onboarding-samples">
                    <input
                      type="checkbox"
                      checked={draft.include_samples}
                      onChange={(event) => update({ include_samples: event.target.checked })}
                    />
                    <span>
                      <strong>{t('onboarding.samplesTitle')}</strong>
                      <small>{t('onboarding.samplesDesc')}</small>
                    </span>
                  </label>
                )}
              </>
            )}
            {draft.step === 2 && (
              <>
                <div className="onboarding-shortcut">
                  <ClipboardCheck size={23} aria-hidden="true" />
                  <div>
                    <span>{t('onboarding.openShortcut')}</span>
                    <kbd>{settings.hotkey}</kbd>
                  </div>
                </div>
                <div className="onboarding-practice">
                  <code>{t('onboarding.practiceText')}</code>
                  <button
                    type="button"
                    className="onboarding-copy"
                    disabled={copying}
                    onClick={() => void copyExample()}
                  >
                    {copied ? (
                      <Check size={16} aria-hidden="true" />
                    ) : (
                      <Copy size={16} aria-hidden="true" />
                    )}
                    {t(copied ? 'onboarding.copied' : 'onboarding.copyExample')}
                  </button>
                </div>
                <p className="onboarding-hint" role="status">
                  {copyError
                    ? t('onboarding.copyError')
                    : t(
                        copied
                          ? replay
                            ? 'onboarding.copiedReplayHint'
                            : 'onboarding.copiedHint'
                          : 'onboarding.practiceHint'
                      )}
                </p>
                <p className="onboarding-capture-note">
                  <ShieldCheck size={15} aria-hidden="true" />
                  {t(replay ? 'onboarding.replayNote' : 'onboarding.captureNote')}
                </p>
              </>
            )}
          </fieldset>
          {error && (
            <div className="onboarding-error" role="alert">
              {t('onboarding.saveError')}
              <button type="button" disabled={busy} onClick={applyRetry}>
                {t('onboarding.retry')}
              </button>
            </div>
          )}
          <footer className="onboarding-footer">
            <button
              type="button"
              className="onboarding-skip"
              disabled={busy}
              onClick={() => void skip()}
            >
              {t('onboarding.skip')}
              {!busy && (
                <span aria-hidden="true">
                  <EscGlyph compact />
                </span>
              )}
            </button>
            <div className="onboarding-footer-actions">
              <button
                type="button"
                className="onboarding-back"
                disabled={draft.step === 0 || busy}
                onClick={() => update({ step: draft.step - 1 })}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                {t('onboarding.back')}
              </button>
              <button
                type="button"
                className="onboarding-next"
                disabled={busy}
                onClick={primaryAction}
              >
                {t(
                  busy
                    ? 'onboarding.saving'
                    : draft.step < LAST_STEP
                      ? 'onboarding.next'
                      : replay
                        ? 'common.close'
                        : 'onboarding.getStarted'
                )}
                {!busy && (
                  <span aria-hidden="true">
                    <EnterGlyph compact />
                  </span>
                )}
              </button>
            </div>
          </footer>
        </main>
      </div>
    </div>
  );
}
