import { createRoot } from 'react-dom/client';
import { installConfiguredApiFetch } from '../lib/api';
import AdminApp from './AdminApp';
import '../index.css';

installConfiguredApiFetch();

createRoot(document.getElementById('root')!).render(<AdminApp />);
