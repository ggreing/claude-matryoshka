import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Screens } from './router';
import { screens } from './screens';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Screens screens={screens} />
  </StrictMode>,
);
