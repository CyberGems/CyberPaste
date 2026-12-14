import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { useTranslation } from 'react-i18next';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ClipboardCheck,
  Copy,
  Grid2X2,
  Languages,
  Loader2,
  Rows,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { useSettingsSnapshot } from '../hooks/useSettingsSnapshot';
import { resolveLanguage, useLanguage } from '../hooks/useLanguage';
import { LANGUAGES } from '../i18n/languages';
import { useTheme } from '../hooks/useTheme';
import { ThemeCard, type ThemeMode } from '../components/ThemeCard';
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

const THEMES: ThemeMode[] = ['cyberpaste', 'dark', 'light', 'system'];

// Radio options keep the app's button styling and support standard arrow keys.
function radioKeys(event: KeyboardEvent<HTMLDivElement>) {
  if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
  // Disabled options are skipped: on the gray theme the tint row cannot be
  // chosen, and a click on a disabled button does nothing, so stepping on one
  // would swallow the arrow key.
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
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [copied, setCopied] = useState(false);
  const [copying, setCopying] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownRef = useRef(false);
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
      // Older drafts saved the ready step as 2; it now resumes on the view
      // step and continues to ready from there.
      step: settings.onboarding_completed ? 0 : Math.min(3, settings.onboarding_step ?? 0),
      include_samples: settings.onboarding_samples !== false,
    };
    draftRef.current = initial;
    setDraft(initial);
  }, [settings]);

  useEffect(() => {
    if (!draft || shownRef.current) return;
    let cancelled = false;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        if (cancelled || !document.documentElement.classList.contains(effectiveTheme)) return;
        shownRef.current = true;
        void invoke('onboarding_ready').catch(() => {
          shownRef.current = false;
          setError(true);
        });
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, [draft, effectiveTheme]);

  const update = useCallback((patch: Partial<Draft>) => {
    if (!draftRef.current) return;
    const next = { ...draftRef.current, ...patch };
    draftRef.current = next;
    // The local state changes first. Theme and language never wait for disk I/O.
    setDraft(next);
    setError(false);
    setCopied(false);
    // Serialize full draft snapshots so rapid selections cannot save out of order.
    const pending = saveQueue.current
      .catch(() => undefined)
      .then(() => invoke<void>('save_onboarding_draft', { draft: next }));
    saveQueue.current = pending;
    void pending.catch(() => setError(true));
  }, []);

  const close = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await saveQueue.current;
      await invoke('dismiss_onboarding');
    } catch {
      setError(true);
      busyRef.current = false;
      setBusy(false);
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    void getCurrentWindow()
      .onCloseRequested((event) => {
        event.preventDefault();
        void close();
      })
      .then((unlisten) => {
        if (disposed) unlisten();
        else stop = unlisten;
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [close]);

  const draftStep = draft?.step;
  useEffect(() => {
    if (draftStep !== undefined) headingRef.current?.focus({ preventScroll: true });
  }, [draftStep]);

  const finish = async () => {
    if (!draftRef.current || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    setError(false);
    try {
      // Persist even an unchanged/previously failed final choice before finishing.
      update({ step: 3 });
      await saveQueue.current;
      await invoke('finish_onboarding');
    } catch {
      setError(true);
      busyRef.current = false;
      setBusy(false);
    }
  };

  const copyExample = async () => {
    setCopying(true);
    try {
      await invoke('write_clipboard_text', { text: t('onboarding.practiceText') });
      setCopied(true);
    } catch {
      setError(true);
    } finally {
      setCopying(false);
    }
  };

  if (!draft || !settings)
    return (
      <div className="onboarding-loading" role="status" aria-busy="true">
        <Loader2 size={22} className="animate-spin" aria-hidden="true" />
        <span>{t('common.loading')}</span>
      </div>
    );
  const titles = [
    t('onboarding.languageTitle'),
    t('onboarding.appearanceTitle'),
    t('onboarding.viewTitle'),
    t('onboarding.readyTitle'),
  ];
  const descriptions = [
    t('onboarding.languageDesc'),
    t('onboarding.appearanceDesc'),
    t('onboarding.viewDesc'),
    t(replay ? 'onboarding.replayDesc' : 'onboarding.readyDesc'),
  ];

  return (
    <div
      className="onboarding-shell"
      data-onboarding-step={draft.step}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !busy) {
          event.preventDefault();
          void close();
        }
      }}
    >
      <header className="onboarding-titlebar" data-tauri-drag-region>
        <div className="onboarding-brand" data-tauri-drag-region>
          <img src="/logo.png" alt="" />
          CyberPaste
        </div>
        <Tooltip label={t('onboarding.closeHint')} placement="bottom">
          <button
            type="button"
            className="onboarding-close"
            aria-label={t('onboarding.closeHint')}
            disabled={busy}
            onClick={() => void close()}
          >
            <X size={18} />
          </button>
        </Tooltip>
      </header>
      <div className="onboarding-body">
        <aside className="onboarding-art">
          <div className="onboarding-art-caption">
            <span>
              <Sparkles size={15} />
              {t('onboarding.eyebrow')}
            </span>
            <h2>{t('onboarding.heroTitle')}</h2>
            <p>{t('onboarding.heroDesc')}</p>
          </div>
          <img src={artwork} alt="" className="onboarding-illustration" />
          <div className="onboarding-local">
            <ShieldCheck size={17} />
            <span>{t('onboarding.localNote')}</span>
          </div>
        </aside>
        <main className="onboarding-main" aria-busy={busy}>
          <nav className="onboarding-progress" aria-label={t('onboarding.progress')}>
            {titles.map((_, step) => (
              <button
                type="button"
                key={step}
                aria-current={step === draft.step ? 'step' : undefined}
                disabled={busy || step > draft.step}
                onClick={() => update({ step })}
                aria-label={t('onboarding.stepLabel', { step: step + 1, title: titles[step] })}
              >
                <span className={step <= draft.step ? 'is-reached' : ''}>
                  {step < draft.step ? <Check size={12} /> : step + 1}
                </span>
                <i aria-hidden="true" />
              </button>
            ))}
            <span className="onboarding-progress-text">
              {t('onboarding.stepOf', { step: draft.step + 1, total: titles.length })}
            </span>
          </nav>
          <fieldset
            className="onboarding-content"
            disabled={busy}
            key={draft.step}
            aria-label={titles[draft.step]}
          >
            <div className="onboarding-heading">
              <h1 tabIndex={-1} ref={headingRef}>
                {titles[draft.step]}
              </h1>
              <p>{descriptions[draft.step]}</p>
            </div>
            {draft.step === 0 && (
              <>
                <div
                  className="onboarding-language-grid"
                  role="radiogroup"
                  aria-label={t('onboarding.languageTitle')}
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
                      <Languages size={19} />
                      <span lang={language.code}>{language.nativeName}</span>
                      <Check
                        size={16}
                        className={
                          draft.language === language.code
                            ? 'choice-check'
                            : 'choice-check is-hidden'
                        }
                      />
                    </button>
                  ))}
                </div>
                <p className="onboarding-hint">{t('onboarding.languageHint')}</p>
              </>
            )}
            {draft.step === 1 && (
              <>
                <div
                  className="onboarding-themes"
                  role="radiogroup"
                  aria-label={t('onboarding.themeLabel')}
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
                <div
                  className="onboarding-tints"
                  role="radiogroup"
                  aria-label={t('settings.tintTitle')}
                  onKeyDown={radioKeys}
                >
                  {TINTS.map((tint) => (
                    <button
                      key={tint.id}
                      type="button"
                      role="radio"
                      aria-checked={(draft.tint ?? 'cyan') === tint.id}
                      aria-label={t(`settings.tints.${tint.id}`)}
                      disabled={draft.theme === 'dark'}
                      tabIndex={(draft.tint ?? 'cyan') === tint.id ? 0 : -1}
                      className="onboarding-tint"
                      onClick={() => update({ tint: tint.id })}
                    >
                      <span
                        aria-hidden="true"
                        className="onboarding-tint-dot"
                        style={{
                          background:
                            draft.theme === 'light'
                              ? `hsl(${tint.light.hsl})`
                              : `hsl(${tint.cyberpaste.hsl})`,
                        }}
                      />
                      <span className="onboarding-tint-name">{t(`settings.tints.${tint.id}`)}</span>
                      <Check
                        size={13}
                        className={
                          (draft.tint ?? 'cyan') === tint.id
                            ? 'choice-check'
                            : 'choice-check is-hidden'
                        }
                      />
                    </button>
                  ))}
                </div>
              </>
            )}
            {draft.step === 2 && (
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
                        {mode === 'compact' ? <Rows size={17} /> : <Grid2X2 size={17} />}
                        <span>{t(`onboarding.view_${mode}`)}</span>
                        <Check
                          size={15}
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
              </>
            )}
            {draft.step === 3 && (
              <>
                <div className="onboarding-shortcut">
                  <ClipboardCheck size={23} />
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
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    {t(copied ? 'onboarding.copied' : 'onboarding.copyExample')}
                  </button>
                </div>
                <p className="onboarding-hint" role="status">
                  {t(
                    copied
                      ? replay
                        ? 'onboarding.copiedReplayHint'
                        : 'onboarding.copiedHint'
                      : 'onboarding.practiceHint'
                  )}
                </p>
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
                <p className="onboarding-capture-note">
                  <ShieldCheck size={15} />
                  {t(replay ? 'onboarding.replayNote' : 'onboarding.captureNote')}
                </p>
              </>
            )}
          </fieldset>
          {error && (
            <div className="onboarding-error" role="alert">
              {t('onboarding.saveError')}
              <button type="button" onClick={() => update({})}>
                {t('onboarding.retry')}
              </button>
            </div>
          )}
          <footer className="onboarding-footer">
            <button
              type="button"
              className="onboarding-back"
              disabled={draft.step === 0 || busy}
              onClick={() => update({ step: draft.step - 1 })}
            >
              <ArrowLeft size={16} />
              {t('onboarding.back')}
            </button>
            <button
              type="button"
              className="onboarding-next"
              disabled={busy}
              onClick={() => (draft.step < 3 ? update({ step: draft.step + 1 }) : void finish())}
            >
              {t(
                busy
                  ? 'onboarding.saving'
                  : draft.step < 3
                    ? 'onboarding.continue'
                    : replay
                      ? 'onboarding.done'
                      : 'onboarding.start'
              )}
              <ArrowRight size={17} />
            </button>
          </footer>
        </main>
      </div>
    </div>
  );
}
