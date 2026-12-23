"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Gamepad2,
  RotateCcw,
  Send,
  Sparkles,
} from "lucide-react";
import type {
  LearningActivityConfig,
  LearningActivityType,
  ModuleQuizPackage,
} from "@/lib/lms-types";

interface GamesActivityPlayerProps {
  pkg: Pick<
    ModuleQuizPackage,
    "id" | "title" | "description" | "instructions" | "activityType" | "difficulty" | "passingGrade" | "gamesConfig"
  >;
  readOnly?: boolean;
  onStateChange?: (state: {
    pairs: Record<string, string>;
    buckets: Record<string, string>;
    scenarioText: string;
  }) => void;
  onCompleteScore?: (result: {
    score: number;
    passed: boolean;
    summaryText: string;
  }) => void;
}

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const GamesActivityPlayer: React.FC<GamesActivityPlayerProps> = ({
  pkg,
  readOnly = false,
  onStateChange,
  onCompleteScore,
}) => {
  const cfg: LearningActivityConfig = pkg.gamesConfig || {
    activityType: pkg.activityType || "matching",
    difficulty: pkg.difficulty || "Sedang",
  };
  const mode: LearningActivityType = pkg.activityType || cfg.activityType || "matching";
  const pairs = useMemo(() => cfg.pairs || [], [cfg.pairs]);
  const bucketItems = useMemo(() => cfg.bucketItems || [], [cfg.bucketItems]);
  const buckets = useMemo(() => cfg.categories || [], [cfg.categories]);

  // 1. Matching & Quiz Challenge state
  const [selectedLeftId, setSelectedLeftId] = useState<string | null>(null);
  const [pairMatches, setPairMatches] = useState<Record<string, string>>({});
  const [shuffledRight, setShuffledRight] = useState<string[]>([]);

  // 2. Drag & Drop categorization state
  const [assignedBuckets, setAssignedBuckets] = useState<Record<string, string>>({});
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);

  // 3. Memory card game state
  interface MemoryCard {
    key: string;
    pairId: string;
    text: string;
    side: "L" | "R";
  }
  const [memoryCards, setMemoryCards] = useState<MemoryCard[]>([]);
  const [flippedKeys, setFlippedKeys] = useState<string[]>([]);
  const [matchedPairIds, setMatchedPairIds] = useState<string[]>([]);
  const [memoryMoves, setMemoryMoves] = useState(0);

  // 4. Scenario / Problem Solving text
  const [scenarioResponse, setScenarioResponse] = useState("");
  const [submittedSummary, setSubmittedSummary] = useState<{
    score: number;
    passed: boolean;
    summaryText: string;
  } | null>(null);

  useEffect(() => {
    setPairMatches({});
    setAssignedBuckets({});
    setSelectedLeftId(null);
    setSubmittedSummary(null);
    setShuffledRight(shuffleArray(pairs.map((p) => p.right)));
    if (mode === "memory") {
      const deck: MemoryCard[] = [];
      pairs.forEach((p) => {
        deck.push({ key: `${p.id}-L`, pairId: p.id, text: p.left, side: "L" });
        deck.push({ key: `${p.id}-R`, pairId: p.id, text: p.right, side: "R" });
      });
      setMemoryCards(shuffleArray(deck));
      setFlippedKeys([]);
      setMatchedPairIds([]);
      setMemoryMoves(0);
    }
  }, [pkg.id, mode, pairs]);

  useEffect(() => {
    if (!onStateChange) return;
    if (mode === "memory") {
      const memPairs: Record<string, string> = {};
      for (const pid of matchedPairIds) memPairs[pid] = "__matched__";
      onStateChange({ pairs: memPairs, buckets: assignedBuckets, scenarioText: scenarioResponse });
    } else {
      onStateChange({ pairs: pairMatches, buckets: assignedBuckets, scenarioText: scenarioResponse });
    }
  }, [mode, pairMatches, matchedPairIds, assignedBuckets, scenarioResponse, onStateChange]);

  const handleFlipMemoryCard = (card: MemoryCard) => {
    if (readOnly || matchedPairIds.includes(card.pairId) || flippedKeys.includes(card.key)) {
      return;
    }
    if (flippedKeys.length >= 2) return;
    const nextFlipped = [...flippedKeys, card.key];
    setFlippedKeys(nextFlipped);

    if (nextFlipped.length === 2) {
      setMemoryMoves((m) => m + 1);
      const c1 = memoryCards.find((x) => x.key === nextFlipped[0]);
      const c2 = memoryCards.find((x) => x.key === nextFlipped[1]);
      if (c1 && c2 && c1.pairId === c2.pairId) {
        const nextMatched = [...matchedPairIds, c1.pairId];
        setMatchedPairIds(nextMatched);
        setFlippedKeys([]);
        if (nextMatched.length === pairs.length && pairs.length > 0) {
          const efficiencyPenalty = Math.max(0, memoryMoves - pairs.length * 1.5) * 3;
          const score = Math.max(60, Math.round(100 - efficiencyPenalty));
          const res = {
            score,
            passed: score >= (pkg.passingGrade || 75),
            summaryText: `Menyelesaikan ${pairs.length} pasangan kartu dalam ${memoryMoves + 1} langkah.`,
          };
          setSubmittedSummary(res);
          onCompleteScore?.(res);
        }
      } else {
        setTimeout(() => setFlippedKeys([]), 650);
      }
    }
  };

  const handleEvaluateMatching = () => {
    if (pairs.length === 0) return;
    let correct = 0;
    for (const p of pairs) {
      if (pairMatches[p.id] === p.right) correct += 1;
    }
    const score = Number(((correct / pairs.length) * 100).toFixed(1));
    const res = {
      score,
      passed: score >= (pkg.passingGrade || 75),
      summaryText: `Cocok ${correct} dari ${pairs.length} pasangan konsep (${score}%).`,
    };
    setSubmittedSummary(res);
    onCompleteScore?.(res);
  };

  const handleEvaluateBuckets = () => {
    if (bucketItems.length === 0) return;
    let correct = 0;
    for (const it of bucketItems) {
      if (assignedBuckets[it.id] === it.category) correct += 1;
    }
    const score = Number(((correct / bucketItems.length) * 100).toFixed(1));
    const res = {
      score,
      passed: score >= (pkg.passingGrade || 75),
      summaryText: `Pengelompokan tepat ${correct} dari ${bucketItems.length} item (${score}%).`,
    };
    setSubmittedSummary(res);
    onCompleteScore?.(res);
  };

  const handleSubmitScenario = () => {
    if (scenarioResponse.trim().length < 20) return;
    const res = {
      score: 0,
      passed: false,
      summaryText: scenarioResponse.trim(),
    };
    setSubmittedSummary({
      score: 0,
      passed: true,
      summaryText: "Jawaban skenario / pemecahan masalah dikirim untuk penilaian Trainer.",
    });
    onCompleteScore?.(res);
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-xl bg-blue-50 border border-blue-200 text-blue-600 flex items-center justify-center">
            <Gamepad2 className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-slate-900">{pkg.title}</h3>
            <p className="text-[11px] text-slate-500 uppercase tracking-wider font-semibold">
              Mode: {mode.replace(/_/g, " ")} {pkg.difficulty ? `· ${pkg.difficulty}` : ""}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setPairMatches({});
            setAssignedBuckets({});
            setSelectedLeftId(null);
            setSubmittedSummary(null);
            setMatchedPairIds([]);
            setFlippedKeys([]);
            setMemoryMoves(0);
          }}
          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>

      {(cfg.instructions || pkg.instructions) && (
        <div className="rounded-xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 text-xs text-slate-700 leading-relaxed">
          {cfg.instructions || pkg.instructions}
        </div>
      )}

      {/* MATCHING / QUIZ CHALLENGE */}
      {(mode === "matching" || mode === "quiz_challenge") && (
        <div className="space-y-4">
          {pairs.length === 0 ? (
            <p className="text-xs text-slate-500 italic">
              Belum ada pasangan item pada aktivitas Matching ini.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase text-slate-500">
                    1. Pilih Pernyataan / Istilah
                  </p>
                  {pairs.map((p) => {
                    const active = selectedLeftId === p.id;
                    const assigned = pairMatches[p.id];
                    return (
                      <button
                        key={p.id}
                        type="button"
                        disabled={readOnly}
                        onClick={() => setSelectedLeftId(p.id)}
                        className={`w-full text-left p-3 rounded-xl border text-xs transition ${
                          active
                            ? "border-blue-600 bg-blue-50 ring-2 ring-blue-500/20"
                            : assigned
                              ? "border-emerald-200 bg-emerald-50/50"
                              : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="font-semibold text-slate-900">{p.left}</div>
                        {assigned && (
                          <div className="text-[11px] text-emerald-700 mt-1">
                            Dipasangkan: <strong>{assigned}</strong>
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase text-slate-500">
                    2. Klik Jawaban Pasangannya
                  </p>
                  {shuffledRight.map((rightOpt, idx) => (
                    <button
                      key={`${rightOpt}-${idx}`}
                      type="button"
                      disabled={readOnly || !selectedLeftId}
                      onClick={() => {
                        if (!selectedLeftId) return;
                        setPairMatches((prev) => ({
                          ...prev,
                          [selectedLeftId]: rightOpt,
                        }));
                        setSelectedLeftId(null);
                      }}
                      className="w-full text-left p-3 rounded-xl border border-slate-200 bg-white hover:border-blue-400 hover:bg-blue-50/50 text-xs font-medium text-slate-800 disabled:opacity-60 transition"
                    >
                      {rightOpt}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                disabled={readOnly || Object.keys(pairMatches).length === 0}
                onClick={handleEvaluateMatching}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40"
              >
                <CheckCircle2 className="w-4 h-4" />
                Periksa &amp; Hitung Skor Matching
              </button>
            </>
          )}
        </div>
      )}

      {/* DRAG & DROP BUCKETS */}
      {mode === "drag_drop" && (
        <div className="space-y-4">
          {bucketItems.length === 0 || buckets.length === 0 ? (
            <p className="text-xs text-slate-500 italic">
              Belum ada kategori atau item pengelompokan pada game Drag &amp; Drop.
            </p>
          ) : (
            <>
              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase text-slate-500">
                  Seret atau Pilih Item untuk Dimasukkan ke Kategori Tepat:
                </p>
                <div className="flex flex-wrap gap-2">
                  {bucketItems.map((it) => {
                    const assigned = assignedBuckets[it.id];
                    return (
                      <div
                        key={it.id}
                        draggable={!readOnly}
                        onDragStart={() => setDraggedItemId(it.id)}
                        className={`px-3 py-2 rounded-xl border text-xs cursor-grab flex items-center gap-2 ${
                          assigned
                            ? "border-blue-200 bg-blue-50 text-blue-900"
                            : "border-slate-200 bg-slate-50 text-slate-800"
                        }`}
                      >
                        <span className="font-semibold">{it.label}</span>
                        {assigned && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-600 text-white font-semibold">
                            → {assigned}
                          </span>
                        )}
                        <select
                          aria-label={`Pilih kategori untuk ${it.label}`}
                          value={assigned || ""}
                          disabled={readOnly}
                          onChange={(e) =>
                            setAssignedBuckets((prev) => ({
                              ...prev,
                              [it.id]: e.target.value,
                            }))
                          }
                          className="ml-1 px-1.5 py-0.5 rounded border border-slate-300 bg-white text-[11px]"
                        >
                          <option value="">-- Kategori --</option>
                          {buckets.map((b: string) => (
                            <option key={b} value={b}>
                              {b}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {buckets.map((bucket: string) => {
                  const itemsInBucket = bucketItems.filter(
                    (it) => assignedBuckets[it.id] === bucket
                  );
                  return (
                    <div
                      key={bucket}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (draggedItemId) {
                          setAssignedBuckets((prev) => ({
                            ...prev,
                            [draggedItemId]: bucket,
                          }));
                          setDraggedItemId(null);
                        }
                      }}
                      className="rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-3 min-h-[110px] space-y-2"
                    >
                      <p className="text-xs font-bold text-slate-800 border-b border-slate-200 pb-1">
                        {bucket} ({itemsInBucket.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {itemsInBucket.map((it) => (
                          <span
                            key={it.id}
                            className="text-[11px] font-medium px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-700"
                          >
                            {it.label}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                type="button"
                disabled={readOnly || Object.keys(assignedBuckets).length === 0}
                onClick={handleEvaluateBuckets}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40"
              >
                <CheckCircle2 className="w-4 h-4" />
                Periksa Pengelompokan
              </button>
            </>
          )}
        </div>
      )}

      {/* MEMORY GAME */}
      {mode === "memory" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-slate-600">
            <span>
              Pasangan ditemukan:{" "}
              <strong>
                {matchedPairIds.length}/{pairs.length}
              </strong>
            </span>
            <span>
              Langkah: <strong>{memoryMoves}</strong>
            </span>
          </div>
          {memoryCards.length === 0 ? (
            <p className="text-xs text-slate-500 italic">
              Belum ada pasangan kartu Memory Games.
            </p>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {memoryCards.map((card) => {
                const isOpen =
                  flippedKeys.includes(card.key) || matchedPairIds.includes(card.pairId);
                const isSolved = matchedPairIds.includes(card.pairId);
                return (
                  <button
                    key={card.key}
                    type="button"
                    disabled={readOnly || isOpen}
                    onClick={() => handleFlipMemoryCard(card)}
                    className={`h-24 rounded-xl border p-2.5 text-xs font-semibold flex items-center justify-center text-center transition ${
                      isSolved
                        ? "bg-emerald-50 border-emerald-300 text-emerald-800"
                        : isOpen
                          ? "bg-blue-50 border-blue-400 text-blue-900"
                          : "bg-slate-800 border-slate-700 text-slate-200 hover:bg-slate-700"
                    }`}
                  >
                    {isOpen ? (
                      card.text
                    ) : (
                      <Sparkles className="w-5 h-5 text-slate-400" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* SCENARIO-BASED LEARNING / CASE STUDY / PROBLEM SOLVING */}
      {(mode === "scenario_case" || mode === "problem_solving" || mode === "sop_ordering") && (
        <div className="space-y-3">
          {cfg.prompt && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-1.5">
              <p className="text-[11px] font-bold uppercase text-blue-700">
                {mode === "problem_solving"
                  ? "Pernyataan Masalah Operasional"
                  : "Skenario / Studi Kasus Lapangan"}
              </p>
              <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-line">
                {cfg.prompt}
              </p>
            </div>
          )}
          <textarea
            rows={5}
            disabled={readOnly}
            value={scenarioResponse}
            onChange={(e) => setScenarioResponse(e.target.value)}
            placeholder="Tuliskan analisis langkah penyelesaian Anda secara sistematis (min. 20 karakter)..."
            className="w-full px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20"
          />
          {!readOnly && (
            <button
              type="button"
              disabled={scenarioResponse.trim().length < 20}
              onClick={handleSubmitScenario}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-40"
            >
              <Send className="w-3.5 h-3.5" />
              Kirim Analisis &amp; Solusi
            </button>
          )}
        </div>
      )}

      {submittedSummary && (
        <div
          className={`rounded-xl border p-3.5 text-xs ${
            submittedSummary.passed
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-amber-50 border-amber-200 text-amber-900"
          }`}
        >
          <p className="font-bold">Hasil Aktivitas:</p>
          <p className="mt-0.5">{submittedSummary.summaryText}</p>
        </div>
      )}
    </div>
  );
};
