import { createContext, useContext, useState } from 'react';

export const LANGUAGES = [
  { code: 'en', native: 'English', enName: 'English' },
  { code: 'ms', native: 'Bahasa Melayu', enName: 'Malay' },
  { code: 'ta', native: 'தமிழ்', enName: 'Tamil' },
  { code: 'zh', native: '中文', enName: 'Mandarin' },
];

// Language + demo conversation state. In Phase 3+ this persists via Firebase.
const AppContext = createContext(null);

export function AppProvider({ children }) {
  const [language, setLanguage] = useState(null);
  const [conversation, setConversation] = useState([]);
  const [userName, setUserName] = useState('Aunty Mei');

  const addMessage = (role, text) =>
    setConversation((prev) => [...prev, { role, text, time: new Date().toISOString() }]);

  const clearConversation = () => setConversation([]);

  return (
    <AppContext.Provider
      value={{ language, setLanguage, conversation, addMessage, clearConversation, userName, setUserName }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  return useContext(AppContext);
}
