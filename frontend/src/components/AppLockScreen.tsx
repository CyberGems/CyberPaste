import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, Lock, X } from 'lucide-react';
import type { AppLockStatus } from '../types';
import { formatRecoveryKeyInput } from '../utils/appLock';
import { useDelegatedTextFieldContextMenu } from '../hooks/useTextFieldContextMenu';
import { ContextMenu } from './ContextMenu';
import Tooltip from './Tooltip';

function errorMessage(err: unknown, t: (key: string) => string, recovery: boolean): string {
  const text = typeof err === 'string' ? err : err instanceof Error ? err.message : String(err);
  if (text.includes('APP_LOCK_RATE_LIMITED')) return t('appLock.errors.rateLimited');
  if (text.includes('APP_LOCK_NO_RECOVERY_KEY')) return t('appLock.errors.noRecoveryKey');
  if (text.includes('APP_LOCK_INVALID_SECRET')) {
    return recovery ? t('appLock.errors.invalidRecovery') : t('appLock.errors.invalid');
  }
  if (text.includes('APP_LOCK_WEAK_SECRET')) return t('appLock.errors.weak');
  if (text.includes('APP_LOCK_CONFIRM_MISMATCH') || text.includes('APP_LOCK_MISMATCH')) {
    return t('appLock.errors.mismatch');
  }
  if (text.includes('APP_LOCK_NOT_ENABLED')) return t('appLock.errors.notEnabled');
  return t('appLock.errors.generic');
}

