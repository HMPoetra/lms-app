"use client";

import React, { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  BookOpen,
  GripVertical,
  Maximize2,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import { OpenBookAnimation } from "@/components/loading";
import { usePathname } from "next/navigation";
import { useLMS } from "@/context/LMSContext";
import { withCsrfHeaders } from "@/lib/client-csrf";
import type { ChatMessageRecord } from "@/lib/server-enhancement-store";
import { dispatchNavigationStart } from "@/components/LoadingIndicators";
import {
  hasActiveQuizAttemptSession,
  hasLocalViraAssessmentLock,
  isAssessmentRoutePath,
  VIRA_ASSESSMENT_LOCK_EVENT,
} from "@/lib/vira-assessment-lock";

const QUICK_PROMPTS_BY_ROLE: Record<string, string[]> = {
  kepala_admin: [
    "Apakah saya masih ada tugas?",
    "Apa status antrean approval saya saat ini?",
    "Bagaimana prosedur sistem approval Head Admin?",
  ],
  admin: [
    "Apakah saya masih ada tugas?",
    "Bagaimana cara melakukan evaluasi peserta?",
    "Bagaimana cara menerbitkan sertifikat pemateri?",
  ],
  trainer: [
    "Apakah saya masih ada tugas?",
    "Bagaimana alur pengajuan approval modul dan program?",
    "Bagaimana cara menambahkan materi dan menyusun jadwal?",
  ],
  trainee: [
    "Apakah saya masih ada tugas?",
    "Bagaimana progres nilai & modul saya saat ini?",
    "Bagaimana cara memperbarui foto profil saya?",
  ],
};

function formatWidgetMsgTime(raw?: string): string {
  if (!raw) return "";
  const parsed = Date.parse(raw);
  if (Number.isFinite(parsed)) {
    return new Intl.DateTimeFormat("id-ID", {
      timeZone: "Asia/Jakarta",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .format(new Date(parsed))
      .replace(".", ":");
  }
  const m = raw.match(/(\d{2}):(\d{2})/);
  return m ? `${m[1]}:${m[2]}` : "";
}

export function FormattedBotContent({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1 text-[13px] sm:text-xs leading-relaxed text-[#111b21]">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        const parts = trimmed.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        return (
          <p key={idx} className={/^\d+\./.test(trimmed) ? "pl-1" : ""}>
            {parts.map((p, i) => {
              if (p.startsWith("**") && p.endsWith("**")) {
                return (
                  <strong key={i} className="font-semibold text-[#111b21]">
                    {p.slice(2, -2)}
                  </strong>
                );
              }
              if (p.startsWith("`") && p.endsWith("`")) {
                return (
                  <code
                    key={i}
                    className="px-1 py-0.5 rounded bg-[#f0f2f5] text-[#006d5b] font-mono text-[11px]"
                  >
                    {p.slice(1, -1)}
                  </code>
                );
              }
              return <React.Fragment key={i}>{p}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

const VIRA_POS_STORAGE_KEY = "lms_vira_fab_pos_v1";

interface FloatingPos {
  left: number;
  top: number;
}

function clampViraPos(
  pos: FloatingPos,
  btnWidth: number,
  btnHeight: number
): FloatingPos {
  if (typeof window === "undefined") return pos;
  const pad = 12;
  const bottomSafe = window.innerWidth < 1024 ? 76 : 16;
  const maxLeft = Math.max(pad, window.innerWidth - btnWidth - pad);
  const maxTop = Math.max(pad, window.innerHeight - btnHeight - bottomSafe);
  return {
    left: Math.min(maxLeft, Math.max(pad, Math.round(pos.left))),
    top: Math.min(maxTop, Math.max(pad, Math.round(pos.top))),
  };
}

export function LmsAssistantWidget() {
  const pathname = usePathname();
  const { currentUser, isAuthenticated, can, quizAttemptSessions } = useLMS();
  const [open, setOpen] = useState(false);
  const [localLocked, setLocalLocked] = useState(false);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const endRef = useRef<HTMLDivElement | null>(null);

  const fabRef = useRef<HTMLButtonElement | null>(null);
  const [fabPos, setFabPos] = useState<FloatingPos | null>(null);
  const [dragging, setDragging] = useState(false);
  const dragStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originLeft: number;
    originTop: number;
    width: number;
    height: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(VIRA_POS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<FloatingPos>;
        if (
          typeof parsed.left === "number" &&
          Number.isFinite(parsed.left) &&
          typeof parsed.top === "number" &&
          Number.isFinite(parsed.top)
        ) {
          setFabPos(clampViraPos({ left: parsed.left, top: parsed.top }, 118, 48));
        }
      }
    } catch {
      // ignore invalid stored position
    }
    const onResize = () => {
      setFabPos((prev) => {
        if (!prev) return prev;
        const rect = fabRef.current?.getBoundingClientRect();
        return clampViraPos(prev, rect?.width || 118, rect?.height || 48);
      });
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const handleFabPointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    const rect = e.currentTarget.getBoundingClientRect();
    dragStateRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      originLeft: rect.left,
      originTop: rect.top,
      width: rect.width,
      height: rect.height,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleFabPointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;
    if (!st.moved && Math.hypot(dx, dy) > 6) {
      st.moved = true;
      setDragging(true);
    }
    if (!st.moved) return;
    const clamped = clampViraPos(
      { left: st.originLeft + dx, top: st.originTop + dy },
      st.width,
      st.height
    );
    setFabPos(clamped);
  };

  const handleFabPointerEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    dragStateRef.current = null;
    if (st.moved) {
      setDragging(false);
      const dx = e.clientX - st.startX;
      const dy = e.clientY - st.startY;
      const finalPos = clampViraPos(
        { left: st.originLeft + dx, top: st.originTop + dy },
        st.width,
        st.height
      );
      setFabPos(finalPos);
      try {
        window.localStorage.setItem(VIRA_POS_STORAGE_KEY, JSON.stringify(finalPos));
      } catch {
        // ignore quota errors
      }
      return;
    }
    setOpen(true);
  };

  const handleResetFabPosition = () => {
    setFabPos(null);
    try {
      window.localStorage.removeItem(VIRA_POS_STORAGE_KEY);
    } catch {
      // ignore
    }
  };

  const popupStyle: React.CSSProperties | undefined = (() => {
    if (!fabPos || typeof window === "undefined") return undefined;
    const pad = 12;
    const panelW = Math.min(window.innerWidth - 32, window.innerWidth >= 768 ? 480 : window.innerWidth >= 640 ? 440 : window.innerWidth - 32);
    const panelH = Math.min(600, Math.round(window.innerHeight * 0.82));
    const maxLeft = Math.max(pad, window.innerWidth - panelW - pad);
    const maxTop = Math.max(pad, window.innerHeight - panelH - pad);
    // Align popup near the dragged launcher horizontally & vertically while keeping it fully visible
    const preferredLeft =
      fabPos.left > window.innerWidth / 2
        ? fabPos.left - panelW + 110
        : fabPos.left;
    const preferredTop =
      fabPos.top > window.innerHeight / 2
        ? fabPos.top - panelH + 46
        : fabPos.top;
    return {
      left: Math.min(maxLeft, Math.max(pad, Math.round(preferredLeft))),
      top: Math.min(maxTop, Math.max(pad, Math.round(preferredTop))),
      right: "auto",
      bottom: "auto",
    };
  })();

  useEffect(() => {
    setLocalLocked(hasLocalViraAssessmentLock());
    const onLockChange = () => setLocalLocked(hasLocalViraAssessmentLock());
    window.addEventListener(VIRA_ASSESSMENT_LOCK_EVENT, onLockChange);
    return () => window.removeEventListener(VIRA_ASSESSMENT_LOCK_EVENT, onLockChange);
  }, []);

  const isAssessmentLocked =
    localLocked ||
    isAssessmentRoutePath(pathname) ||
    hasActiveQuizAttemptSession(quizAttemptSessions, currentUser?.id);

  useEffect(() => {
    if (isAssessmentLocked && open) {
      setOpen(false);
    }
  }, [isAssessmentLocked, open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, open]);

  if (
    !isAuthenticated ||
    !can("use_ai_chatbot") ||
    pathname === "/assistant" ||
    isAssessmentLocked
  ) {
    return null;
  }

  const starters =
    QUICK_PROMPTS_BY_ROLE[currentUser?.role || "trainee"] ||
    QUICK_PROMPTS_BY_ROLE.trainee;

  const askQuestion = async (rawQ: string) => {
    const q = rawQ.trim();
    if (!q || sending) return;
    setInput("");
    setSending(true);
    const optimisticUser: ChatMessageRecord = {
      id: `opt-${Date.now()}`,
      sessionId: sessionId || "temp",
      userId: currentUser.id,
      role: "user",
      content: q,
      sources: [],
      ctaLinks: [],
      grounded: true,
      createdAt: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimisticUser]);
    try {
      const res = await fetch("/api/chatbot", {
        method: "POST",
        credentials: "same-origin",
        headers: withCsrfHeaders({ "Content-Type": "application/json" }),
        body: JSON.stringify({ question: q, sessionId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        session?: { id: string };
        userMessage?: ChatMessageRecord;
        assistantMessage?: ChatMessageRecord;
      };
      if (!res.ok || !json.ok || !json.assistantMessage) {
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            sessionId: sessionId || "temp",
            userId: currentUser.id,
            role: "assistant",
          content:
            json.error ||
            "Gagal memproses pertanyaan di layanan Vira (Virtual Assistant Megaversity).",
            sources: [],
            ctaLinks: [],
            grounded: false,
            createdAt: new Date().toISOString(),
          },
        ]);
        return;
      }
      if (json.session?.id) setSessionId(json.session.id);
      setMessages((prev) => [
        ...prev.filter((m) => m.id !== optimisticUser.id),
        ...(json.userMessage ? [json.userMessage] : [optimisticUser]),
        json.assistantMessage!,
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: `err-net-${Date.now()}`,
          sessionId: sessionId || "temp",
          userId: currentUser.id,
          role: "assistant",
          content:
            "Koneksi ke layanan Vira (Virtual Assistant Megaversity) gagal atau terputus. Silakan coba lagi beberapa saat.",
          sources: [],
          ctaLinks: [],
          grounded: false,
          createdAt: new Date().toISOString(),
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="no-print">
      {!open && (
        <button
          ref={fabRef}
          type="button"
          onPointerDown={handleFabPointerDown}
          onPointerMove={handleFabPointerMove}
          onPointerUp={handleFabPointerEnd}
          onPointerCancel={handleFabPointerEnd}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              setOpen(true);
            }
          }}
          style={
            fabPos
              ? { left: `${fabPos.left}px`, top: `${fabPos.top}px` }
              : undefined
          }
          title="Klik untuk membuka Vira • Seret untuk memindahkan posisi"
          aria-label="Buka Vira - Virtual Assistant Megaversity (dapat diseret untuk dipindahkan)"
          className={`fixed z-40 inline-flex items-center gap-1.5 pl-2 pr-3.5 py-1.5 rounded-full bg-[#006d5b] hover:bg-[#005749] text-white text-xs font-semibold shadow-lg border border-[#005749] touch-none select-none ${
            dragging ? "cursor-grabbing scale-105 shadow-xl" : "cursor-grab transition-shadow"
          } ${fabPos ? "" : "bottom-20 lg:bottom-6 right-4 lg:right-6"}`}
        >
          <GripVertical className="w-3.5 h-3.5 text-emerald-200/90 shrink-0" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/vira-avatar.png"
            alt="Vira"
            draggable={false}
            className="h-8 w-auto object-contain shrink-0 pointer-events-none"
          />
          <span className="pointer-events-none">Vira</span>
        </button>
      )}

      {open && (
        <div
          aria-label="Widget Vira - Virtual Assistant Megaversity"
          style={popupStyle}
          className={`fixed z-50 w-[calc(100vw-2rem)] sm:w-[440px] md:w-[480px] h-[600px] max-h-[82vh] bg-[#efeae2] rounded-2xl border border-[#d1d7db] shadow-2xl flex flex-col overflow-hidden ${
            popupStyle ? "" : "bottom-20 lg:bottom-6 right-4 lg:right-6"
          }`}
        >
          <div className="px-4 py-3 bg-[#006d5b] text-white flex items-center justify-between gap-2 border-b border-[#005749]">
            <div className="flex items-center gap-2.5 min-w-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/vira-avatar.png"
                alt="Vira"
                className="h-10 w-auto object-contain shrink-0"
              />
              <div className="min-w-0">
                <p className="text-sm font-bold truncate">Vira</p>
                <p className="text-[11px] text-emerald-100 truncate flex items-center gap-1.5">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-emerald-300 shrink-0" />
                  Virtual Assistant Megaversity
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {fabPos && (
                <button
                  type="button"
                  onClick={handleResetFabPosition}
                  title="Kembalikan posisi ikon Vira ke kanan bawah"
                  aria-label="Reset posisi ikon Vira"
                  className="p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-white/10 transition"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}
              <Link
                href="/assistant"
                onClick={() => {
                  setOpen(false);
                  dispatchNavigationStart("/assistant");
                }}
                title="Buka tampilan penuh"
                className="p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-white/10 transition"
              >
                <Maximize2 className="w-4 h-4" />
              </Link>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Tutup asisten"
                className="p-1.5 rounded-lg text-emerald-100 hover:text-white hover:bg-white/10 transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 overflow-y-auto px-3.5 py-3.5 space-y-2.5 bg-[#efeae2]"
            style={{
              backgroundImage: "radial-gradient(rgba(17, 27, 33, 0.06) 1px, transparent 1px)",
              backgroundSize: "18px 18px",
            }}
          >
            {messages.length === 0 ? (
              <div className="space-y-3 pt-1">
                <div className="mx-auto w-fit px-3 py-0.5 rounded-lg bg-white/90 border border-black/5 text-[10px] font-medium text-[#54656f]">
                  Hari Ini
                </div>
                <div className="bg-white rounded-2xl rounded-tl-xs border border-[#e5e0d8] p-3.5 text-xs text-[#111b21] leading-relaxed shadow-xs">
                  Halo! Saya <strong className="text-[#006d5b]">Vira</strong>, Virtual Assistant Megaversity.{" "}
                  {currentUser?.role === "trainee"
                    ? "Tanyakan tugas aktif, jadwal, cara menggunakan fitur LMS, materi pelatihan, maupun topik umum lainnya."
                    : "Tanyakan tanggungan review, jadwal, fitur LMS, dokumentasi internal sesuai peran, maupun topik umum lainnya."}
                </div>
                <p className="text-[11px] font-semibold text-[#54656f] px-1">
                  Pesan Cepat:
                </p>
                <div className="space-y-1.5">
                  {starters.map((q) => (
                    <button
                      key={q}
                      type="button"
                      onClick={() => void askQuestion(q)}
                      className="w-full text-left px-3.5 py-2.5 rounded-xl bg-white hover:bg-[#e7f8f3] border border-[#e2ddd5] hover:border-[#9cd8c8] text-xs text-[#111b21] transition shadow-xs"
                    >
                      {q}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <div className="mx-auto w-fit px-3 py-0.5 rounded-lg bg-white/90 border border-black/5 text-[10px] font-medium text-[#54656f]">
                  Hari Ini
                </div>
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`flex ${m.role === "user" ? "justify-end" : "items-start gap-2 justify-start"}`}
                  >
                    {m.role !== "user" && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src="/vira-avatar.png"
                        alt="Vira"
                        className="h-8 w-auto object-contain shrink-0 mt-0.5"
                      />
                    )}
                    <div
                      className={`${
                        m.role === "user"
                          ? "max-w-[85%] bg-[#d9fdd3] border border-[#c2efc0] text-[#111b21] rounded-2xl rounded-tr-xs"
                          : "max-w-[85%] bg-white border border-[#e5e0d8] text-[#111b21] rounded-2xl rounded-tl-xs"
                      } px-3.5 py-2 shadow-xs`}
                    >
                      {m.role === "user" ? (
                        <div className="space-y-1">
                          <p className="text-xs leading-relaxed whitespace-pre-wrap break-words">
                            {m.content}
                          </p>
                          <div className="flex items-center justify-end gap-1 text-[10px] text-[#667781]">
                            <span>{formatWidgetMsgTime(m.createdAt)}</span>
                            <span aria-hidden="true" className="text-[#027eb5] font-bold leading-none">
                              ✓✓
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <FormattedBotContent content={m.content} />
                          {m.ctaLinks && m.ctaLinks.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-1.5 border-t border-slate-100">
                              {m.ctaLinks.map((cta) => (
                                <Link
                                  key={cta.href}
                                  href={cta.href}
                                  onClick={() => dispatchNavigationStart(cta.href)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#e7f8f3] hover:bg-[#d2f2e9] border border-[#bfe8dc] text-[#006d5b] text-[11px] font-semibold transition"
                                >
                                  {cta.label}
                                  <ArrowUpRight className="w-3 h-3" />
                                </Link>
                              ))}
                            </div>
                          )}
                          {m.sources &&
                            m.sources.length > 0 &&
                            (currentUser?.role === "trainer" ||
                              currentUser?.role === "admin" ||
                              currentUser?.role === "kepala_admin") && (
                            <div className="pt-1.5 border-t border-slate-100 text-[10px] text-[#54656f] space-y-0.5">
                              <span className="font-semibold flex items-center gap-1 text-[#006d5b]">
                                <BookOpen className="w-3 h-3" /> Sumber Internal:
                              </span>
                              {m.sources.slice(0, 2).map((s, idx) => (
                                <div key={idx} className="truncate">
                                  • {s.title}
                                </div>
                              ))}
                            </div>
                          )}
                          <div className="flex items-center justify-end text-[10px] text-[#667781]">
                            <span>{formatWidgetMsgTime(m.createdAt)}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </>
            )}
            {sending && (
              <div className="flex items-center gap-2 text-xs text-[#54656f] bg-white/90 w-fit px-3 py-1.5 rounded-xl border border-black/5">
                <OpenBookAnimation size="xs" />
                Vira sedang mengetik...
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div className="px-3 pt-2 pb-1 bg-[#f0f2f5] border-t border-[#d1d7db] flex flex-wrap gap-1.5">
            {[
              { label: "Cek Tugas", prompt: "Apakah saya masih ada tugas?" },
              { label: "Briefing Hari Ini", prompt: "Briefing saya hari ini" },
              { label: "Notifikasi", prompt: "Cek notifikasi saya" },
            ].map((chip) => (
              <button
                key={chip.label}
                type="button"
                disabled={sending}
                onClick={() => void askQuestion(chip.prompt)}
                className="px-2.5 py-1 rounded-full bg-white hover:bg-[#e7f8f3] border border-[#d1d7db] hover:border-[#9cd8c8] text-[10px] font-semibold text-[#006d5b] transition disabled:opacity-40"
              >
                {chip.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void askQuestion(input);
            }}
            className="px-3 pb-3 pt-1.5 bg-[#f0f2f5] flex items-center gap-2"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ketik pesan ke Vira..."
              className="flex-1 px-4 py-2 rounded-full bg-white border border-[#d1d7db] text-xs text-[#111b21] focus:outline-none focus:ring-2 focus:ring-[#008069]/20 focus:border-[#008069]"
            />
            <button
              type="submit"
              disabled={sending || !input.trim()}
              aria-label="Kirim pertanyaan"
              className="p-2.5 rounded-full bg-[#008069] hover:bg-[#006d5b] text-white disabled:opacity-40 transition"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
