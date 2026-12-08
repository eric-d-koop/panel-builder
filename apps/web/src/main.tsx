import { createRoot } from 'react-dom/client';
import '@fontsource/barlow/400.css'; import '@fontsource/barlow/600.css'; import '@fontsource/barlow/700.css';
import '@fontsource/barlow-condensed/600.css'; import '@fontsource/barlow-condensed/700.css';
import './style.css';
import { App } from './App';
createRoot(document.getElementById('root')!).render(<App />);
