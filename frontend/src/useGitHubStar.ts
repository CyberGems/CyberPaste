import { useState } from 'react';
import { useTranslation } from 'react-i18next';

type StarState = 'idle' | 'busy' | 'starred' | 'opened' | 'error';

/**
 * GitHub star action shared by About, the title-bar menu and the tray.
 *
 * The labels come from the `githubStar` catalog keys, so the action speaks
 * every shipped language instead of the English/Spanish pair it used to carry.
 */
export function useGitHubStar(request: () => Promise<string>) {
  const { t } = useTranslation();
  const [state, setState] = useState<StarState>('idle');
  const giveStar = async () => {
    if (state === 'busy') return;
    setState('busy');
    try {
      setState((await request()) === 'starred' ? 'starred' : 'opened');
    } catch (error) {
      console.error(error);
      setState('error');
    }
  };
  return {
    giveStar,
    starState: state,
    starLabel: t(`githubStar.${state}`, { defaultValue: t('githubStar.idle') }),
  };
}
