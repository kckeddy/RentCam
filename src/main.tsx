import { createRoot } from 'react-dom/client';
import { installConfiguredApiFetch } from './lib/api';
import App from './App.tsx';
import './index.css';

installConfiguredApiFetch();

createRoot(document.getElementById('root')!).render(<App />);
