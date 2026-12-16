import {
  DbPlayer,
  Match,
  PlayerInsiderAnalysis,
  Season,
  getRequiredMinMatches,
  getWeightedWinrate,
} from "@/utils/firebase";
import { computeLosingStreaks, matchesPlayer } from "@/utils/winrate";
import { normalizeLane } from "@/constants/heroes";

export const INSIDER_PROMPT_VERSION = "v1";
export const INSIDER_CACHE_TTL_MS = 5 * 24 * 60 * 60 * 1000; // 5 days

export interface LaneStatDigest {
  lane: string;
  matches: number;
  wins: number;
  winrate: number;
}

export interface PlayerInsiderDigest {
  playerId: string;
  name: string;
  alias: string;
  currentRank: string;
  highestRank: string;
  activeSeasonId: number;
  // Current season & podium standing
  seasonMatches: number;
  seasonWins: number;
  seasonLosses: number;
  seasonWinrate: number;
  seasonWeightedWinrate: number;
  minMatchesRequired: number;
  currentPodiumRank: number | null;
  totalRankedPlayers: number;
  totalSquadCount: number;
  podiumLabel: string;
  leaderName: string | null;
  leaderWeightedWr: number | null;
  // Career & history
  allTimeMatches: number;
  allTimeWins: number;
  allTimeLosses: number;
  allTimeWinrate: number;
  wonSeasons: number[];
  podiumSeasonsCount: number;
  lastPlaceSeasons: number[];
  // Special metrics
  likes: number;
  dislikes: number;
  underdogComebacks: number;
  underdogMvps: number;
  currentLosingStreak: number;
  maxLosingStreak: number;
  shameRank: number | null;
  // Lanes, heroes, synergy, recent form
  laneBreakdown: LaneStatDigest[];
  bestLane: string | null;
  worstLane: string | null;
  topHeroes: string[];
  bestTeammate: string | null;
  worstTeammate: string | null;
  recentForm: string[];
  dataHash: string;
}

