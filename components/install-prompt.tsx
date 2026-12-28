'use client';

import React, { useEffect, useState } from 'react';

type Prompt = Event & { prompt: () => Promise<void> };

export default function InstallPrompt() {
  const [event, setEvent] = useState<Prompt | null>(null);
  useEffect(() => {
    const tangkap = (e: Event) => { e.preventDefault(); setEvent(e as Prompt); };
    window.addEventListener('beforeinstallprompt', tangkap);
    return () => window.removeEventListener('beforeinstallprompt', tangkap);
  }, []);
  if (!event) return null;
  return (
    <div className="fixed bottom-3 left-3 right-3 z-50 max-w-sm mx-auto flex items-center gap-3 p-3 rounded-lg bg-zinc-900 text-white text-xs shadow-lg">
      <img src="https://files.catbox.moe/mel2kc.webp" alt="" className="w-10 h-10 rounded" />
      <span className="flex-1">Pasang aplikasi Nexray</span>
      <button onClick={() => { void event.prompt(); setEvent(null); }} className="font-bold">Pasang</button>
      <button onClick={() => setEvent(null)} aria-label="Tutup">✕</button>
    </div>
  );
}
