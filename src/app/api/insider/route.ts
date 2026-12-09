import { NextResponse } from "next/server";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import {
  db,
  isFirebaseConfigured,
  PlayerInsiderAnalysis,
} from "@/utils/firebase";
import {
  formatDigestForGemini,
  isInsiderCacheValid,
  PlayerInsiderDigest,
} from "@/utils/insider";

const DEFAULT_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const PLAYER_COOLDOWN_MS = 60_000;
const ADMIN_RESET_COOLDOWN_MS = 10_000;
const GLOBAL_WINDOW_MS = 60_000;
const GLOBAL_MAX_CALLS_PER_MIN = 15;

// In-memory Token Guards (rate limits + single-flight deduplication)
const lastPlayerGenAt = new Map<string, number>();
const recentGlobalCalls: number[] = [];
const inFlightGenerations = new Map<string, Promise<PlayerInsiderAnalysis>>();

function clampStr(val: unknown, maxLen: number, fallback = ""): string {
  if (typeof val !== "string") return fallback;
  return val
    .replace(/[\r\n\t]+/g, " ")
    .trim()
    .slice(0, maxLen);
}

function clampNum(val: unknown, min = 0, max = 100000): number {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sanitizeDigest(raw: unknown): PlayerInsiderDigest | null {
  if (!raw || typeof raw !== "object") return null;
  const d = raw as Record<string, unknown>;
  const playerId = clampStr(d.playerId, 64);
  const name = clampStr(d.name, 40);
  const dataHash = clampStr(d.dataHash, 64);
  if (
    !playerId ||
    !/^[a-zA-Z0-9_-]{1,64}$/.test(playerId) ||
    !name ||
    !dataHash
  ) {
    return null;
  }

  const laneBreakdown = Array.isArray(d.laneBreakdown)
    ? d.laneBreakdown.slice(0, 5).map((item) => {
        const l = (item && typeof item === "object" ? item : {}) as Record<
          string,
          unknown
        >;
        return {
          lane: clampStr(l.lane, 20, "Unknown"),
          matches: clampNum(l.matches, 0, 50000),
          wins: clampNum(l.wins, 0, 50000),
          winrate: clampNum(l.winrate, 0, 100),
        };
      })
    : [];

  const clampStrArray = (arr: unknown, maxItems: number, maxItemLen: number) =>
    Array.isArray(arr)
      ? arr
          .slice(0, maxItems)
          .map((x) => clampStr(x, maxItemLen))
          .filter(Boolean)
      : [];

  const clampNumArray = (arr: unknown, maxItems: number) =>
    Array.isArray(arr)
      ? arr.slice(0, maxItems).map((x) => clampNum(x, 0, 1000))
      : [];

  return {
    playerId,
    name,
    alias: clampStr(d.alias, 40, name),
    currentRank: clampStr(d.currentRank, 40, "Unranked"),
    highestRank: clampStr(d.highestRank, 40, "Unranked"),
    activeSeasonId: clampNum(d.activeSeasonId, 1, 1000),
    seasonMatches: clampNum(d.seasonMatches),
    seasonWins: clampNum(d.seasonWins),
    seasonLosses: clampNum(d.seasonLosses),
    seasonWinrate: clampNum(d.seasonWinrate, 0, 100),
    seasonWeightedWinrate: clampNum(d.seasonWeightedWinrate, 0, 100),
    minMatchesRequired: clampNum(d.minMatchesRequired, 1, 100),
    currentPodiumRank:
      d.currentPodiumRank === null || d.currentPodiumRank === undefined
        ? null
        : clampNum(d.currentPodiumRank, 1, 500),
    totalRankedPlayers: clampNum(d.totalRankedPlayers, 0, 500),
    totalSquadCount: clampNum(d.totalSquadCount, 1, 500),
    podiumLabel: clampStr(d.podiumLabel, 80, "Unranked"),
    leaderName: d.leaderName ? clampStr(d.leaderName, 40) : null,
    leaderWeightedWr:
      d.leaderWeightedWr === null || d.leaderWeightedWr === undefined
        ? null
        : clampNum(d.leaderWeightedWr, 0, 100),
    allTimeMatches: clampNum(d.allTimeMatches),
    allTimeWins: clampNum(d.allTimeWins),
    allTimeLosses: clampNum(d.allTimeLosses),
    allTimeWinrate: clampNum(d.allTimeWinrate, 0, 100),
    wonSeasons: clampNumArray(d.wonSeasons, 20),
    podiumSeasonsCount: clampNum(d.podiumSeasonsCount, 0, 100),
    lastPlaceSeasons: clampNumArray(d.lastPlaceSeasons, 20),
    likes: clampNum(d.likes),
    dislikes: clampNum(d.dislikes),
    underdogComebacks: clampNum(d.underdogComebacks),
    underdogMvps: clampNum(d.underdogMvps),
    currentLosingStreak: clampNum(d.currentLosingStreak),
    maxLosingStreak: clampNum(d.maxLosingStreak),
    shameRank:
      d.shameRank === null || d.shameRank === undefined
        ? null
        : clampNum(d.shameRank, 1, 500),
    laneBreakdown,
    bestLane: d.bestLane ? clampStr(d.bestLane, 60) : null,
    worstLane: d.worstLane ? clampStr(d.worstLane, 60) : null,
    topHeroes: clampStrArray(d.topHeroes, 3, 50),
    bestTeammate: d.bestTeammate ? clampStr(d.bestTeammate, 80) : null,
    worstTeammate: d.worstTeammate ? clampStr(d.worstTeammate, 80) : null,
    recentForm: clampStrArray(d.recentForm, 5, 40),
    dataHash,
  };
}

/**
 * Verifies a Firebase Auth ID Token and checks whether the user holds admin privileges.
 */
async function verifyAdminIdToken(idToken: string | null): Promise<boolean> {
  if (!isFirebaseConfigured) return true; // Offline LocalStorage mode grants admin locally
  if (!idToken) return false;

  const apiKey = process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
  if (!apiKey || !projectId) return false;

  try {
    const authRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      },
    );
    if (!authRes.ok) return false;
    const authJson = (await authRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
      }>;
    };
    const user = authJson.users?.[0];
    if (!user?.localId) return false;

    if (
      user.email === "nattakit.suksaeng@gmail.com" &&
      user.emailVerified === true
    ) {
      return true;
    }

    const userDocRes = await fetch(
      `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/users/${encodeURIComponent(user.localId)}`,
      {
        headers: {
          Authorization: `Bearer ${idToken}`,
        },
      },
    );
    if (!userDocRes.ok) return false;
    const userDoc = (await userDocRes.json()) as {
      fields?: { role?: { stringValue?: string } };
    };
    return userDoc.fields?.role?.stringValue === "admin";
  } catch (err) {
    console.warn("[Insider API] Admin verification failed:", err);
    return false;
  }
}

