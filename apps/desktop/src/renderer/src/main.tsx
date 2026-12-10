import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';

const root = ReactDOM.createRoot(document.getElementById('root')!);

// Reminder windows on other monitors load "#/reminder": a tiny page without Firebase.
if (window.location.hash.startsWith('#/reminder')) {
  void import('./Reminder').then(({ default: Reminder }) => {
    root.render(
      <React.StrictMode>
        <Reminder />
      </React.StrictMode>,
    );
  });
} else {
  void Promise.all([import('react-router-dom'), import('./App'), import('./auth')]).then(([{ HashRouter }, { default: App }, { AuthProvider }]) => {
    root.render(
      <React.StrictMode>
        <HashRouter>
          <AuthProvider>
            <App />
          </AuthProvider>
        </HashRouter>
      </React.StrictMode>,
    );
  });
}
