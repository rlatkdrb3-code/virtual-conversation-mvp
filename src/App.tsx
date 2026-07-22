import {
  BookOpen,
  Languages,
  Mic,
  MicOff,
  PauseCircle,
  Send,
  Settings2,
  Sparkles,
  Volume2,
  Waves
} from "lucide-react";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

type TargetLanguage = "ja" | "en";
type Level = "starter" | "casual" | "fluent";
type Status = "idle" | "connecting" | "connected" | "error";
type Role = "user" | "assistant" | "system";

type Message = {
  id: string;
  role: Role;
  text: string;
  pending?: boolean;
};

type Settings = {
  language: TargetLanguage;
  level: Level;
  scenario: string;
  persona: string;
  voice: string;
};

type RealtimeEvent = {
  type?: string;
  delta?: string;
  transcript?: string;
  text?: string;
  error?: {
    message?: string;
  };
};

const languageOptions: Array<{ value: TargetLanguage; label: string; badge: string }> = [
  { value: "ja", label: "일본어", badge: "日本語" },
  { value: "en", label: "영어", badge: "English" }
];

const levelOptions: Array<{ value: Level; label: string }> = [
  { value: "starter", label: "초급" },
  { value: "casual", label: "중급" },
  { value: "fluent", label: "실전" }
];

const scenarioOptions = [
  "여행 중 카페 주문",
  "호텔 체크인",
  "친구와 주말 약속",
  "면접 자기소개",
  "길 묻기와 교통"
];

const personaOptions = [
  "차분한 튜터",
  "밝은 친구",
  "꼼꼼한 코치",
  "부드러운 선배"
];

const voiceOptions = ["marin", "alloy", "coral", "sage", "verse"];

const starterNotes = {
  ja: [
    { phrase: "お願いします", meaning: "부탁하거나 주문할 때 자연스럽게 붙이는 표현" },
    { phrase: "もう一度言ってください", meaning: "다시 말해 달라고 요청할 때" },
    { phrase: "おすすめは何ですか", meaning: "추천을 물을 때" }
  ],
  en: [
    { phrase: "Could I get ...?", meaning: "정중하게 주문하거나 요청할 때" },
    { phrase: "What do you recommend?", meaning: "추천을 물을 때" },
    { phrase: "Could you say that again?", meaning: "다시 말해 달라고 할 때" }
  ]
};

const statusText: Record<Status, string> = {
  idle: "대기",
  connecting: "연결 중",
  connected: "라이브",
  error: "확인 필요"
};

function createId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

function getClientId() {
  const key = "virtual-conversation-client-id";
  const stored = window.localStorage.getItem(key);
  if (stored) return stored;
  const next = crypto.randomUUID();
  window.localStorage.setItem(key, next);
  return next;
}

function encodeHeaderValue(value: string) {
  return encodeURIComponent(value);
}

function waitForIceGathering(peer: RTCPeerConnection) {
  if (peer.iceGatheringState === "complete") return Promise.resolve();

  return new Promise<void>((resolve) => {
    const finish = () => {
      window.clearTimeout(timeout);
      peer.removeEventListener("icegatheringstatechange", onChange);
      resolve();
    };
    const onChange = () => {
      if (peer.iceGatheringState === "complete") finish();
    };
    const timeout = window.setTimeout(finish, 1800);
    peer.addEventListener("icegatheringstatechange", onChange);
  });
}

async function readConnectionError(response: Response) {
  const text = await response.text();
  try {
    const parsed = JSON.parse(text) as { error?: string; detail?: string };
    return [parsed.error, parsed.detail].filter(Boolean).join(" ");
  } catch {
    return text;
  }
}

