import { createRoot } from 'react-dom/client';
import { App } from './app';
import '@/styles/page.css';
import '@/features/settings/settings-page.css';

createRoot(document.getElementById('root')!).render(<App />);
