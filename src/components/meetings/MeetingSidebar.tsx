"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { ConnectionQuality } from "livekit-client";
import {
  ArrowDown,
  Camera,
  CameraOff,
  Check,
  Crown,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  Pin,
  Search,
  Send,
  Shield,
  Smile,
  UserCheck,
  UserMinus,
  Users,
  X,
} from "lucide-react";
import {
  CHAT_QUICK_EMOJIS,
  getAvatarGradient,
  getInitials,
  VirtualMessageDTO,
  VirtualParticipantDTO,
  VirtualRoomDTO,
} from "@/lib/meeting-types";
import type { LiveParticipantView } from "./types";

interface MeetingSidebarProps {
  open: boolean;
  activeTab: "participants" | "chat";
  room: VirtualRoomDTO;
  currentUserId: string;
  isHost: boolean;
  liveParticipants: LiveParticipantView[];
  waitingParticipants: VirtualParticipantDTO[];
  pinnedIdentity: string | null;
  messages: VirtualMessageDTO[];
  hasMoreMessages: boolean;
  loadingMoreMessages: boolean;
  sendingMessage: boolean;
  onChangeTab: (tab: "participants" | "chat") => void;
  onClose: () => void;
  onTogglePin: (identity: string) => void;
  onParticipantAction: (
    targetUserId: string,
    action:
      | "admit"
      | "reject"
      | "mute"
      | "remove"
      | "toggle_screen_share"
      | "promote_moderator"
      | "demote_moderator"
      | "transfer_host"
      | "lower_hand",
    value?: boolean
  ) => void;
  onSendMessage: (content: string) => Promise<boolean>;
  onLoadMoreMessages: () => void;
}

function formatMessageTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return "";
  }
}

function connectionLabel(q: ConnectionQuality): string {
  if (q === ConnectionQuality.Excellent) return "Sangat Baik";
  if (q === ConnectionQuality.Good) return "Baik";
  if (q === ConnectionQuality.Poor) return "Lemah";
  if (q === ConnectionQuality.Lost) return "Terputus";
  return "Normal";
}