async function generateWithGemini(
  digest: PlayerInsiderDigest,
  apiKey: string,
): Promise<PlayerInsiderAnalysis> {
  const compactStats = formatDigestForGemini(digest);

  const systemInstruction = [
    'คุณคือนักวิเคราะห์เกม MOBA สไตล์ "คลุกวงใน" (Insider Scout) ประจำแก๊ง Heroes of Madness',
    "บุคลิก: เป็นกันเอง กวนๆ แซวเพื่อนอย่างมีชั้นเชิง ใช้คำหยาบแบบสร้างสรรค์ได้ (เช่น กาก, เละ, แบกหลังหัก, เดินแจก, ชิบหาย, หัวร้อน, ไอ้เวรเอ๊ย ฯลฯ แค่พอมีสีสัน ห้ามหยาบคายรุนแรงเกินขอบเขตหรือด่าเหยียด) และต้องมีคำคล้องจอง/สัมผัสสละสลวย",
    "กฎเหล็ก: อ้างอิงจากตัวเลขจริงที่ให้เท่านั้น ห้ามมั่วตัวเลข วิเคราะห์จุดอ่อนจุดแข็งอย่างเป็นระบบ และทำนายอันดับจบซีซันตามสัดส่วนผู้ติดแรงก์จริง",
  ].join("\n");

  const prompt = `วิเคราะห์ผู้เล่นคนนี้และตอบเป็น JSON ตามสคีมา:\n${compactStats}`;

  const responseSchema = {
    type: "OBJECT",
    properties: {
      summary: {
        type: "STRING",
        description:
          "บทวิเคราะห์คลุกวงใน 3-4 ประโยค เป็นกันเอง แซวแรงแต่จริงใจ มีคำคล้องจอง อ้างอิงผลงานและตำแหน่งโพเดียมปัจจุบัน",
      },
      strengths: {
        type: "ARRAY",
        items: { type: "STRING" },
        description: "จุดแข็ง 2-3 ข้อสั้นๆ กระชับ จากสถิติจริง",
      },
      weaknesses: {
        type: "ARRAY",
        items: { type: "STRING" },
        description: "จุดอ่อน 2-3 ข้อสั้นๆ จากสถิติจริง พร้อมแซวนิดๆ",
      },
      predictedRank: {
        type: "STRING",
        description:
          "ทำนายอันดับตารางคะแนน/โพเดียมที่จะจบซีซันนี้เป็นตัวเลข (ห้ามตอบแรงก์เกมอย่าง Diamond/Mythic) เช่น 'อันดับ 2 จาก 10 คน (รองแชมป์)' หรือ 'อันดับสุดท้าย (จองตั๋วบ๊วย 💩)'",
      },
      predictionReason: {
        type: "STRING",
        description: "เหตุผลเชิงระบบ 1-2 ประโยค ว่าทำไมถึงทำนายอันดับนี้",
      },
      roastLine: {
        type: "STRING",
        description:
          "กลอนสั้นหรือท่อนแร็ปปิดท้าย 2 วรรค มีสัมผัสคล้องจอง แซวได้แสบๆ คันๆ",
      },
    },
    required: [
      "summary",
      "strengths",
      "weaknesses",
      "predictedRank",
      "predictionReason",
      "roastLine",
    ],
  };

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(DEFAULT_MODEL)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      contents: [
        {
          role: "user",
          parts: [{ text: prompt }],
        },
      ],
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 700,
        responseMimeType: "application/json",
        responseSchema,
        thinkingConfig: {
          thinkingLevel: "minimal",
        },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(
      `Gemini API error (${res.status}): ${errText.slice(0, 300)}`,
    );
  }

  const json = (await res.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string }> };
    }>;
    usageMetadata?: {
      promptTokenCount?: number;
      candidatesTokenCount?: number;
      totalTokenCount?: number;
    };
  };

  const rawText = json.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText) {
    throw new Error("Gemini returned empty response.");
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error("Gemini returned invalid JSON payload.");
  }

  const normalizeList = (val: unknown, fallbackItem: string): string[] => {
    if (!Array.isArray(val)) return [fallbackItem];
    const cleaned = val
      .map((item) => clampStr(item, 220))
      .filter(Boolean)
      .slice(0, 4);
    return cleaned.length > 0 ? cleaned : [fallbackItem];
  };

  const result: PlayerInsiderAnalysis = {
    summary: clampStr(
      parsed.summary,
      1400,
      "ข้อมูลยังไม่พอจะเผา ขอลงสนามอีกนิด!",
    ),
    strengths: normalizeList(parsed.strengths, "ยังซุ่มฟาร์มเก็บทรงอยู่"),
    weaknesses: normalizeList(
      parsed.weaknesses,
      "สถิติยังไม่นิ่ง ต้องลงสนามเพิ่ม",
    ),
    predictedRank: clampStr(parsed.predictedRank, 180, "รอลุ้นท้ายซีซัน"),
    predictionReason: clampStr(
      parsed.predictionReason,
      900,
      "ต้องรอดูฟอร์มช่วงโค้งสุดท้ายอีกที",
    ),
    roastLine: clampStr(
      parsed.roastLine,
      500,
      "ลงสนามอย่าเพิ่งห้าว เดี๋ยวจะหนาวตอนจบเกม!",
    ),
    generatedAt: Date.now(),
    dataHash: digest.dataHash,
    model: DEFAULT_MODEL,
    totalMatchesAtGen: digest.allTimeMatches,
  };

  if (json.usageMetadata) {
    const usage: NonNullable<PlayerInsiderAnalysis["tokenUsage"]> = {};
    if (typeof json.usageMetadata.promptTokenCount === "number") {
      usage.promptTokens = Math.max(
        0,
        Math.round(json.usageMetadata.promptTokenCount),
      );
    }
    if (typeof json.usageMetadata.candidatesTokenCount === "number") {
      usage.outputTokens = Math.max(
        0,
        Math.round(json.usageMetadata.candidatesTokenCount),
      );
    }
    if (typeof json.usageMetadata.totalTokenCount === "number") {
      usage.totalTokens = Math.max(
        0,
        Math.round(json.usageMetadata.totalTokenCount),
      );
    }
    if (Object.keys(usage).length > 0) {
      result.tokenUsage = usage;
    }
  }

  return result;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      digest?: unknown;
      forceReset?: boolean;
    };

    const digest = sanitizeDigest(body?.digest);
    if (!digest) {
      return NextResponse.json(
        { error: "INVALID_PAYLOAD", message: "ข้อมูลผู้เล่นไม่ถูกต้อง" },
        { status: 400 },
      );
    }

    const forceReset = Boolean(body?.forceReset);
    const authHeader = request.headers.get("authorization");
    const idToken =
      authHeader && authHeader.startsWith("Bearer ")
        ? authHeader.slice(7).trim()
        : null;

    // 1. Admin authorization guard for resetting cache
    if (forceReset) {
      const isAdmin = await verifyAdminIdToken(idToken);
      if (!isAdmin) {
        return NextResponse.json(
          {
            error: "FORBIDDEN",
            message: "เฉพาะ Admin เท่านั้นที่สามารถรีเซ็ต AI Cache ได้",
          },
          { status: 403 },
        );
      }
    }

    // 2. Server-side Firestore player verification & cache check (prevents fake playerId & fake dataHash bypass)
    if (db && !digest.playerId.toLowerCase().startsWith("local_")) {
      try {
        const playerDocRef = doc(db, "players", digest.playerId);
        const snap = await getDoc(playerDocRef);
        if (!snap.exists()) {
          return NextResponse.json(
            { error: "PLAYER_NOT_FOUND", message: "ไม่พบข้อมูลผู้เล่นในระบบ" },
            { status: 404 },
          );
        }

        const playerData = snap.data();
        // Use authoritative identity fields from Firestore to prevent client spoofing
        if (typeof playerData.name === "string" && playerData.name.trim()) {
          digest.name = clampStr(playerData.name, 40, digest.name);
        }
        if (typeof playerData.alias === "string" && playerData.alias.trim()) {
          digest.alias = clampStr(playerData.alias, 40, digest.alias);
        }

        if (!forceReset) {
          const cached = playerData.insiderAnalysis as
            | PlayerInsiderAnalysis
            | undefined;
          const serverTotalMatches =
            typeof playerData.allTimeMatches === "number"
              ? playerData.allTimeMatches
              : typeof playerData.total_match_played === "number"
                ? playerData.total_match_played
                : null;

          const matchesUnchanged =
            serverTotalMatches !== null &&
            cached?.totalMatchesAtGen === serverTotalMatches &&
            typeof cached.generatedAt === "number" &&
            Date.now() - cached.generatedAt < 7 * 24 * 60 * 60 * 1000;

          if (
            isInsiderCacheValid(cached, digest.dataHash) ||
            matchesUnchanged
          ) {
            return NextResponse.json({
              analysis: cached,
              cached: true,
              source: "firestore",
            });
          }
        }
      } catch (cacheErr) {
        console.warn(
          "[Insider API] Server Firestore cache read skipped:",
          cacheErr,
        );
      }
    }

    // 3. Check GEMINI_API_KEY availability
    const apiKey = (process.env.GEMINI_API_KEY || "").trim();
    if (!apiKey) {
      return NextResponse.json(
        {
          error: "GEMINI_API_KEY_NOT_CONFIGURED",
          message:
            "ยังไม่ได้ตั้งค่า GEMINI_API_KEY ในไฟล์ .env.local (ระบบพร้อมทำงานทันทีเมื่อใส่คีย์)",
        },
        { status: 503 },
      );
    }

    // 4. Token Guard: Cooldown & Global Sliding-Window Rate Limit
    const now = Date.now();
    const lastPlayerAt = lastPlayerGenAt.get(digest.playerId) || 0;
    const minCooldown = forceReset
      ? ADMIN_RESET_COOLDOWN_MS
      : PLAYER_COOLDOWN_MS;
    if (now - lastPlayerAt < minCooldown) {
      const waitSec = Math.ceil((minCooldown - (now - lastPlayerAt)) / 1000);
      return NextResponse.json(
        {
          error: "RATE_LIMITED",
          message: `Token Guard: เพิ่งวิเคราะห์ผู้เล่นนี้ไป รออีก ${waitSec} วินาที`,
        },
        { status: 429 },
      );
    }

    while (
      recentGlobalCalls.length > 0 &&
      now - recentGlobalCalls[0] > GLOBAL_WINDOW_MS
    ) {
      recentGlobalCalls.shift();
    }
    if (recentGlobalCalls.length >= GLOBAL_MAX_CALLS_PER_MIN) {
      return NextResponse.json(
        {
          error: "GLOBAL_RATE_LIMITED",
          message:
            "Token Guard: มีการเรียก AI หนาแน่นเกินกำหนดชั่วคราว กรุณารอสักครู่",
        },
        { status: 429 },
      );
    }

    // 5. Single-flight deduplication for concurrent requests of the same player+hash
    const flightKey = `${digest.playerId}:${digest.dataHash}:${forceReset ? "reset" : "auto"}`;
    let pendingPromise = inFlightGenerations.get(flightKey);
    if (!pendingPromise) {
      recentGlobalCalls.push(now);
      lastPlayerGenAt.set(digest.playerId, now);
      pendingPromise = generateWithGemini(digest, apiKey).finally(() => {
        inFlightGenerations.delete(flightKey);
      });
      inFlightGenerations.set(flightKey, pendingPromise);
    }

    const analysis = await pendingPromise;

    // 6. Best-effort server-side Firestore persistence (also synced by client Dual Storage)
    let persistedServerSide = false;
    if (db && !digest.playerId.toLowerCase().startsWith("local_")) {
      try {
        await updateDoc(doc(db, "players", digest.playerId), {
          insiderAnalysis: analysis,
        });
        persistedServerSide = true;
      } catch (writeErr) {
        console.warn(
          "[Insider API] Server updateDoc skipped (client will persist):",
          writeErr,
        );
      }
    }

    return NextResponse.json({
      analysis,
      cached: false,
      persistedServerSide,
    });
  } catch (err) {
    console.error("[Insider API] Error:", err);
    return NextResponse.json(
      {
        error: "INSIDER_GENERATION_FAILED",
        message: "ไม่สามารถวิเคราะห์คลุกวงในได้ในขณะนี้ กรุณาลองใหม่ภายหลัง",
      },
      { status: 500 },
    );
  }
}
