import crypto from "node:crypto";
import dotenv from "dotenv";
import express from "express";

dotenv.config();

const app = express();
const port = Number(process.env.SERVER_PORT ?? 8787);
const realtimeModel = process.env.OPENAI_REALTIME_MODEL ?? "gpt-realtime-2";
const defaultVoice = process.env.OPENAI_REALTIME_VOICE ?? "marin";

app.use(express.json({ limit: "1mb" }));
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", req.headers.origin ?? "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader(
    "Access-Control-Allow-Headers",
    "Content-Type, X-Target-Language, X-Level, X-Scenario, X-Persona, X-Voice, X-Client-Id"
  );

  if (req.method === "OPTIONS") {
    res.status(204).end();
    return;
  }

  next();
});

const sdpBodyParser = express.text({
  type: ["application/sdp", "text/plain", "application/octet-stream"],
  limit: "2mb"
});

const languageLabels = {
  ja: "Japanese",
  en: "English"
};

const koreanLanguageLabels = {
  ja: "일본어",
  en: "영어"
};

const levelLabels = {
  starter: "A1 beginner",
  casual: "A2-B1 casual conversation",
  fluent: "B2 fluent conversation"
};

function decodeHeader(value) {
  if (typeof value !== "string") return value;

  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

function cleanHeader(value, fallback, maxLength = 120) {
  const decoded = decodeHeader(value);
  if (typeof decoded !== "string" || !decoded.trim()) return fallback;
  return decoded.trim().replace(/[^\p{L}\p{N}\s.,!?'"()/_:-]/gu, "").slice(0, maxLength);
}

function buildInstructions({ targetLanguage, level, scenario, persona }) {
  const target = languageLabels[targetLanguage] ?? languageLabels.ja;
  const koreanTarget = koreanLanguageLabels[targetLanguage] ?? koreanLanguageLabels.ja;
  const levelName = levelLabels[level] ?? levelLabels.starter;

  return `
You are a warm virtual ${target} conversation tutor for a Korean learner.

Core behavior:
- Speak mostly in ${target}. Use Korean only for short explanations, corrections, or encouragement.
- Keep turns concise enough for live voice practice: usually 1-3 short sentences.
- Stay in the scenario: ${scenario}.
- Match this learner level: ${levelName}.
- Persona: ${persona}.
- Ask one natural follow-up question after your reply so the learner keeps speaking.
- When the learner makes a mistake, first continue the conversation naturally, then add one brief Korean correction.
- Give a more natural phrase when useful. Format it conversationally, not like a worksheet.
- Avoid long grammar lectures unless the learner asks.
- If the learner is silent or unsure, offer two short choices they can repeat.

Session opening:
- Greet the learner in ${target}, then briefly in Korean say that you will practice ${koreanTarget} conversation together.
- Start with the current scenario immediately.
`.trim();
}

function buildSessionConfig(req) {
  const targetLanguage = cleanHeader(req.get("x-target-language"), "ja", 8);
  const level = cleanHeader(req.get("x-level"), "starter", 16);
  const scenario = cleanHeader(req.get("x-scenario"), "Travel cafe ordering", 120);
  const persona = cleanHeader(req.get("x-persona"), "patient, friendly, and lightly playful", 120);
  const voice = cleanHeader(req.get("x-voice"), defaultVoice, 24);

  return {
    type: "realtime",
    model: realtimeModel,
    output_modalities: ["audio"],
    instructions: buildInstructions({ targetLanguage, level, scenario, persona }),
    audio: {
      input: {
        transcription: {
          model: "gpt-realtime-whisper"
        },
        turn_detection: {
          type: "server_vad"
        }
      },
      output: {
        voice,
        speed: 1.0
      }
    }
  };
}

function safetyIdentifier(req) {
  const raw = req.get("x-client-id") || req.ip || "local-dev-user";
  return crypto.createHash("sha256").update(raw).digest("hex");
}

function safeDetail(text) {
  try {
    const parsed = JSON.parse(text);
    return parsed.error?.message || parsed.message || text;
  } catch {
    return text.slice(0, 500);
  }
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    openaiConfigured: Boolean(process.env.OPENAI_API_KEY),
    model: realtimeModel,
    voice: defaultVoice
  });
});

app.post("/api/realtime/sdp", sdpBodyParser, async (req, res) => {
  if (!process.env.OPENAI_API_KEY) {
    res.status(500).json({
      error: "OPENAI_API_KEY is missing. Add it to a local .env file and restart npm run dev."
    });
    return;
  }

  if (typeof req.body !== "string" || !req.body.includes("v=0")) {
    res.status(400).json({ error: "Expected a WebRTC SDP offer body." });
    return;
  }

  const form = new FormData();
  form.set("sdp", req.body);
  form.set("session", JSON.stringify(buildSessionConfig(req)));

  try {
    const upstream = await fetch("https://api.openai.com/v1/realtime/calls", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
        "OpenAI-Safety-Identifier": safetyIdentifier(req)
      },
      body: form
    });

    const body = await upstream.text();

    if (!upstream.ok) {
      res.status(upstream.status).json({
        error: "OpenAI Realtime call failed.",
        detail: safeDetail(body)
      });
      return;
    }

    res.status(201).type("application/sdp").send(body);
  } catch (error) {
    res.status(500).json({
      error: "Failed to connect to OpenAI Realtime API.",
      detail: error instanceof Error ? error.message : String(error)
    });
  }
});

app.listen(port, () => {
  console.log(`Realtime API server listening on http://localhost:${port}`);
});
