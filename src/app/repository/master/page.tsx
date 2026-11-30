"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useLMS } from "@/context/LMSContext";
import { canAccessMasterCategory } from "@/lib/lms-repository";
import { InlineDataLoader } from "@/components/PageLoadingView";

export default function RepositoryMasterRedirectPage() {
  const router = useRouter();
  const { currentUser } = useLMS();

  useEffect(() => {
    const target = canAccessMasterCategory(currentUser.role, "companies")
      ? "/repository/master/companies"
      : "/repository/master/programs";
    router.replace(target);
  }, [currentUser.role, router]);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-6">
      <InlineDataLoader label="Membuka Master Data Repository..." rows={4} />
    </div>
  );
}
