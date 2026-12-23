"use client";

import React from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { ROLE_METADATA } from "@/context/LMSContext";
import type { UserAccount } from "@/lib/lms-types";
import { dispatchNavigationStart } from "@/components/loading";

export const UserRoleBadge: React.FC<{ role: UserAccount["role"] }> = ({ role }) => {
  const label = ROLE_METADATA[role]?.label || role;
  const cls =
    role === "kepala_admin"
      ? "bg-slate-900 text-white border-slate-700"
      : role === "admin"
        ? "bg-blue-50 text-blue-700 border-blue-200"
        : role === "trainer"
          ? "bg-emerald-50 text-emerald-700 border-emerald-200"
          : "bg-slate-100 text-slate-700 border-slate-200";

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border whitespace-nowrap ${cls}`}
    >
      {label}
    </span>
  );
};

export const UserAccountStatusBadge: React.FC<{
  isActive: boolean;
  accountStatus?: UserAccount["accountStatus"];
}> = ({ isActive, accountStatus }) => {
  if (accountStatus === "Suspended") {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-rose-50 text-rose-700 border-rose-200 whitespace-nowrap">
        Suspended
      </span>
    );
  }
  if (!isActive) {
    return (
      <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-slate-100 text-slate-600 border-slate-300 whitespace-nowrap">
        Nonaktif
      </span>
    );
  }
  return (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-emerald-50 text-emerald-700 border-emerald-200 whitespace-nowrap">
      Aktif
    </span>
  );
};

export const UserProfileStatusBadge: React.FC<{
  user: Pick<
    UserAccount,
    | "profileStatus"
    | "accountStatus"
    | "profileCompletedAt"
    | "gender"
    | "companyId"
    | "placementId"
    | "jobPositionId"
    | "jobLevelId"
  >;
}> = ({ user }) => {
  const isComplete =
    user.profileStatus === "Complete" ||
    (user.profileStatus !== "Incomplete" &&
      user.accountStatus === "Active" &&
      (Boolean(user.profileCompletedAt) ||
        ((user.gender === "Male" || user.gender === "Female") &&
          Number(user.companyId || 0) > 0 &&
          Number(user.placementId || 0) > 0 &&
          Number(user.jobPositionId || 0) > 0 &&
          Number(user.jobLevelId || 0) > 0)));

  return isComplete ? (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-blue-50 text-blue-700 border-blue-200 whitespace-nowrap">
      Profil Complete
    </span>
  ) : (
    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold border bg-amber-50 text-amber-800 border-amber-200 whitespace-nowrap">
      Profil Incomplete
    </span>
  );
};

export function isUserProfileComplete(
  user: Pick<
    UserAccount,
    | "profileStatus"
    | "accountStatus"
    | "profileCompletedAt"
    | "gender"
    | "companyId"
    | "placementId"
    | "jobPositionId"
    | "jobLevelId"
  >
): boolean {
  if (user.profileStatus === "Complete") return true;
  if (user.profileStatus === "Incomplete") return false;
  if (user.accountStatus === "Pending Profile Completion") return false;
  if (user.profileCompletedAt) return true;
  return Boolean(
    (user.gender === "Male" || user.gender === "Female") &&
      Number(user.companyId || 0) > 0 &&
      Number(user.placementId || 0) > 0 &&
      Number(user.jobPositionId || 0) > 0 &&
      Number(user.jobLevelId || 0) > 0
  );
}

export const UserPageBreadcrumb: React.FC<{
  items: Array<{ label: string; href?: string }>;
}> = ({ items }) => (
  <nav aria-label="Breadcrumb" className="flex items-center flex-wrap gap-1.5 text-xs text-slate-500">
    {items.map((item, idx) => (
      <React.Fragment key={`${item.label}-${idx}`}>
        {idx > 0 && <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />}
        {item.href ? (
          <Link
            href={item.href}
            onClick={() => dispatchNavigationStart(item.href)}
            className="hover:text-blue-700 font-medium transition"
          >
            {item.label}
          </Link>
        ) : (
          <span className="font-semibold text-slate-800">{item.label}</span>
        )}
      </React.Fragment>
    ))}
  </nav>
);
