import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import './nxSelect.css';   // 드롭다운 목록 모양 (HR 공통 디자인, 2026-12-16)
import './nxSelect';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);