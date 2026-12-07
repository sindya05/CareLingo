import { createContext, useContext, useEffect, useState } from 'react';

export const LANGUAGES = [
  { code: 'en', native: 'English', enName: 'English' },
  { code: 'ms', native: 'Bahasa Melayu', enName: 'Malay' },
  { code: 'ta', native: 'தமிழ்', enName: 'Tamil' },
  { code: 'zh', native: '中文', enName: 'Mandarin' },
];

export const TEXT_SIZES = ['normal', 'large', 'xlarge']; // root font-size scale
const SIZE_PX = { normal: 17, large: 20, xlarge: 23 };

// Language + accessibility + demo conversation state.
const AppContext = createContext(null);

function applyTextSize(size) {
  document.documentElement.style.fontSize = (SIZE_PX[size] || SIZE_PX.normal) + 'px';
}

export function AppProvider({ children }) {
  const [language, setLanguageState] = useState(() => localStorage.getItem('cl_language') || 'en');
  const setLanguage = (lang) => {
    setLanguageState(lang);
    if (lang) localStorage.setItem('cl_language', lang);
  };

  // Accessibility preference: text size persists across refresh/login (localStorage)
  const [textSize, setTextSizeState] = useState(() => localStorage.getItem('cl_text_size') || 'normal');
  const setTextSize = (size) => {
    setTextSizeState(size);
    if (size) localStorage.setItem('cl_text_size', size);
    applyTextSize(size);
  };
  useEffect(() => { applyTextSize(textSize); }, []);

  const [conversation, setConversation] = useState([]);
  const [userName, setUserName] = useState('Aunty Mei');

  const addMessage = (role, text, card = null) =>
    setConversation((prev) => [...prev, card
      ? { role, text: '', card, time: new Date().toISOString() }
      : { role, text, time: new Date().toISOString() }]);

  const clearConversation = () => setConversation([]);

  return (
    <AppContext.Provider
      value={{ language, setLanguage, textSize, setTextSize, conversation, addMessage, clearConversation, userName, setUserName }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