export const MeetingSidebar: React.FC<MeetingSidebarProps> = ({
  open,
  activeTab,
  room,
  currentUserId,
  isHost,
  liveParticipants,
  waitingParticipants,
  pinnedIdentity,
  messages,
  hasMoreMessages,
  loadingMoreMessages,
  sendingMessage,
  onChangeTab,
  onClose,
  onTogglePin,
  onParticipantAction,
  onSendMessage,
  onLoadMoreMessages,
}) => {
  const [participantSearch, setParticipantSearch] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [showScrollBottom, setShowScrollBottom] = useState(false);

  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const isAtBottomRef = useRef(true);

  const raisedHandQueue = useMemo(() => {
    return liveParticipants
      .filter((p) => p.isHandRaised)
      .sort((a, b) =>
        (a.handRaisedAt || "").localeCompare(b.handRaisedAt || "")
      );
  }, [liveParticipants]);

  const filteredParticipants = useMemo(() => {
    const q = participantSearch.trim().toLowerCase();
    if (!q) return liveParticipants;
    return liveParticipants.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q) ||
        p.participantRole.toLowerCase().includes(q)
    );
  }, [liveParticipants, participantSearch]);

  // Smart auto-scroll for incoming messages
  useEffect(() => {
    const box = chatScrollRef.current;
    if (!box || activeTab !== "chat" || !open) return;
    if (isAtBottomRef.current) {
      box.scrollTop = box.scrollHeight;
      setShowScrollBottom(false);
    } else if (messages.length > 0) {
      setShowScrollBottom(true);
    }
  }, [messages.length, activeTab, open]);

  const handleChatScroll = () => {
    const box = chatScrollRef.current;
    if (!box) return;
    const distanceFromBottom = box.scrollHeight - box.scrollTop - box.clientHeight;
    const atBottom = distanceFromBottom < 64;
    isAtBottomRef.current = atBottom;
    if (atBottom) setShowScrollBottom(false);
  };

  const scrollToBottom = () => {
    const box = chatScrollRef.current;
    if (!box) return;
    box.scrollTo({ top: box.scrollHeight, behavior: "smooth" });
    isAtBottomRef.current = true;
    setShowScrollBottom(false);
  };

  const handleSubmitChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = chatInput.trim();
    if (!trimmed || sendingMessage) return;
    const ok = await onSendMessage(trimmed);
    if (ok) {
      setChatInput("");
      setEmojiOpen(false);
      isAtBottomRef.current = true;
      setTimeout(scrollToBottom, 40);
    }
  };

  if (!open) return null;

  const canChat = room.allowParticipantChat || room.canModerate;

  return (
    <aside
      aria-label="Panel Peserta dan Chat Meeting"
      className="fixed inset-x-0 bottom-0 top-14 z-40 lg:static lg:inset-auto lg:w-80 xl:w-96 shrink-0 bg-slate-900 border-t lg:border-t-0 lg:border-l border-slate-800 flex flex-col max-h-[calc(100dvh-3.5rem)] lg:max-h-none"
    >
      {/* Tab Header */}
      <div className="shrink-0 px-3 py-2.5 border-b border-slate-800 flex items-center justify-between gap-2 bg-slate-950/60">
        <div className="grid grid-cols-2 gap-1 flex-1 bg-slate-900 p-1 rounded-xl border border-slate-800">
          <button
            type="button"
            onClick={() => onChangeTab("participants")}
            className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
              activeTab === "participants"
                ? "bg-blue-600 text-white shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            <span>Peserta ({liveParticipants.length})</span>
          </button>

          <button
            type="button"
            onClick={() => onChangeTab("chat")}
            className={`py-1.5 px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition ${
              activeTab === "chat"
                ? "bg-blue-600 text-white shadow"
                : "text-slate-400 hover:text-white"
            }`}
          >
            <MessageSquare className="w-3.5 h-3.5" />
            <span>Live Chat</span>
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          title="Tutup Panel"
          className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* TAB 1: PARTICIPANTS PANEL */}
      {activeTab === "participants" ? (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-4">
          {/* Search Participants */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={participantSearch}
              onChange={(e) => setParticipantSearch(e.target.value)}
              placeholder="Cari nama atau username peserta..."
              className="w-full pl-9 pr-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
          </div>

          {/* Waiting Room Queue (Host / Moderator Only) */}
          {room.canModerate && waitingParticipants.length > 0 && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-amber-300">
                <span className="inline-flex items-center gap-1.5">
                  <UserCheck className="w-3.5 h-3.5" />
                  Waiting Room ({waitingParticipants.length})
                </span>
              </div>
              <div className="space-y-2">
                {waitingParticipants.map((wp) => (
                  <div
                    key={wp.userId}
                    className="rounded-lg bg-slate-950/70 border border-slate-800 p-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {wp.displayName}
                      </div>
                      <div className="text-[10px] text-slate-400 truncate">
                        @{wp.username} • {wp.lmsRole}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => onParticipantAction(wp.userId, "admit")}
                        title="Terima Masuk"
                        className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Check className="w-3 h-3" />
                        Terima
                      </button>
                      <button
                        type="button"
                        onClick={() => onParticipantAction(wp.userId, "reject")}
                        title="Tolak"
                        className="p-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white transition"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Raise Hand Queue */}
          {raisedHandQueue.length > 0 && (
            <div className="rounded-xl border border-blue-500/35 bg-blue-500/10 p-3 space-y-2">
              <div className="text-xs font-bold text-blue-300 flex items-center gap-1.5">
                <Hand className="w-3.5 h-3.5 text-amber-400" />
                <span>Antrean Angkat Tangan ({raisedHandQueue.length})</span>
              </div>
              <div className="space-y-1.5">
                {raisedHandQueue.map((hp, idx) => (
                  <div
                    key={hp.identity}
                    className="flex items-center justify-between gap-2 bg-slate-950/60 border border-slate-800 rounded-lg px-2.5 py-1.5 text-xs"
                  >
                    <span className="truncate text-white font-medium">
                      #{idx + 1} {hp.displayName}
                    </span>
                    {(room.canModerate || hp.identity === currentUserId) && (
                      <button
                        type="button"
                        onClick={() => onParticipantAction(hp.identity, "lower_hand")}
                        className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold shrink-0"
                      >
                        Turunkan
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Active Participants List */}
          <div className="space-y-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 px-1">
              Di Dalam Ruangan ({filteredParticipants.length})
            </div>

            {filteredParticipants.map((p) => {
              const isSelf = p.identity === currentUserId;
              const targetIsHost = p.participantRole === "host";
              const canManageTarget =
                room.canModerate && !isSelf && (!targetIsHost || isHost);

              return (
                <div
                  key={p.identity}
                  className="rounded-xl bg-slate-950/70 border border-slate-800/90 p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-full bg-gradient-to-br ${getAvatarGradient(
                          p.identity
                        )} text-white text-xs font-bold flex items-center justify-center shrink-0 ${
                          p.isSpeaking ? "ring-2 ring-blue-400" : ""
                        }`}
                      >
                        {getInitials(p.displayName)}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-white truncate">
                            {p.displayName}
                            {isSelf ? " (Anda)" : ""}
                          </span>
                          {p.participantRole === "host" && (
                            <Crown className="w-3 h-3 text-amber-400 shrink-0" />
                          )}
                          {p.participantRole === "moderator" && (
                            <Shield className="w-3 h-3 text-sky-400 shrink-0" />
                          )}
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          @{p.username} • {connectionLabel(p.connectionQuality)}
                        </div>
                      </div>
                    </div>

                    {/* Live Hardware Status Icons */}
                    <div className="flex items-center gap-1.5 shrink-0">
                      {p.isHandRaised && (
                        <Hand className="w-3.5 h-3.5 text-amber-400" />
                      )}
                      {p.isScreenSharing && (
                        <MonitorUp className="w-3.5 h-3.5 text-blue-400" />
                      )}
                      {p.isMicEnabled ? (
                        <Mic className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <MicOff className="w-3.5 h-3.5 text-rose-400" />
                      )}
                      {p.isCameraEnabled ? (
                        <Camera className="w-3.5 h-3.5 text-emerald-400" />
                      ) : (
                        <CameraOff className="w-3.5 h-3.5 text-slate-500" />
                      )}
                    </div>
                  </div>

                  {/* Quick Actions Row */}
                  <div className="flex flex-wrap items-center gap-1 pt-1 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => onTogglePin(p.identity)}
                      className={`px-2 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 transition ${
                        pinnedIdentity === p.identity
                          ? "bg-blue-600 text-white"
                          : "bg-slate-800 hover:bg-slate-700 text-slate-300"
                      }`}
                    >
                      <Pin className="w-3 h-3" />
                      {pinnedIdentity === p.identity ? "Unpin" : "Pin"}
                    </button>

                    {canManageTarget && (
                      <>
                        {p.isMicEnabled && (
                          <button
                            type="button"
                            onClick={() => onParticipantAction(p.identity, "mute")}
                            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-amber-600/30 text-amber-300 text-[10px] font-semibold"
                          >
                            Mute
                          </button>
                        )}

                        {p.participantRole === "participant" && (
                          <button
                            type="button"
                            onClick={() =>
                              onParticipantAction(
                                p.identity,
                                "toggle_screen_share",
                                !p.canShareScreen
                              )
                            }
                            className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-sky-300 text-[10px] font-semibold"
                          >
                            {p.canShareScreen ? "Cabut Share" : "Izinkan Share"}
                          </button>
                        )}

                        {isHost && !targetIsHost && (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                onParticipantAction(
                                  p.identity,
                                  p.participantRole === "moderator"
                                    ? "demote_moderator"
                                    : "promote_moderator"
                                )
                              }
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-semibold"
                            >
                              {p.participantRole === "moderator" ? "Lepas Mod" : "Jadikan Mod"}
                            </button>

                            <button
                              type="button"
                              onClick={() =>
                                onParticipantAction(p.identity, "transfer_host")
                              }
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-amber-600/30 text-amber-300 text-[10px] font-semibold"
                            >
                              Transfer Host
                            </button>
                          </>
                        )}

                        <button
                          type="button"
                          onClick={() => onParticipantAction(p.identity, "remove")}
                          className="px-2 py-1 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-[10px] font-semibold inline-flex items-center gap-1 ml-auto transition"
                        >
                          <UserMinus className="w-3 h-3" />
                          Keluarkan
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        /* TAB 2: LIVE CHAT PANEL */
        <div className="flex-1 min-h-0 flex flex-col relative">
          <div
            ref={chatScrollRef}
            onScroll={handleChatScroll}
            className="flex-1 min-h-0 overflow-y-auto p-3 space-y-3"
          >
            {hasMoreMessages && (
              <div className="text-center">
                <button
                  type="button"
                  disabled={loadingMoreMessages}
                  onClick={onLoadMoreMessages}
                  className="px-3 py-1 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-300 text-[11px] font-semibold disabled:opacity-50"
                >
                  {loadingMoreMessages ? "Memuat..." : "Muat pesan sebelumnya"}
                </button>
              </div>
            )}

            {messages.length === 0 ? (
              <div className="text-center py-10 text-xs text-slate-500">
                Belum ada pesan. Mulailah percakapan dengan peserta lain.
              </div>
            ) : (
              messages.map((msg) => {
                if (msg.messageType === "system" || msg.messageType === "notification") {
                  return (
                    <div key={msg.id} className="flex justify-center">
                      <div
                        className={`px-3 py-1 rounded-full text-[11px] text-center max-w-[90%] border ${
                          msg.messageType === "notification"
                            ? "bg-blue-500/10 border-blue-500/30 text-blue-200"
                            : "bg-slate-800/80 border-slate-700/80 text-slate-300"
                        }`}
                      >
                        <span>{msg.messageContent}</span>
                        <span className="ml-1.5 text-[10px] text-slate-500">
                          {formatMessageTime(msg.createdAt)}
                        </span>
                      </div>
                    </div>
                  );
                }

                const isOwn = msg.senderId === currentUserId;
                return (
                  <div
                    key={msg.id}
                    className={`flex items-start gap-2 ${
                      isOwn ? "flex-row-reverse" : "flex-row"
                    }`}
                  >
                    <div
                      className={`w-7 h-7 rounded-full bg-gradient-to-br ${getAvatarGradient(
                        msg.senderId || msg.senderName
                      )} text-white text-[10px] font-bold flex items-center justify-center shrink-0 mt-0.5`}
                    >
                      {getInitials(msg.senderName)}
                    </div>
                    <div
                      className={`max-w-[78%] space-y-0.5 ${
                        isOwn ? "items-end text-right" : "items-start text-left"
                      }`}
                    >
                      <div
                        className={`flex items-center gap-1.5 text-[10px] text-slate-400 ${
                          isOwn ? "justify-end" : "justify-start"
                        }`}
                      >
                        <span className="font-semibold text-slate-300">
                          {isOwn ? "Anda" : msg.senderName}
                        </span>
                        <span>{formatMessageTime(msg.createdAt)}</span>
                      </div>
                      <div
                        className={`px-3 py-2 rounded-2xl text-xs leading-relaxed break-words whitespace-pre-wrap ${
                          isOwn
                            ? "bg-blue-600 text-white rounded-tr-sm"
                            : "bg-slate-800 text-slate-100 rounded-tl-sm border border-slate-700/80"
                        }`}
                      >
                        {msg.messageContent}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {showScrollBottom && (
            <button
              type="button"
              onClick={scrollToBottom}
              className="absolute bottom-20 left-1/2 -translate-x-1/2 px-3 py-1 rounded-full bg-blue-600 hover:bg-blue-500 text-white text-[11px] font-semibold shadow-lg inline-flex items-center gap-1"
            >
              <ArrowDown className="w-3 h-3" />
              Pesan baru
            </button>
          )}

          {/* Emoji Picker Strip */}
          {emojiOpen && canChat && (
            <div className="shrink-0 px-3 py-2 border-t border-slate-800 bg-slate-950/90 flex flex-wrap gap-1">
              {CHAT_QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setChatInput((prev) => `${prev}${em}`)}
                  className="w-8 h-8 rounded-lg hover:bg-slate-800 text-base flex items-center justify-center transition"
                >
                  {em}
                </button>
              ))}
            </div>
          )}

          {/* Chat Composer */}
          <form
            onSubmit={handleSubmitChat}
            className="shrink-0 p-2.5 border-t border-slate-800 bg-slate-950/90 flex items-center gap-2"
          >
            {!canChat ? (
              <div className="w-full text-center text-[11px] text-slate-400 py-1.5">
                Live chat peserta sedang dinonaktifkan oleh Host.
              </div>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => setEmojiOpen((v) => !v)}
                  title="Sisipkan Emoji"
                  className={`p-2 rounded-xl transition ${
                    emojiOpen
                      ? "bg-blue-600 text-white"
                      : "text-slate-400 hover:text-white hover:bg-slate-800"
                  }`}
                >
                  <Smile className="w-4 h-4" />
                </button>

                <input
                  type="text"
                  maxLength={1500}
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Tulis pesan untuk semua peserta..."
                  className="flex-1 min-w-0 px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                />

                <button
                  type="submit"
                  disabled={sendingMessage || !chatInput.trim()}
                  title="Kirim Pesan"
                  className="p-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-white transition shrink-0"
                >
                  <Send className="w-4 h-4" />
                </button>
              </>
            )}
          </form>
        </div>
      )}
    </aside>
  );
};
