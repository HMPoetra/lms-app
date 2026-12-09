export interface QuizOptionCardPalette {
  name: string;
  idleCard: string;
  selectedCard: string;
  idleBadge: string;
  selectedBadge: string;
  checkBadge: string;
  accentDot: string;
}

export const QUIZ_OPTION_PALETTES: readonly QuizOptionCardPalette[] = [
  {
    name: "ocean",
    idleCard:
      "bg-gradient-to-br from-blue-50 via-indigo-50/75 to-white border-blue-200/90 hover:border-blue-400 hover:from-blue-100/80 hover:to-indigo-50/80 text-slate-800 shadow-xs hover:shadow-md",
    selectedCard:
      "bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 border-indigo-700 text-white shadow-lg shadow-indigo-500/25 ring-4 ring-blue-200/80 scale-[1.01]",
    idleBadge:
      "bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-xs",
    selectedBadge: "bg-white text-indigo-700 shadow-sm",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-blue-500",
  },
  {
    name: "emerald",
    idleCard:
      "bg-gradient-to-br from-emerald-50 via-teal-50/75 to-white border-emerald-200/90 hover:border-emerald-400 hover:from-emerald-100/80 hover:to-teal-50/80 text-slate-800 shadow-xs hover:shadow-md",
    selectedCard:
      "bg-gradient-to-br from-emerald-500 via-teal-600 to-cyan-600 border-teal-700 text-white shadow-lg shadow-emerald-500/25 ring-4 ring-emerald-200/80 scale-[1.01]",
    idleBadge:
      "bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-xs",
    selectedBadge: "bg-white text-emerald-700 shadow-sm",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-emerald-500",
  },
  {
    name: "amber",
    idleCard:
      "bg-gradient-to-br from-amber-50 via-orange-50/75 to-white border-amber-200/90 hover:border-amber-400 hover:from-amber-100/80 hover:to-orange-50/80 text-slate-800 shadow-xs hover:shadow-md",
    selectedCard:
      "bg-gradient-to-br from-amber-500 via-orange-500 to-rose-500 border-orange-600 text-white shadow-lg shadow-orange-500/25 ring-4 ring-amber-200/80 scale-[1.01]",
    idleBadge:
      "bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-xs",
    selectedBadge: "bg-white text-orange-700 shadow-sm",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-amber-500",
  },
  {
    name: "rose",
    idleCard:
      "bg-gradient-to-br from-rose-50 via-pink-50/75 to-white border-rose-200/90 hover:border-rose-400 hover:from-rose-100/80 hover:to-pink-50/80 text-slate-800 shadow-xs hover:shadow-md",
    selectedCard:
      "bg-gradient-to-br from-rose-500 via-pink-600 to-fuchsia-600 border-pink-700 text-white shadow-lg shadow-rose-500/25 ring-4 ring-rose-200/80 scale-[1.01]",
    idleBadge:
      "bg-gradient-to-br from-rose-500 to-pink-600 text-white shadow-xs",
    selectedBadge: "bg-white text-rose-700 shadow-sm",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-rose-500",
  },
  {
    name: "violet",
    idleCard:
      "bg-gradient-to-br from-violet-50 via-fuchsia-50/75 to-white border-violet-200/90 hover:border-violet-400 hover:from-violet-100/80 hover:to-fuchsia-50/80 text-slate-800 shadow-xs hover:shadow-md",
    selectedCard:
      "bg-gradient-to-br from-violet-600 via-purple-600 to-fuchsia-600 border-purple-700 text-white shadow-lg shadow-purple-500/25 ring-4 ring-violet-200/80 scale-[1.01]",
    idleBadge:
      "bg-gradient-to-br from-violet-600 to-fuchsia-600 text-white shadow-xs",
    selectedBadge: "bg-white text-violet-700 shadow-sm",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-violet-500",
  },
  {
    name: "cyan",
    idleCard:
      "bg-gradient-to-br from-cyan-50 via-sky-50/75 to-white border-cyan-200/90 hover:border-cyan-400 hover:from-cyan-100/80 hover:to-sky-50/80 text-slate-800 shadow-xs hover:shadow-md",
    selectedCard:
      "bg-gradient-to-br from-cyan-600 via-sky-600 to-blue-600 border-sky-700 text-white shadow-lg shadow-cyan-500/25 ring-4 ring-cyan-200/80 scale-[1.01]",
    idleBadge:
      "bg-gradient-to-br from-cyan-600 to-sky-600 text-white shadow-xs",
    selectedBadge: "bg-white text-cyan-700 shadow-sm",
    checkBadge: "bg-white/20 text-white border border-white/40",
    accentDot: "bg-cyan-500",
  },
];

export function getQuizOptionPalette(optionIndex: number): QuizOptionCardPalette {
  const safeIdx = Math.max(0, Math.floor(optionIndex));
  return QUIZ_OPTION_PALETTES[safeIdx % QUIZ_OPTION_PALETTES.length];
}