function App() {
  const [settings, setSettings] = useState<Settings>({
    language: "ja",
    level: "starter",
    scenario: scenarioOptions[0],
    persona: personaOptions[0],
    voice: voiceOptions[0]
  });
  const [status, setStatus] = useState<Status>("idle");
  const [messages, setMessages] = useState<Message[]>([
    {
      id: createId("system"),
      role: "system",
      text: "버츄얼 회화 튜터가 준비됐어요."
    }
  ]);
  const [typedMessage, setTypedMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isUserSpeaking, setIsUserSpeaking] = useState(false);
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [isThinking, setIsThinking] = useState(false);

  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const assistantMessageIdRef = useRef<string | null>(null);
  const hasAudioTranscriptRef = useRef(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  const notes = useMemo(() => starterNotes[settings.language], [settings.language]);
  const selectedLanguage = languageOptions.find((option) => option.value === settings.language);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages]);

  useEffect(() => () => stopSession(), []);

  function appendMessage(role: Role, text: string, pending = false) {
    const id = createId(role);
    setMessages((current) => [...current, { id, role, text, pending }]);
    return id;
  }

  function appendAssistantDelta(delta: string) {
    if (!delta) return;

    setIsAssistantSpeaking(true);
    setIsThinking(false);

    setMessages((current) => {
      const activeId = assistantMessageIdRef.current;
      if (!activeId) {
        const id = createId("assistant");
        assistantMessageIdRef.current = id;
        return [...current, { id, role: "assistant", text: delta, pending: true }];
      }

      return current.map((message) =>
        message.id === activeId ? { ...message, text: `${message.text}${delta}` } : message
      );
    });
  }

  function finishAssistantMessage() {
    const activeId = assistantMessageIdRef.current;
    if (activeId) {
      setMessages((current) =>
        current.map((message) => (message.id === activeId ? { ...message, pending: false } : message))
      );
    }

    assistantMessageIdRef.current = null;
    hasAudioTranscriptRef.current = false;
    setIsAssistantSpeaking(false);
    setIsThinking(false);
  }

  function handleRealtimeEvent(event: RealtimeEvent) {
    switch (event.type) {
      case "session.created":
      case "session.updated":
        setErrorMessage("");
        break;
      case "response.created":
        assistantMessageIdRef.current = null;
        hasAudioTranscriptRef.current = false;
        setIsThinking(true);
        break;
      case "input_audio_buffer.speech_started":
        setIsUserSpeaking(true);
        break;
      case "input_audio_buffer.speech_stopped":
        setIsUserSpeaking(false);
        setIsThinking(true);
        break;
      case "conversation.item.input_audio_transcription.completed":
        if (event.transcript) {
          appendMessage("user", event.transcript);
        }
        break;
      case "response.output_audio_transcript.delta":
        hasAudioTranscriptRef.current = true;
        appendAssistantDelta(event.delta ?? "");
        break;
      case "response.output_text.delta":
        if (!hasAudioTranscriptRef.current) appendAssistantDelta(event.delta ?? "");
        break;
      case "response.output_audio_transcript.done":
        if (event.transcript && assistantMessageIdRef.current) {
          const activeId = assistantMessageIdRef.current;
          setMessages((current) =>
            current.map((message) =>
              message.id === activeId ? { ...message, text: event.transcript ?? message.text } : message
            )
          );
        }
        break;
      case "response.done":
        finishAssistantMessage();
        break;
      case "error":
        setErrorMessage(event.error?.message ?? "Realtime event error");
        setIsThinking(false);
        setIsAssistantSpeaking(false);
        break;
      default:
        break;
    }
  }

  async function startSession() {
    if (status === "connecting" || status === "connected") return;

    setStatus("connecting");
    setErrorMessage("");

    try {
      if (!window.isSecureContext && window.location.hostname !== "localhost") {
        throw new Error(
          "모바일 브라우저에서 마이크를 쓰려면 HTTPS 주소가 필요해요. HTTPS 터널 주소로 다시 열어주세요."
        );
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "이 브라우저에서 마이크 API를 사용할 수 없어요. iOS Safari/Chrome 최신 버전에서 HTTPS 주소로 접속해 주세요."
        );
      }

      const localStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        }
      });

      const peer = new RTCPeerConnection();
      const channel = peer.createDataChannel("oai-events");

      localStream.getAudioTracks().forEach((track) => peer.addTrack(track, localStream));
      peer.addTransceiver("audio", { direction: "recvonly" });

      peer.ontrack = (event) => {
        if (remoteAudioRef.current) {
          remoteAudioRef.current.srcObject = event.streams[0];
        }
      };

      peer.onconnectionstatechange = () => {
        if (peer.connectionState === "connected") setStatus("connected");
        if (peer.connectionState === "closed") setStatus("idle");
        if (["failed", "disconnected"].includes(peer.connectionState)) setStatus("error");
      };

      channel.onopen = () => {
        setStatus("connected");
        setIsThinking(true);
        channel.send(
          JSON.stringify({
            type: "response.create",
            response: {
              instructions: "Start the session now with the agreed greeting and scenario opening."
            }
          })
        );
      };

      channel.onmessage = (message) => {
        try {
          handleRealtimeEvent(JSON.parse(message.data));
        } catch {
          setErrorMessage("Realtime event parsing failed.");
        }
      };

      channel.onerror = () => {
        setErrorMessage("Data channel error.");
      };

      const offer = await peer.createOffer();
      await peer.setLocalDescription(offer);
      await waitForIceGathering(peer);

      const response = await fetch("/api/realtime/sdp", {
        method: "POST",
        headers: {
          "Content-Type": "application/sdp",
          "X-Target-Language": settings.language,
          "X-Level": settings.level,
          "X-Scenario": encodeHeaderValue(settings.scenario),
          "X-Persona": encodeHeaderValue(settings.persona),
          "X-Voice": encodeHeaderValue(settings.voice),
          "X-Client-Id": getClientId()
        },
        body: peer.localDescription?.sdp ?? offer.sdp
      });

      if (!response.ok) {
        throw new Error(await readConnectionError(response));
      }

      await peer.setRemoteDescription({
        type: "answer",
        sdp: await response.text()
      });

      peerRef.current = peer;
      channelRef.current = channel;
      localStreamRef.current = localStream;
    } catch (error) {
      stopSession();
      setStatus("error");
      setErrorMessage(error instanceof Error ? error.message : String(error));
    }
  }

  function stopSession() {
    channelRef.current?.close();
    peerRef.current?.close();
    localStreamRef.current?.getTracks().forEach((track) => track.stop());

    channelRef.current = null;
    peerRef.current = null;
    localStreamRef.current = null;
    assistantMessageIdRef.current = null;
    hasAudioTranscriptRef.current = false;
    setIsUserSpeaking(false);
    setIsAssistantSpeaking(false);
    setIsThinking(false);

    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }

    setStatus("idle");
  }

  function sendTypedMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const text = typedMessage.trim();
    if (!text || channelRef.current?.readyState !== "open") return;

    appendMessage("user", text);
    setTypedMessage("");
    setIsThinking(true);
    channelRef.current.send(
      JSON.stringify({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: "user",
          content: [{ type: "input_text", text }]
        }
      })
    );
    channelRef.current.send(JSON.stringify({ type: "response.create" }));
  }

  return (
    <main className="appShell">
      <audio ref={remoteAudioRef} autoPlay playsInline />

      <section className="studioPane">
        <header className="topBar">
          <div>
            <span className="eyebrow">Virtual Conversation</span>
            <h1>회화 파트너</h1>
          </div>
          <div className={`statusPill ${status}`}>
            <span />
            {statusText[status]}
          </div>
        </header>

        <div className="avatarStage">
          <div
            className={[
              "avatar",
              isAssistantSpeaking ? "assistantSpeaking" : "",
              isUserSpeaking ? "userSpeaking" : "",
              isThinking ? "thinking" : ""
            ].join(" ")}
            aria-label="virtual tutor avatar"
          >
            <div className="avatarGlow" />
            <img className="avatarImage" src="/assets/penguin-avatar.png" alt="버츄얼 튜터" />
            <div className="voiceRing" />
          </div>
          <div className="soundBars" aria-hidden="true">
            <span />
            <span />
            <span />
            <span />
          </div>
        </div>

        <div className="controlBand">
          <button
            className={`primaryControl ${status === "connected" ? "danger" : ""}`}
            type="button"
            onClick={status === "connected" || status === "connecting" ? stopSession : startSession}
            disabled={status === "connecting"}
            title={status === "connected" ? "대화 종료" : "음성 대화 시작"}
          >
            {status === "connected" ? <MicOff size={22} /> : status === "connecting" ? <PauseCircle size={22} /> : <Mic size={22} />}
            <span>{status === "connected" ? "종료" : status === "connecting" ? "연결" : "시작"}</span>
          </button>
          <div className="signal">
            <Waves size={18} />
            <span>{isUserSpeaking ? "듣는 중" : isAssistantSpeaking ? "응답 중" : isThinking ? "생각 중" : "준비됨"}</span>
          </div>
        </div>

        {errorMessage && <div className="errorBox">{errorMessage}</div>}
      </section>

      <section className="workPane">
        <div className="settingsStrip">
          <div className="settingGroup">
            <div className="settingLabel">
              <Languages size={16} />
              언어
            </div>
            <div className="segmented">
              {languageOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={settings.language === option.value ? "active" : ""}
                  onClick={() => setSettings((current) => ({ ...current, language: option.value }))}
                >
                  <span>{option.label}</span>
                  <small>{option.badge}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="settingGroup compact">
            <div className="settingLabel">
              <Sparkles size={16} />
              레벨
            </div>
            <div className="segmented small">
              {levelOptions.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className={settings.level === option.value ? "active" : ""}
                  onClick={() => setSettings((current) => ({ ...current, level: option.value }))}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <label className="selectField">
            <Settings2 size={16} />
            <select
              value={settings.scenario}
              onChange={(event) => setSettings((current) => ({ ...current, scenario: event.target.value }))}
            >
              {scenarioOptions.map((scenario) => (
                <option key={scenario}>{scenario}</option>
              ))}
            </select>
          </label>

          <label className="selectField">
            <Volume2 size={16} />
            <select
              value={settings.voice}
              onChange={(event) => setSettings((current) => ({ ...current, voice: event.target.value }))}
            >
              {voiceOptions.map((voice) => (
                <option key={voice}>{voice}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="conversationLayout">
          <section className="transcriptPanel">
            <header className="panelHeader">
              <div>
                <span>{selectedLanguage?.badge}</span>
                <h2>{settings.scenario}</h2>
              </div>
              <select
                value={settings.persona}
                onChange={(event) => setSettings((current) => ({ ...current, persona: event.target.value }))}
                aria-label="persona"
              >
                {personaOptions.map((persona) => (
                  <option key={persona}>{persona}</option>
                ))}
              </select>
            </header>

            <div className="messageList">
              {messages.map((message) => (
                <article key={message.id} className={`message ${message.role}`}>
                  <span>{message.role === "assistant" ? "AI" : message.role === "user" ? "나" : "앱"}</span>
                  <p>{message.text}</p>
                  {message.pending && <i />}
                </article>
              ))}
              <div ref={transcriptEndRef} />
            </div>

            <form className="textComposer" onSubmit={sendTypedMessage}>
              <input
                value={typedMessage}
                onChange={(event) => setTypedMessage(event.target.value)}
                placeholder={status === "connected" ? "텍스트로도 말하기" : "음성 세션을 시작하면 입력할 수 있어요"}
                disabled={status !== "connected"}
              />
              <button type="submit" disabled={status !== "connected" || !typedMessage.trim()} title="전송">
                <Send size={18} />
              </button>
            </form>
          </section>

          <aside className="notesPanel">
            <header className="panelHeader simple">
              <div>
                <span>Study notes</span>
                <h2>오늘의 표현</h2>
              </div>
              <BookOpen size={19} />
            </header>

            <div className="noteList">
              {notes.map((note) => (
                <div className="noteCard" key={note.phrase}>
                  <strong>{note.phrase}</strong>
                  <p>{note.meaning}</p>
                </div>
              ))}
            </div>

            <div className="coachCue">
              <span>Coach</span>
              <p>AI는 대화를 이어간 뒤 짧은 한국어 교정을 붙입니다.</p>
            </div>
          </aside>
        </div>
      </section>
    </main>
  );
}

export default App;