function fnv1aHash(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

/**
 * Checks whether a cached insider analysis is still fresh for the current player stats snapshot.
 */
export function isInsiderCacheValid(
  cached: PlayerInsiderAnalysis | null | undefined,
  expectedDataHash: string,
): boolean {
  if (!cached || !cached.summary || !cached.dataHash) return false;
  if (cached.dataHash !== expectedDataHash) return false;
  if (
    typeof cached.generatedAt === "number" &&
    Date.now() - cached.generatedAt > INSIDER_CACHE_TTL_MS
  ) {
    return false;
  }
  return true;
}

/**
 * Computes a compact, token-optimized player analytics digest across all matches,
 * current podium standings, historical seasons, lane stats, heroes, and streaks.
 */
export function buildPlayerInsiderDigest(params: {
  player: DbPlayer;
  allPlayers: DbPlayer[];
  allMatches: Match[];
  seasons: Season[];
  activeSeasonId: number;
}): PlayerInsiderDigest {
  const { player, allPlayers, allMatches, seasons, activeSeasonId } = params;
  const squad = allPlayers.length > 0 ? allPlayers : [player];
  const finishedMatches = allMatches.filter(
    (m) => m.winner === "teamA" || m.winner === "teamB",
  );

  // 1. Current season podium standings (same weighted Laplace formula as /seasons)
  const currentSeasonMatches = finishedMatches.filter(
    (m) =>
      (m.seasonId !== undefined ? Number(m.seasonId) : 1) === activeSeasonId,
  );
  const minMatchesRequired = getRequiredMinMatches(
    currentSeasonMatches.length,
    3,
  );

  const seasonLeaderRows = squad
    .map((p) => {
      const mCount = Number(p.total_match_played) || 0;
      const wr = Number(p.winrate) || 0;
      const approxWins = Math.round((wr / 100) * mCount);
      const weighted = getWeightedWinrate(
        approxWins,
        mCount,
        10,
        p.underdogMvpCount || 0,
        0.35,
        p.underdogComebackCount || 0,
        0.2,
      );
      const qualified =
        p.current_rank !== "Unranked" && mCount >= minMatchesRequired;
      return {
        player: p,
        matches: mCount,
        wins: approxWins,
        winrate: wr,
        weighted,
        qualified,
      };
    })
    .filter((r) => r.qualified)
    .sort((a, b) => {
      if (b.weighted !== a.weighted) return b.weighted - a.weighted;
      return b.matches - a.matches;
    });

  const podiumIndex = seasonLeaderRows.findIndex(
    (r) => r.player.id.toLowerCase() === player.id.toLowerCase(),
  );
  const currentPodiumRank = podiumIndex !== -1 ? podiumIndex + 1 : null;
  const totalRankedPlayers = seasonLeaderRows.length;

  let podiumLabel = "ยังไม่ติดแรงก์ซีซันนี้";
  if (currentPodiumRank === 1) {
    podiumLabel = "อันดับ 1 จ่าฝูงโพเดียม (เต็งแชมป์)";
  } else if (currentPodiumRank === 2) {
    podiumLabel = "อันดับ 2 บนโพเดียม (จ่อคอหอยจ่าฝูง)";
  } else if (currentPodiumRank === 3) {
    podiumLabel = "อันดับ 3 บนโพเดียม (เกาะขอบเหรียญทองแดง)";
  } else if (
    currentPodiumRank !== null &&
    totalRankedPlayers > 3 &&
    currentPodiumRank === totalRankedPlayers
  ) {
    podiumLabel = `อันดับสุดท้าย #${currentPodiumRank}/${totalRankedPlayers} (โซนบ๊วย 💩)`;
  } else if (currentPodiumRank !== null) {
    podiumLabel = `อันดับ #${currentPodiumRank} จาก ${totalRankedPlayers} คน`;
  } else if ((player.total_match_played || 0) > 0) {
    const need = Math.max(
      0,
      minMatchesRequired - (player.total_match_played || 0),
    );
    podiumLabel =
      need > 0 ? `Unranked (ขาดอีก ${need} เกมถึงเกณฑ์โพเดียม)` : "Unranked";
  }

  // 2. Historical season podiums & last places
  const pIdLower = player.id.toLowerCase();
  const pNameLower = player.name.toLowerCase();
  const pAliasLower = (player.alias || "").toLowerCase();

  const matchesSelfId = (idOrName?: string | null) => {
    if (!idOrName) return false;
    const k = idOrName.toLowerCase().trim();
    return (
      k === pIdLower ||
      k === pNameLower ||
      (Boolean(pAliasLower) && k === pAliasLower)
    );
  };

  const wonSeasons: number[] = [];
  let podiumSeasonsCount = 0;
  const lastPlaceSeasons: number[] = [];

  seasons.forEach((s) => {
    if (s.podium && s.podium.length > 0) {
      if (matchesSelfId(s.podium[0]?.id) || matchesSelfId(s.podium[0]?.name)) {
        wonSeasons.push(s.id);
      }
      if (s.podium.some((p) => matchesSelfId(p.id) || matchesSelfId(p.name))) {
        podiumSeasonsCount++;
      }
    }

    let lastStat = s.lastPlace || null;
    if (!lastStat && s.fighterStats && s.fighterStats.length > 0) {
      const active = s.fighterStats.filter(
        (st) => (st.total_match_played || 0) > 0,
      );
      const pool = active.length > 0 ? active : s.fighterStats;
      lastStat =
        [...pool].sort((a, b) => (a.winrate || 0) - (b.winrate || 0))[0] ||
        null;
    }
    if (
      lastStat &&
      (matchesSelfId(lastStat.id) ||
        matchesSelfId(lastStat.name) ||
        matchesSelfId(lastStat.alias))
    ) {
      lastPlaceSeasons.push(s.id);
    }
  });

  // 3. Detailed match scan across ALL modes
  const defaultLanes = ["Exp", "Jungle", "Mid", "Gold", "Roam"];
  const laneMap: Record<string, { matches: number; wins: number }> = {};
  defaultLanes.forEach((l) => {
    laneMap[l] = { matches: 0, wins: 0 };
  });

  const heroMap: Record<string, { matches: number; wins: number }> = {};
  const allyMap: Record<
    string,
    { name: string; matches: number; wins: number }
  > = {};

  let allTimeMatches = 0;
  let allTimeWins = 0;
  let seasonMatches = 0;
  let seasonWins = 0;
  let likes = 0;
  let dislikes = 0;
  let underdogComebacks = 0;
  let underdogMvps = 0;

  const recentRecords: Array<{
    date: number;
    won: boolean;
    lane: string;
    hero?: string;
  }> = [];

  finishedMatches.forEach((m) => {
    const inA = (m.teamA || []).findIndex((p) =>
      matchesPlayer(p, player.id, squad),
    );
    const inB = (m.teamB || []).findIndex((p) =>
      matchesPlayer(p, player.id, squad),
    );
    if (inA === -1 && inB === -1) return;

    const isTeamA = inA !== -1;
    const idx = isTeamA ? inA : inB;
    const won =
      (isTeamA && m.winner === "teamA") || (!isTeamA && m.winner === "teamB");
    const mSeason = m.seasonId !== undefined ? Number(m.seasonId) : 1;

    allTimeMatches++;
    if (won) allTimeWins++;

    if (mSeason === activeSeasonId) {
      seasonMatches++;
      if (won) seasonWins++;
    }

    const rawLane = isTeamA
      ? m.teamALanes?.[idx] || defaultLanes[idx] || "Unknown"
      : m.teamBLanes?.[idx] || defaultLanes[idx] || "Unknown";
    const lane = normalizeLane(rawLane);
    if (laneMap[lane]) {
      laneMap[lane].matches++;
      if (won) laneMap[lane].wins++;
    }

    const hero = isTeamA ? m.teamAHeroes?.[idx] : m.teamBHeroes?.[idx];
    if (hero) {
      if (!heroMap[hero]) heroMap[hero] = { matches: 0, wins: 0 };
      heroMap[hero].matches++;
      if (won) heroMap[hero].wins++;
    }

    // Feedback
    const playerKeyInMatch = isTeamA ? m.teamA[idx] : m.teamB[idx];
    const fb = m.feedback?.[playerKeyInMatch.toLowerCase()];
    if (fb) {
      likes += fb.likes || 0;
      dislikes += fb.dislikes || 0;
    }

    // Underdog badges
    if (
      won &&
      m.isUnderdogMatch &&
      m.underdogTeam &&
      ((isTeamA && m.underdogTeam === "teamA") ||
        (!isTeamA && m.underdogTeam === "teamB"))
    ) {
      underdogComebacks++;
    }
    if (matchesSelfId(m.underdogMvp)) {
      underdogMvps++;
    }

    // Teammate synergy
    const allies = isTeamA ? m.teamA : m.teamB;
    allies.forEach((allyKey, aIdx) => {
      if (aIdx === idx) return;
      const allyDb = squad.find(
        (sp) =>
          sp.id.toLowerCase() === allyKey.toLowerCase().trim() ||
          sp.name.toLowerCase() === allyKey.toLowerCase().trim() ||
          (sp.alias && sp.alias.toLowerCase() === allyKey.toLowerCase().trim()),
      );
      const canonicalKey = allyDb ? allyDb.id : allyKey.toLowerCase().trim();
      const displayName = allyDb ? allyDb.name : allyKey;
      if (!allyMap[canonicalKey]) {
        allyMap[canonicalKey] = { name: displayName, matches: 0, wins: 0 };
      }
      allyMap[canonicalKey].matches++;
      if (won) allyMap[canonicalKey].wins++;
    });

    recentRecords.push({
      date: m.createdAt || 0,
      won,
      lane,
      hero,
    });
  });

  recentRecords.sort((a, b) => b.date - a.date);
  const recentForm = recentRecords
    .slice(0, 5)
    .map((r) => `${r.won ? "W" : "L"}(${r.lane}${r.hero ? `:${r.hero}` : ""})`);

  const laneBreakdown: LaneStatDigest[] = defaultLanes
    .map((lane) => {
      const s = laneMap[lane];
      return {
        lane,
        matches: s.matches,
        wins: s.wins,
        winrate: s.matches > 0 ? Math.round((s.wins / s.matches) * 100) : 0,
      };
    })
    .filter((l) => l.matches > 0)
    .sort((a, b) => b.matches - a.matches);

  const meaningfulLanes = laneBreakdown.filter((l) => l.matches >= 2);
  const lanePool = meaningfulLanes.length > 0 ? meaningfulLanes : laneBreakdown;
  const sortedByWrDesc = [...lanePool].sort(
    (a, b) => b.winrate - a.winrate || b.matches - a.matches,
  );
  const bestLane =
    sortedByWrDesc.length > 0
      ? `${sortedByWrDesc[0].lane} (${sortedByWrDesc[0].winrate}%, ${sortedByWrDesc[0].matches}G)`
      : null;
  const worstLane =
    sortedByWrDesc.length > 1
      ? `${sortedByWrDesc[sortedByWrDesc.length - 1].lane} (${sortedByWrDesc[sortedByWrDesc.length - 1].winrate}%, ${sortedByWrDesc[sortedByWrDesc.length - 1].matches}G)`
      : null;

  const topHeroes = Object.entries(heroMap)
    .sort((a, b) => b[1].matches - a[1].matches)
    .slice(0, 3)
    .map(([heroName, s]) => `${heroName} (${s.wins}W-${s.matches - s.wins}L)`);

  const frequentAllies = Object.values(allyMap).filter((a) => a.matches >= 3);
  const alliesByWr = [...frequentAllies].sort(
    (a, b) => b.wins / b.matches - a.wins / a.matches || b.matches - a.matches,
  );
  const bestTeammate =
    alliesByWr.length > 0
      ? `${alliesByWr[0].name} (${Math.round((alliesByWr[0].wins / alliesByWr[0].matches) * 100)}% ใน ${alliesByWr[0].matches} เกม)`
      : null;
  const worstTeammate =
    alliesByWr.length > 1
      ? `${alliesByWr[alliesByWr.length - 1].name} (${Math.round((alliesByWr[alliesByWr.length - 1].wins / alliesByWr[alliesByWr.length - 1].matches) * 100)}% ใน ${alliesByWr[alliesByWr.length - 1].matches} เกม)`
      : null;

  // 4. Losing streaks (Hall of Shame)
  const allStreaks = computeLosingStreaks(allMatches, squad, {
    mode: "ALL",
    seasonId: "all",
    minStreak: 0,
  });
  const myStreak = allStreaks.find(
    (r) => r.player.id.toLowerCase() === pIdLower,
  );
  const qualifiedShame = allStreaks.filter((r) => r.maxStreak >= 2);
  const shameIdx = qualifiedShame.findIndex(
    (r) => r.player.id.toLowerCase() === pIdLower,
  );

  const allTimeLosses = Math.max(0, allTimeMatches - allTimeWins);
  const allTimeWinrate =
    allTimeMatches > 0 ? Math.round((allTimeWins / allTimeMatches) * 100) : 0;
  const seasonLosses = Math.max(0, seasonMatches - seasonWins);
  const seasonWinrate =
    seasonMatches > 0 ? Math.round((seasonWins / seasonMatches) * 100) : 0;
  const seasonWeightedWinrate = Math.round(
    getWeightedWinrate(
      player.total_match_played
        ? Math.round(((player.winrate || 0) / 100) * player.total_match_played)
        : seasonWins,
      player.total_match_played || seasonMatches,
      10,
      player.underdogMvpCount || 0,
      0.35,
      player.underdogComebackCount || 0,
      0.2,
    ),
  );

  const hashPayload = [
    INSIDER_PROMPT_VERSION,
    player.id,
    player.current_rank,
    activeSeasonId,
    allTimeMatches,
    allTimeWins,
    seasonMatches,
    seasonWins,
    currentPodiumRank ?? "unranked",
    totalRankedPlayers,
    wonSeasons.length,
    lastPlaceSeasons.length,
    underdogComebacks,
    underdogMvps,
    myStreak?.maxStreak || 0,
    myStreak?.currentStreak || 0,
    Math.floor(likes / 5),
    Math.floor(dislikes / 5),
  ].join("|");

  const dataHash = fnv1aHash(hashPayload);

  return {
    playerId: player.id,
    name: player.name,
    alias: player.alias || player.id,
    currentRank: player.current_rank || "Unranked",
    highestRank: player.highest_rank || "Unranked",
    activeSeasonId,
    seasonMatches,
    seasonWins,
    seasonLosses,
    seasonWinrate,
    seasonWeightedWinrate,
    minMatchesRequired,
    currentPodiumRank,
    totalRankedPlayers,
    totalSquadCount: squad.length,
    podiumLabel,
    leaderName: seasonLeaderRows[0]?.player.name || null,
    leaderWeightedWr: seasonLeaderRows[0]
      ? Math.round(seasonLeaderRows[0].weighted)
      : null,
    allTimeMatches,
    allTimeWins,
    allTimeLosses,
    allTimeWinrate,
    wonSeasons,
    podiumSeasonsCount,
    lastPlaceSeasons,
    likes,
    dislikes,
    underdogComebacks,
    underdogMvps,
    currentLosingStreak: myStreak?.currentStreak || 0,
    maxLosingStreak: myStreak?.maxStreak || 0,
    shameRank: shameIdx !== -1 ? shameIdx + 1 : null,
    laneBreakdown,
    bestLane,
    worstLane,
    topHeroes,
    bestTeammate,
    worstTeammate,
    recentForm,
    dataHash,
  };
}

/**
 * Formats the player digest into an ultra-compact text block to minimize Gemini input tokens.
 */
export function formatDigestForGemini(d: PlayerInsiderDigest): string {
  const lanesStr =
    d.laneBreakdown.length > 0
      ? d.laneBreakdown
          .map((l) => `${l.lane}:${l.matches}G/${l.winrate}%`)
          .join(",")
      : "0G";

  const honors: string[] = [];
  if (d.wonSeasons.length > 0) honors.push(`แชมป์:${d.wonSeasons.length}`);
  if (d.podiumSeasonsCount > 0) honors.push(`Top3:${d.podiumSeasonsCount}`);
  if (d.lastPlaceSeasons.length > 0)
    honors.push(`บ๊วย:${d.lastPlaceSeasons.length}`);
  if (d.underdogComebacks > 0) honors.push(`สู้ยิบตา:${d.underdogComebacks}`);
  if (d.underdogMvps > 0) honors.push(`MVPแพ้:${d.underdogMvps}`);
  if (d.maxLosingStreak >= 2) {
    honors.push(`แพ้ติดMax:${d.maxLosingStreak}(Now:${d.currentLosingStreak})`);
  }
  if (d.shameRank) honors.push(`Shame#${d.shameRank}`);
  if (d.likes > 0 || d.dislikes > 0)
    honors.push(`👍${d.likes}/👎${d.dislikes}`);

  const lines = [
    `ชื่อ:${d.name}(${d.alias})|แรงก์:${d.currentRank}|SS${d.activeSeasonId}:${d.seasonWins}W-${d.seasonLosses}L(${d.seasonWinrate}%,W-WR:${d.seasonWeightedWinrate}%)|โพเดียม:${d.podiumLabel}(เกณฑ์${d.minMatchesRequired}G,แรงก์${d.totalRankedPlayers}/${d.totalSquadCount})`,
    d.leaderName ? `จ่าฝูง:${d.leaderName}(${d.leaderWeightedWr}%)` : "",
    `รวม:${d.allTimeWins}W-${d.allTimeLosses}L(${d.allTimeWinrate}%,${d.allTimeMatches}G)`,
    honors.length > 0 ? `ประวัติ:${honors.join("|")}` : "",
    `เลน:[${lanesStr}]${d.bestLane ? `|เก่ง:${d.bestLane}` : ""}${d.worstLane ? `|บอด:${d.worstLane}` : ""}`,
    d.topHeroes.length > 0 ? `ฮีโร่:${d.topHeroes.join(",")}` : "",
    d.bestTeammate || d.worstTeammate
      ? `คู่หู:${d.bestTeammate || "-"}|คู่กรรม:${d.worstTeammate || "-"}`
      : "",
    d.recentForm.length > 0 ? `5ล่าสุด:${d.recentForm.join(">")}` : "",
  ].filter(Boolean);

  return lines.join("\n");
}
