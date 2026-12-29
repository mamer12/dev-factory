import '@fontsource-variable/rubik';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './style.css';
import './chats.css';
import './routines.css';
import './board.css';
import './mail.css';
import './glass.css';
import { openOffice } from './store.ts';

createRoot(document.getElementById('root')!).render(<App />);
void openOffice();
