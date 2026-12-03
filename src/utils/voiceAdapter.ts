// Modular Voice Assistant & Bolna.ai-ready integration layer.
// Core application runs entirely with browser Web Speech APIs when available
// and gracefully falls back without requiring Bolna or any paid voice API.

import { getSupabaseClient } from '../services/supabase';

export interface VoiceRecognitionCallbacks {
  onTranscript: (text: string, isFinal: boolean) => void;
  onError: (message: string) => void;
  onEnd: () => void;
}

export interface VoiceProviderAdapter {
  readonly id: 'browser-web-speech' | 'bolna-future';
  readonly displayName: string;
  isAvailable(): boolean;
  startListening(callbacks: VoiceRecognitionCallbacks): () => void;
  speak?(text: string): void;
  stopSpeaking?(): void;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export const browserVoiceAdapter: VoiceProviderAdapter = {
  id: 'browser-web-speech',
  displayName: 'Browser Speech Recognition',
  isAvailable() {
    return getSpeechRecognitionCtor() !== null;
  },
  startListening(callbacks) {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      callbacks.onError('Speech recognition is not supported in this browser. Type your command instead.');
      callbacks.onEnd();
      return () => {};
    }

    const recognition = new Ctor();
    recognition.lang = 'en-IN';
    recognition.continuous = false;
    recognition.interimResults = true;

    recognition.onresult = (event) => {
      let interim = '';
      let finalStr = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const chunk = event.results[i][0]?.transcript ?? '';
        if (event.results[i].isFinal) {
          finalStr += chunk;
        } else {
          interim += chunk;
        }
      }
      if (finalStr) {
        callbacks.onTranscript(finalStr.trim(), true);
      } else if (interim) {
        callbacks.onTranscript(interim.trim(), false);
      }
    };

    recognition.onerror = (event) => {
      if (event.error === 'not-allowed') {
        callbacks.onError('Microphone access was denied. You can allow mic access or type your message below.');
      } else if (event.error === 'no-speech') {
        callbacks.onError('No speech detected. Try speaking clearly or type your query.');
      } else {
        callbacks.onError(`Voice input unavailable (${event.error}). Type your message below.`);
      }
    };

    recognition.onend = () => {
      callbacks.onEnd();
    };

    try {
      recognition.start();
    } catch {
      callbacks.onError('Could not start microphone capture.');
      callbacks.onEnd();
    }

    return () => {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors if already stopped
      }
    };
  },
  speak(text: string) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-IN';
    utterance.rate = 1.0;
    window.speechSynthesis.speak(utterance);
  },
  stopSpeaking() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
  },
};

/**
 * Adapter interface for Bolna.ai conversational voice agent integration.
 * In production, requests an authorized session from /api/voice/session.
 * Kept strictly decoupled so the core application runs seamlessly with browser speech.
 */
export interface BolnaIntegrationConfig {
  agentId?: string;
  endpointUrl?: string;
}

export function createBolnaVoiceAdapter(_config?: BolnaIntegrationConfig): VoiceProviderAdapter {
  return {
    id: 'bolna-future',
    displayName: 'Bolna.ai Web Voice Agent',
    isAvailable() {
      return true;
    },
    startListening(callbacks) {
      let isCancelled = false;

      void (async () => {
        try {
          const supabase = await getSupabaseClient();
          const session = (await supabase?.auth.getSession())?.data.session;

          const res = await fetch('/api/voice/session', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
            },
          });

          if (isCancelled) return;

          if (res.ok) {
            const data = await res.json();
            if (data.configured && data.session) {
              callbacks.onTranscript('Bolna voice session connected.', true);
              return;
            }
          }

          // Gracefully fallback to browser speech
          browserVoiceAdapter.startListening(callbacks);
        } catch {
          if (!isCancelled) {
            browserVoiceAdapter.startListening(callbacks);
          }
        }
      })();

      return () => {
        isCancelled = true;
      };
    },
    speak(text: string) {
      browserVoiceAdapter.speak?.(text);
    },
    stopSpeaking() {
      browserVoiceAdapter.stopSpeaking?.();
    },
  };
}
