"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  ChevronDown,
  MessageCircle,
  SendHorizontal,
  ShieldAlert,
  Sparkles,
  X,
} from "lucide-react";
import { withCsrfHeaders } from "@/lib/client-csrf";

export const PUBLIC_VIRA_OPEN_EVENT = "lms:open-public-vira";

export function dispatchOpenPublicVira(prompt?: string) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<{ prompt?: string }>(PUBLIC_VIRA_OPEN_EVENT, {
      detail: { prompt },
    })
  );
}

interface PublicViraCta {
  label: string;
  href: string;
}

interface PublicViraMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  ctaLinks?: PublicViraCta[];
  timeLabel: string;
}

const PUBLIC_QUICK_PROMPTS = [
  "Cara login & aktivasi akun?",
  "Cara cek keaslian sertifikat?",
  "Di mana lokasi Training Center Bandung?",
  "Bagaimana ikut kuis pakai kode?",
];

function nowTimeLabel() {
  return new Date().toLocaleTimeString("id-ID", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function FormattedPublicViraText({ text }: { text: string }) {
  const lines = text.split("\n");
  return (
    <div className="space-y-1.5 text-[13.5px] leading-relaxed break-words">
      {lines.map((line, i) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={i} className="h-1" />;

        const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
        return (
          <p key={i}>
            {parts.map((part, j) => {
              if (part.startsWith("**") && part.endsWith("**")) {
                return (
                  <strong key={j} className="font-semibold text-slate-900">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              if (part.startsWith("`") && part.endsWith("`")) {
                return (
                  <code
                    key={j}
                    className="px-1.5 py-0.5 rounded bg-slate-200/80 text-slate-900 font-mono text-[12px]"
                  >
                    {part.slice(1, -1)}
                  </code>
                );
              }
              return <React.Fragment key={j}>{part}</React.Fragment>;
            })}
          </p>
        );
      })}
    </div>
  );
}

export const PublicViraWidget: React.FC = () => {
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"public" | "authenticated">("public");
  const [authUserName, setAuthUserName] = useState<string | null>(null);
  const [sessionId, setSessionId] = useState<string | undefined>(undefined);
  const [assessmentLockMsg, setAssessmentLockMsg] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [messages, setMessages] = useState<PublicViraMessage[]>([
    {
      id: "public-vira-welcome",
      role: "assistant",
      content:
        "Halo! Saya **Vira (Virtual Assistant Megaversity)**. Ada yang bisa Vira bantu terkait masuk portal LMS, verifikasi sertifikat, kuis kode/QR, atau lokasi Training Center Bandung?",
      ctaLinks: [
        { label: "Masuk Portal LMS", href: "/login" },
        { label: "Cek Sertifikat", href: "#cek-sertifikat" },
      ],
      timeLabel: "Online",
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    fetch("/api/chatbot/public", {
      method: "GET",
      credentials: "same-origin",
      cache: "no-store",
    })
      .then((res) => res.json())
      .then(
        (json: {
          ok?: boolean;
          mode?: "public" | "authenticated";
          user?: { fullName?: string };
          assessmentLocked?: boolean;
          assessmentLockMessage?: string;
        }) => {
          if (!active || !json?.ok) return;
          if (json.mode === "authenticated" && json.user?.fullName) {
            setMode("authenticated");
            setAuthUserName(json.user.fullName);
          }
          if (json.assessmentLocked && json.assessmentLockMessage) {
            setAssessmentLockMsg(json.assessmentLockMessage);
          }
        }
      )
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (open && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, messages, sending]);

  const sendQuestion = useCallback(
    async (rawText: string) => {
      const q = rawText.trim();
      if (!q || sending || assessmentLockMsg) return;

      setErrorMsg(null);
      setInput("");
      const userMsg: PublicViraMessage = {
        id: `u-${Date.now()}`,
        role: "user",
        content: q,
        timeLabel: nowTimeLabel(),
      };
      const nextHistory = [...messages, userMsg];
      setMessages(nextHistory);
      setSending(true);

      try {
        const res = await fetch("/api/chatbot/public", {
          method: "POST",
          credentials: "same-origin",
          headers: withCsrfHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({
            question: q,
            sessionId,
            history: nextHistory
              .slice(-6)
              .map((m) => ({ role: m.role, content: m.content })),
          }),
        });
        const json = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          mode?: "public" | "authenticated";
          sessionId?: string;
          answer?: string;
          ctaLinks?: PublicViraCta[];
          assessmentLocked?: boolean;
          error?: string;
        };

        if (!res.ok || !json.ok || !json.answer) {
          if (json.assessmentLocked) {
            setAssessmentLockMsg(
              json.error ||
                "Vira dinonaktifkan sementara selama sesi kuis/tugas berlangsung."
            );
          } else {
            setErrorMsg(json.error || "Vira sedang sibuk. Silakan coba lagi.");
          }
          return;
        }

        if (json.sessionId) setSessionId(json.sessionId);
        if (json.mode === "authenticated") setMode("authenticated");

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "assistant",
            content: json.answer || "",
            ctaLinks: json.ctaLinks || [],
            timeLabel: nowTimeLabel(),
          },
        ]);
      } catch {
        setErrorMsg("Gagal terhubung ke layanan Vira.");
      } finally {
        setSending(false);
      }
    },
    [assessmentLockMsg, messages, sending, sessionId]
  );

  useEffect(() => {
    const handler = (ev: Event) => {
      const customEv = ev as CustomEvent<{ prompt?: string }>;
      setOpen(true);
      const prompt = customEv.detail?.prompt?.trim();
      if (prompt) {
        void sendQuestion(prompt);
      } else {
        setTimeout(() => inputRef.current?.focus(), 60);
      }
    };
    window.addEventListener(PUBLIC_VIRA_OPEN_EVENT, handler);
    return () => window.removeEventListener(PUBLIC_VIRA_OPEN_EVENT, handler);
  }, [sendQuestion]);

  const handleCtaNavigate = (href: string) => {
    if (href.startsWith("#")) {
      setOpen(false);
      const target = document.getElementById(href.slice(1));
      target?.scrollIntoView({ behavior: "smooth" });
    }
  };

  return (
    <div className="fixed bottom-4 right-4 sm:bottom-6 sm:right-6 z-50 flex flex-col items-end gap-3">
      {open && (
        <div
          role="dialog"
          aria-label="Vira Virtual Assistant Megaversity"
          className="w-[calc(100vw-2rem)] sm:w-[400px] md:w-[430px] h-[520px] max-h-[82vh] bg-[#EFEAE2] rounded-2xl border border-[#D1D7DB] shadow-2xl flex flex-col overflow-hidden"
        >
          {/* WhatsApp Header Bar */}
          <div className="bg-[#008069] text-white px-4 py-3 flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative shrink-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/vira-avatar.png"
                  alt="Vira"
                  className="w-10 h-10 rounded-full object-cover object-top bg-white border border-white/60"
                />
                <span
                  className="absolute bottom-0 right-0 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#008069]"
                  aria-hidden="true"
                />
              </div>
              <div className="min-w-0">
                <p className="font-bold text-sm leading-tight truncate">
                  Vira — Virtual Assistant
                </p>
                <p className="text-[11px] text-emerald-100 truncate">
                  {mode === "authenticated" && authUserName
                    ? `Terhubung: ${authUserName}`
                    : "Virtual Assistant Megaversity • Siap Membantu"}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Tutup jendela chat Vira"
              className="p-1.5 rounded-lg hover:bg-white/15 text-white transition"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {assessmentLockMsg ? (
            <div className="p-5 flex-1 flex flex-col items-center justify-center text-center gap-3 bg-white">
              <ShieldAlert className="w-10 h-10 text-amber-600" />
              <p className="text-sm font-bold text-slate-900">
                Vira Dinonaktifkan Selama Ujian / Kuis
              </p>
              <p className="text-xs text-slate-600 leading-relaxed">
                {assessmentLockMsg}
              </p>
            </div>
          ) : (
            <>
              {/* Chat Messages Viewport */}
              <div
                ref={scrollRef}
                className="flex-1 overflow-y-auto px-3.5 py-3 space-y-2.5"
              >
                {messages.map((msg) => {
                  const isUser = msg.role === "user";
                  return (
                    <div
                      key={msg.id}
                      className={`flex ${isUser ? "justify-end" : "justify-start"}`}
                    >
                      <div
                        className={`max-w-[86%] rounded-xl px-3.5 py-2.5 shadow-xs ${
                          isUser
                            ? "bg-[#D9FDD3] text-[#111B21] rounded-tr-xs"
                            : "bg-white text-[#111B21] rounded-tl-xs"
                        }`}
                      >
                        <FormattedPublicViraText text={msg.content} />

                        {!isUser && msg.ctaLinks && msg.ctaLinks.length > 0 && (
                          <div className="mt-2.5 pt-2 border-t border-slate-100 flex flex-wrap gap-1.5">
                            {msg.ctaLinks.map((cta) =>
                              cta.href.startsWith("#") ? (
                                <button
                                  key={`${msg.id}-${cta.label}`}
                                  type="button"
                                  onClick={() => handleCtaNavigate(cta.href)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E7F8F3] hover:bg-[#D2F2E8] text-[#006B58] text-[11px] font-semibold transition"
                                >
                                  <span>{cta.label}</span>
                                  <ArrowUpRight className="w-3 h-3" />
                                </button>
                              ) : cta.href.startsWith("http") ? (
                                <a
                                  key={`${msg.id}-${cta.label}`}
                                  href={cta.href}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E7F8F3] hover:bg-[#D2F2E8] text-[#006B58] text-[11px] font-semibold transition"
                                >
                                  <span>{cta.label}</span>
                                  <ArrowUpRight className="w-3 h-3" />
                                </a>
                              ) : (
                                <Link
                                  key={`${msg.id}-${cta.label}`}
                                  href={cta.href}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#E7F8F3] hover:bg-[#D2F2E8] text-[#006B58] text-[11px] font-semibold transition"
                                >
                                  <span>{cta.label}</span>
                                  <ArrowUpRight className="w-3 h-3" />
                                </Link>
                              )
                            )}
                          </div>
                        )}

                        <div className="mt-1 text-right text-[10px] text-[#667781]">
                          {msg.timeLabel}
                        </div>
                      </div>
                    </div>
                  );
                })}

                {sending && (
                  <div className="flex justify-start">
                    <div className="bg-white rounded-xl rounded-tl-xs px-3.5 py-2.5 shadow-xs text-xs text-slate-500">
                      Vira sedang mengetik jawaban...
                    </div>
                  </div>
                )}

                {errorMsg && (
                  <div className="rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700">
                    {errorMsg}
                  </div>
                )}
              </div>

              {/* Quick Chips */}
              <div className="px-3 py-2 bg-[#F7F5F2] border-t border-[#DFDDD8] flex items-center gap-1.5 overflow-x-auto">
                {PUBLIC_QUICK_PROMPTS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendQuestion(chip)}
                    className="shrink-0 px-2.5 py-1 rounded-full bg-white hover:bg-emerald-50 border border-slate-200 text-[11px] font-medium text-slate-700 hover:text-[#008069] transition disabled:opacity-50"
                  >
                    {chip}
                  </button>
                ))}
              </div>

              {/* Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void sendQuestion(input);
                }}
                className="px-3 py-2.5 bg-[#F0F2F5] border-t border-[#D1D7DB] flex items-center gap-2"
              >
                <input
                  ref={inputRef}
                  type="text"
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder="Tanyakan apa saja kepada Vira..."
                  className="flex-1 px-3.5 py-2 rounded-full bg-white border border-slate-200 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#008069]"
                />
                <button
                  type="submit"
                  disabled={sending || !input.trim()}
                  aria-label="Kirim pesan ke Vira"
                  className="w-9 h-9 rounded-full bg-[#008069] hover:bg-[#016D59] text-white flex items-center justify-center shrink-0 transition disabled:opacity-45"
                >
                  <SendHorizontal className="w-4 h-4" />
                </button>
              </form>
            </>
          )}
        </div>
      )}

      {/* Persistent Bottom-Right Launcher */}
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="group inline-flex items-center gap-2.5 pl-2 pr-4 py-2 rounded-full bg-[#008069] hover:bg-[#016D59] text-white shadow-lg border border-white/20 transition"
      >
        <div className="relative shrink-0">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/vira-avatar.png"
            alt="Asisten Vira"
            className="w-9 h-9 rounded-full object-cover object-top bg-white border border-white"
          />
          <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#008069]" />
        </div>
        <div className="text-left leading-tight">
          <span className="block text-xs font-bold">
            {open ? "Tutup Vira" : "Tanya Vira"}
          </span>
          <span className="block text-[10px] text-emerald-100">
            Virtual Assistant Megaversity
          </span>
        </div>
        {open ? (
          <ChevronDown className="w-4 h-4 opacity-90" />
        ) : (
          <MessageCircle className="w-4 h-4 opacity-90" />
        )}
      </button>
    </div>
  );
};

export const PublicViraStarterCard: React.FC = () => {
  const [quickPrompt, setQuickPrompt] = useState("");

  return (
    <div className="rounded-xl bg-white border border-emerald-200 p-4 space-y-3 shadow-xs">
      <div className="flex items-center gap-3">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/vira-avatar.png"
          alt="Vira Virtual Assistant Megaversity"
          className="w-11 h-11 rounded-full object-cover object-top border border-emerald-200 bg-emerald-50 shrink-0"
        />
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-sm text-slate-900">Vira</span>
            <span className="inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
              <Sparkles className="w-2.5 h-2.5" />
              Aktif
            </span>
          </div>
          <p className="text-[11px] text-slate-500">
            Virtual Assistant Megaversity — bantu pandu akses LMS &amp; sertifikasi
          </p>
        </div>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          dispatchOpenPublicVira(quickPrompt.trim() || undefined);
          setQuickPrompt("");
        }}
        className="flex items-center gap-2"
      >
        <input
          type="text"
          value={quickPrompt}
          onChange={(e) => setQuickPrompt(e.target.value)}
          placeholder="Tanya Vira (misal: cara cek sertifikat)..."
          className="flex-1 min-w-0 px-3 py-2 rounded-lg border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-900 placeholder:text-slate-400"
        />
        <button
          type="submit"
          className="px-3 py-2 rounded-lg bg-[#008069] hover:bg-[#016D59] text-white text-xs font-semibold shrink-0 transition"
        >
          Chat Vira
        </button>
      </form>
    </div>
  );
};
