import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { ModalProvider } from './ModalContext.jsx';
import { EditorAuthProvider } from './context/EditorAuthContext.jsx';
import { LanguageProvider } from './context/LanguageContext.jsx';
import './index.css';

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <EditorAuthProvider>
      <LanguageProvider>
        <ModalProvider>
          <App />
        </ModalProvider>
      </LanguageProvider>
    </EditorAuthProvider>
  </React.StrictMode>
);
