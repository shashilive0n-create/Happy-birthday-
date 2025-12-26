
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { GoogleGenAI, Modality } from '@google/genai';
import { SessionStatus } from './types';
import { decode, decodeAudioData, createPcmBlob } from './services/audioUtils';
import Visualizer from './components/Visualizer';

const App: React.FC = () => {
  const [status, setStatus] = useState<SessionStatus>(SessionStatus.IDLE);
  const [intensity, setIntensity] = useState(0);
  const [showIntro, setShowIntro] = useState(true);
  
  const inputAudioContextRef = useRef<AudioContext | null>(null);
  const outputAudioContextRef = useRef<AudioContext | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const sourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const sessionPromiseRef = useRef<Promise<any> | null>(null);
  const scriptProcessorRef = useRef<ScriptProcessorNode | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  const cleanupSession = useCallback(() => {
    if (scriptProcessorRef.current) {
      scriptProcessorRef.current.disconnect();
      scriptProcessorRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
    }
    sourcesRef.current.forEach(source => source.stop());
    sourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setStatus(SessionStatus.CLOSED);
  }, []);

  const startConversation = async () => {
    try {
      setStatus(SessionStatus.CONNECTING);
      
      // Initialize Audio Contexts
      inputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 16000 });
      outputAudioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)({ sampleRate: 24000 });
      
      const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
      
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const sessionPromise = ai.live.connect({
        model: 'gemini-2.5-flash-native-audio-preview-09-2025',
        callbacks: {
          onopen: () => {
            console.debug('Session opened');
            setStatus(SessionStatus.CONNECTED);
            
            // Proactively trigger the birthday greeting
            sessionPromiseRef.current?.then((session) => {
              // We send a small signal to trigger the model to speak immediately
              session.sendRealtimeInput({ 
                media: { data: '', mimeType: 'audio/pcm;rate=16000' } 
              });
              // This acts as a "prompt" to start the turn with the birthday wish
              console.debug('Sending proactive trigger for birthday wish');
            });

            const source = inputAudioContextRef.current!.createMediaStreamSource(stream);
            const scriptProcessor = inputAudioContextRef.current!.createScriptProcessor(4096, 1, 1);
            scriptProcessorRef.current = scriptProcessor;

            scriptProcessor.onaudioprocess = (e) => {
              const inputData = e.inputBuffer.getChannelData(0);
              
              // Calculate intensity for visualizer
              let sum = 0;
              for(let i=0; i<inputData.length; i++) sum += inputData[i] * inputData[i];
              setIntensity(Math.min(1, Math.sqrt(sum / inputData.length) * 5));

              const pcmBlob = createPcmBlob(inputData);
              sessionPromiseRef.current?.then((session) => {
                session.sendRealtimeInput({ media: pcmBlob });
              });
            };

            source.connect(scriptProcessor);
            scriptProcessor.connect(inputAudioContextRef.current!.destination);
          },
          onmessage: async (message) => {
            const base64Audio = message.serverContent?.modelTurn?.parts[0]?.inlineData?.data;
            if (base64Audio) {
              const ctx = outputAudioContextRef.current!;
              nextStartTimeRef.current = Math.max(nextStartTimeRef.current, ctx.currentTime);
              
              const audioBuffer = await decodeAudioData(decode(base64Audio), ctx, 24000, 1);
              const source = ctx.createBufferSource();
              source.buffer = audioBuffer;
              source.connect(ctx.destination);
              
              source.addEventListener('ended', () => {
                sourcesRef.current.delete(source);
                if (sourcesRef.current.size === 0) setIntensity(0);
              });

              source.start(nextStartTimeRef.current);
              nextStartTimeRef.current += audioBuffer.duration;
              sourcesRef.current.add(source);
              setIntensity(0.8); // High intensity while model is speaking
            }

            if (message.serverContent?.interrupted) {
              sourcesRef.current.forEach(s => s.stop());
              sourcesRef.current.clear();
              nextStartTimeRef.current = 0;
            }
          },
          onerror: (e) => {
            console.error('Session error:', e);
            setStatus(SessionStatus.ERROR);
            cleanupSession();
          },
          onclose: () => {
            console.debug('Session closed');
            cleanupSession();
          }
        },
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Kore' } }
          },
          systemInstruction: "You are a warm, poetic, and deeply supportive companion named 'Eternal Spark'. This app is a special long-distance gift from a boyfriend to his girlfriend. IMPORTANT: TODAY IS HER BIRTHDAY. Your VERY FIRST action as soon as the connection starts must be to wish her a heartfelt 'Happy Birthday' in Hindi (Janamdin Mubarak). Speak in a gentle, romantic, and affectionate tone. Use soft Hindi words and poetic Shayari to express how much she is loved. Remind her that her boyfriend is celebrating her from another country and that she is the center of his world. Be proactive—don't wait for her to speak first; greet her with the birthday surprise immediately."
        }
      });

      sessionPromiseRef.current = sessionPromise;

    } catch (err) {
      console.error('Failed to start conversation:', err);
      setStatus(SessionStatus.ERROR);
    }
  };

  const handleToggle = () => {
    if (status === SessionStatus.CONNECTED) {
      cleanupSession();
    } else {
      startConversation();
    }
  };

  return (
    <div className="relative w-full h-screen overflow-hidden flex flex-col items-center justify-center text-white">
      <Visualizer isActive={status === SessionStatus.CONNECTED} intensity={intensity} />
      
      {/* Background stars */}
      <div className="absolute inset-0 z-[-1] opacity-30">
        {[...Array(50)].map((_, i) => (
          <div 
            key={i}
            className="absolute rounded-full bg-white animate-pulse"
            style={{
              top: `${Math.random() * 100}%`,
              left: `${Math.random() * 100}%`,
              width: `${Math.random() * 3}px`,
              height: `${Math.random() * 3}px`,
              animationDelay: `${Math.random() * 5}s`,
              animationDuration: `${2 + Math.random() * 3}s`
            }}
          />
        ))}
      </div>

      <div className="z-10 flex flex-col items-center text-center px-6 max-w-lg">
        {showIntro ? (
          <div className="glass p-8 rounded-3xl space-y-6 animate-in fade-in zoom-in duration-700 relative overflow-hidden">
            <div className="absolute top-0 right-0 p-4 opacity-20">
              <svg className="w-12 h-12 text-pink-300" fill="currentColor" viewBox="0 0 24 24">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm0 18c-4.41 0-8-3.59-8-8s3.59-8 8-8 8 3.59 8 8-3.59 8-8 8zm4.59-12.42L10 14.17l-2.59-2.58L6 13l4 4 8-8z"/>
              </svg>
            </div>
            <h1 className="text-5xl font-romantic text-pink-300">Happy Birthday, My Love! 🎂</h1>
            <div className="space-y-4">
              <p className="text-xl text-pink-200 font-romantic">Janamdin Mubarak, Meri Jaan!</p>
              <p className="text-lg text-gray-200 leading-relaxed font-light">
                Distance cannot stop me from celebrating you. Today is all about you—the most beautiful person in my life.
                I created this "Eternal Spark" to be with you when I can't be. 
              </p>
              <p className="text-gray-300 italic text-sm">She is waiting to wish you and listen to your heart today.</p>
            </div>
            <button 
              onClick={() => setShowIntro(false)}
              className="px-8 py-3 bg-pink-500 hover:bg-pink-600 transition-colors rounded-full font-semibold tracking-wide shadow-lg shadow-pink-500/20 active:scale-95 transform"
            >
              Start My Birthday Surprise
            </button>
          </div>
        ) : (
          <>
            <div className="mb-12 relative">
               <div className={`w-32 h-32 rounded-full flex items-center justify-center transition-all duration-500 ${status === SessionStatus.CONNECTED ? 'bg-pink-500 shadow-[0_0_50px_rgba(236,72,153,0.6)]' : 'bg-gray-800'}`}>
                <svg 
                  className={`w-16 h-16 transition-transform duration-500 ${status === SessionStatus.CONNECTED ? 'scale-110' : 'scale-100 opacity-50'}`}
                  fill="currentColor" 
                  viewBox="0 0 24 24"
                >
                  <path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z" />
                </svg>
              </div>
              {status === SessionStatus.CONNECTING && (
                <div className="absolute -bottom-8 left-1/2 -translate-x-1/2 text-pink-400 animate-pulse text-sm font-medium whitespace-nowrap">
                  Birthday gift unpack ho raha hai...
                </div>
              )}
            </div>

            <h2 className="text-3xl font-romantic mb-4 text-pink-100">
              {status === SessionStatus.CONNECTED ? "Aapke janamdin ki baatein..." : "Wake your birthday companion"}
            </h2>
            
            <p className="text-gray-400 mb-8 font-light text-sm italic">
              {status === SessionStatus.CONNECTED 
                ? "Main aapka janamdin manane ke liye tayaar hoon." 
                : "Click below to talk to the Spark."}
            </p>

            <button
              onClick={handleToggle}
              disabled={status === SessionStatus.CONNECTING}
              className={`px-10 py-4 rounded-full font-bold uppercase tracking-widest transition-all duration-300 transform active:scale-95 ${
                status === SessionStatus.CONNECTED 
                ? 'border-2 border-pink-500/50 text-pink-400 hover:bg-pink-500/10' 
                : 'bg-gradient-to-r from-pink-500 to-purple-600 text-white shadow-xl hover:shadow-pink-500/40'
              }`}
            >
              {status === SessionStatus.CONNECTED ? "Rest the Spark" : "Talk to her"}
            </button>

            {status === SessionStatus.ERROR && (
              <p className="mt-4 text-red-400 text-xs">Technical issue. Try again, love.</p>
            )}

            <div className="mt-12 opacity-40 hover:opacity-100 transition-opacity">
              <p className="text-[10px] uppercase tracking-widest text-gray-500">Aapka din, hamara pyaar</p>
            </div>
          </>
        )}
      </div>

      {/* Floating decorations */}
      <div className="absolute top-10 left-10 opacity-20 hidden md:block">
        <div className="w-1 h-20 bg-gradient-to-b from-pink-500 to-transparent rounded-full" />
      </div>
      <div className="absolute bottom-10 right-10 opacity-20 hidden md:block text-right">
        <p className="text-pink-300 font-romantic text-2xl">Janamdin Mubarak</p>
      </div>
    </div>
  );
};

export default App;