export function AppLockScreen({
  status,
  onUnlocked,
}: {
  status: AppLockStatus;
  onUnlocked: (next: AppLockStatus) => void;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const [secret, setSecret] = useState('');
  const [showSecret, setShowSecret] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lockoutMs, setLockoutMs] = useState(status.lockout_remaining_ms);
  const [showForgot, setShowForgot] = useState(false);
  const [recoveryKey, setRecoveryKey] = useState('');
  const [newSecret, setNewSecret] = useState('');
  const [newConfirm, setNewConfirm] = useState('');

  const isPin = status.mode !== 'password';
  const secretMismatch = newSecret.length > 0 && newConfirm.length > 0 && newSecret !== newConfirm;
  const textFieldMenu = useDelegatedTextFieldContextMenu();
  const lockedOut = lockoutMs > 0;
  const lockoutSecs = Math.ceil(lockoutMs / 1000);
  const lockoutActive = lockoutMs > 0;

  useEffect(() => {
    setLockoutMs(status.lockout_remaining_ms);
  }, [status.lockout_remaining_ms]);

  useEffect(() => {
    if (!lockoutActive) return;
    const timer = window.setInterval(() => {
      setLockoutMs((prev) => Math.max(0, prev - 250));
    }, 250);
    return () => window.clearInterval(timer);
  }, [lockoutActive]);

  const focusInput = useCallback(() => {
    const input = inputRef.current;
    if (!input || input.disabled) return;
    input.focus({ preventScroll: true });
    const caretPosition = input.value.length;
    input.setSelectionRange(caretPosition, caretPosition);
  }, []);

  useEffect(() => {
    const ids = [0, 80, 240, 500].map((delay) => window.setTimeout(focusInput, delay));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [focusInput, showForgot, status.mode]);

  useEffect(() => {
    const focusAfterActivation = () => {
      focusInput();
      window.setTimeout(focusInput, 80);
    };
    const unlisten = listen('tauri://focus', focusAfterActivation);
    window.addEventListener('focus', focusAfterActivation);
    document.addEventListener('visibilitychange', focusAfterActivation);
    return () => {
      unlisten.then((cleanup) => cleanup());
      window.removeEventListener('focus', focusAfterActivation);
      document.removeEventListener('visibilitychange', focusAfterActivation);
    };
  }, [focusInput]);

  useEffect(() => {
    if (showForgot || busy || lockedOut || !error) return;
    const ids = [0, 80].map((delay) => window.setTimeout(focusInput, delay));
    return () => ids.forEach((id) => window.clearTimeout(id));
  }, [busy, error, focusInput, lockedOut, showForgot]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      invoke('hide_window').catch(console.error);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const submitUnlock = async () => {
    if (busy || lockedOut || !secret.trim()) return;
    setBusy(true);
    setError('');
    try {
      const next = await invoke<AppLockStatus>('unlock_app', { secret });
      setSecret('');
      onUnlocked(next);
    } catch (err) {
      setSecret('');
      setError(errorMessage(err, t, false));
      try {
        const latest = await invoke<AppLockStatus>('get_app_lock_status');
        setLockoutMs(latest.lockout_remaining_ms);
      } catch {
        /* ignore */
      }
    } finally {
      setBusy(false);
    }
  };

  const submitRecover = async () => {
    if (busy || lockedOut || !recoveryKey.trim() || !newSecret.trim()) return;
    setBusy(true);
    setError('');
    try {
      const next = await invoke<AppLockStatus>('recover_app_lock', {
        recoveryKey,
        newSecret,
        confirm: newConfirm,
        mode: status.mode,
      });
      setRecoveryKey('');
      setNewSecret('');
      setNewConfirm('');
      setShowForgot(false);
      onUnlocked(next);
    } catch (err) {
      setError(errorMessage(err, t, true));
      try {
        const latest = await invoke<AppLockStatus>('get_app_lock_status');
        setLockoutMs(latest.lockout_remaining_ms);
      } catch {
        /* ignore */
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      data-tauri-drag-region
      className="absolute inset-0 z-[220] flex select-none flex-col bg-background/[0.80] backdrop-blur-xl"
      onContextMenu={textFieldMenu.onContextMenu}
      onCopy={(e) => {
        const target = e.target as HTMLElement | null;
        if (target?.closest('input, textarea')) return;
        e.preventDefault();
      }}
    >
      <div
        data-tauri-drag-region
        className="relative flex h-11 w-full shrink-0 select-none items-center justify-between px-3"
      >
        <div data-tauri-drag-region className="min-h-full min-w-0 flex-1 self-stretch" />
        <Tooltip label={t('appLock.close')} placement="bottom">
          <button
            type="button"
            onClick={() => invoke('hide_window').catch(console.error)}
            aria-label={t('appLock.close')}
            className="no-drag flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          >
            <X size={17} />
          </button>
        </Tooltip>
      </div>
      <div
        data-tauri-drag-region
        className="flex min-h-0 flex-1 flex-col items-center justify-center px-8 pb-11"
      >
        <div
          data-tauri-drag-region
          className="mb-5 flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/30 bg-primary/10 shadow-[0_0_24px_rgba(var(--primary-rgb),0.28)]"
        >
          <Lock size={22} className="pointer-events-none text-primary" />
        </div>
        <h1 data-tauri-drag-region className="text-lg font-semibold tracking-tight text-foreground">
          {showForgot ? t('appLock.forgotTitle') : t('appLock.unlockTitle')}
        </h1>
        <p
          data-tauri-drag-region
          className="mt-1.5 max-w-sm text-center text-xs leading-relaxed text-muted-foreground"
        >
          {showForgot ? t('appLock.forgotBody') : t('appLock.unlockSubtitle')}
        </p>

        {showForgot ? (
          <form
            className="no-drag mt-6 w-full max-w-xs"
            onSubmit={(e) => {
              e.preventDefault();
              void submitRecover();
            }}
          >
            <label className="sr-only" htmlFor="app-lock-recovery">
              {t('appLock.recoveryKey')}
            </label>
            <div className="lock-field">
              <input
                id="app-lock-recovery"
                ref={inputRef}
                type="text"
                autoFocus
                autoComplete="off"
                spellCheck={false}
                value={recoveryKey}
                disabled={busy || lockedOut}
                onChange={(e) => {
                  setRecoveryKey(formatRecoveryKeyInput(e.target.value));
                  setError('');
                }}
                placeholder={t('appLock.recoveryKeyPlaceholder')}
                className="no-drag w-full select-text px-3 py-2.5 text-center font-mono text-sm tracking-wide text-foreground placeholder:font-sans placeholder:tracking-normal"
              />
              <span className="lock-underline" aria-hidden="true" />
            </div>
            <p className="mt-3 text-center text-[11px] text-muted-foreground">
              {t('appLock.setNewSecret')}
            </p>
            <div className="lock-field mt-2">
              <input
                type={showSecret ? 'text' : 'password'}
                inputMode={isPin ? 'numeric' : 'text'}
                autoComplete="off"
                spellCheck={false}
                value={newSecret}
                disabled={busy || lockedOut}
                onChange={(e) => {
                  const next = isPin
                    ? e.target.value.replace(/\D/g, '').slice(0, 8)
                    : e.target.value;
                  setNewSecret(next);
                  setError('');
                }}
                placeholder={isPin ? t('appLock.pinPlaceholder') : t('appLock.passwordPlaceholder')}
                className="no-drag w-full select-text px-3 py-2 text-center text-sm text-foreground"
              />
              <span className="lock-underline" aria-hidden="true" />
            </div>
            <div className={`lock-field mt-2 ${secretMismatch ? 'has-error' : ''}`}>
              <input
                type={showSecret ? 'text' : 'password'}
                autoComplete="off"
                spellCheck={false}
                value={newConfirm}
                disabled={busy || lockedOut}
                onChange={(e) => {
                  const next = isPin
                    ? e.target.value.replace(/\D/g, '').slice(0, 8)
                    : e.target.value;
                  setNewConfirm(next);
                  setError('');
                }}
                placeholder={t('settings.appLockConfirmSecret')}
                aria-invalid={secretMismatch}
                aria-describedby={secretMismatch ? 'app-lock-recovery-mismatch' : undefined}
                className="no-drag w-full select-text px-3 py-2 text-center text-sm text-foreground"
              />
              <span className="lock-underline" aria-hidden="true" />
            </div>

            {secretMismatch && (
              <p
                id="app-lock-recovery-mismatch"
                role="alert"
                className="mt-2 text-center text-xs text-destructive"
              >
                {t('appLock.errors.mismatch')}
              </p>
            )}

            {lockedOut ? (
              <p role="alert" className="mt-3 text-center text-xs text-warning">
                {t('appLock.tryAgainIn', { seconds: lockoutSecs })}
              </p>
            ) : error ? (
              <p role="alert" className="mt-3 text-center text-xs text-destructive">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={
                busy ||
                lockedOut ||
                !recoveryKey.trim() ||
                !newSecret.trim() ||
                newSecret !== newConfirm
              }
              className="no-drag mt-4 w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {busy ? t('appLock.recovering') : t('appLock.recover')}
            </button>
            <button
              type="button"
              className="no-drag mt-3 w-full text-[11px] text-muted-foreground hover:text-foreground"
              onClick={() => {
                setShowForgot(false);
                setError('');
                setRecoveryKey('');
                setNewSecret('');
                setNewConfirm('');
              }}
            >
              {t('appLock.forgotBack')}
            </button>
          </form>
        ) : (
          <form
            className="no-drag mt-6 w-full max-w-xs"
            onSubmit={(e) => {
              e.preventDefault();
              void submitUnlock();
            }}
          >
            <label className="sr-only" htmlFor="app-lock-secret">
              {isPin ? t('appLock.pin') : t('appLock.password')}
            </label>
            <div className="lock-field">
              <input
                id="app-lock-secret"
                ref={inputRef}
                type={showSecret ? 'text' : 'password'}
                inputMode={isPin ? 'numeric' : 'text'}
                autoFocus
                autoComplete="off"
                spellCheck={false}
                value={secret}
                disabled={busy || lockedOut}
                onChange={(e) => {
                  const next = isPin
                    ? e.target.value.replace(/\D/g, '').slice(0, 8)
                    : e.target.value;
                  setSecret(next);
                  setError('');
                }}
                placeholder={isPin ? t('appLock.pinPlaceholder') : t('appLock.passwordPlaceholder')}
                className="no-drag w-full select-text py-2.5 pl-3 pr-10 text-center text-sm tracking-[0.18em] text-foreground placeholder:tracking-normal [&::-ms-clear]:hidden [&::-ms-reveal]:hidden"
              />
              <button
                type="button"
                onClick={() => setShowSecret((v) => !v)}
                className="no-drag absolute right-2.5 top-1/2 z-10 -translate-y-1/2 text-foreground/75 hover:text-foreground"
                tabIndex={-1}
                aria-label={showSecret ? t('appLock.hideSecret') : t('appLock.showSecret')}
              >
                {showSecret ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
              <span className="lock-underline" aria-hidden="true" />
            </div>

            {lockedOut ? (
              <p role="alert" className="mt-3 text-center text-xs text-warning">
                {t('appLock.tryAgainIn', { seconds: lockoutSecs })}
              </p>
            ) : error ? (
              <p role="alert" className="mt-3 text-center text-xs text-destructive">
                {error}
              </p>
            ) : null}

            <button
              type="submit"
              disabled={busy || lockedOut || !secret.trim()}
              className="no-drag mt-4 w-full rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {busy ? t('appLock.unlocking') : t('appLock.unlock')}
            </button>
          </form>
        )}

        {!showForgot && (
          <button
            type="button"
            className="no-drag mt-4 text-[11px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => {
              setShowForgot(true);
              setError('');
              setSecret('');
            }}
          >
            {t('appLock.forgotSecret')}
          </button>
        )}
      </div>
      {textFieldMenu.menuPos && (
        <ContextMenu
          x={textFieldMenu.menuPos.x}
          y={textFieldMenu.menuPos.y}
          options={textFieldMenu.options}
          onClose={textFieldMenu.closeMenu}
        />
      )}
    </div>
  );
}
