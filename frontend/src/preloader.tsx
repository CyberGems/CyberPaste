import ReactDOM from 'react-dom/client';
import './i18n/config';
import i18n from './i18n/config';
import './index.css';
import { resolveLanguage } from './hooks/useLanguage';
import { applyThemeToDocument } from './hooks/useTheme';
import { PreloaderWindow, readPreloaderParams } from './windows/PreloaderWindow';

const params = readPreloaderParams();

document.documentElement.classList.add('preloader-window');
applyThemeToDocument(params.theme, params.tint);
const language = resolveLanguage(params.language);
document.documentElement.lang = language;

const mount = () => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <PreloaderWindow initial={params} />
  );
};

void i18n.changeLanguage(language).catch(console.error).finally(mount);
