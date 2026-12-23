"use client";

import React, { Suspense, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { UserRole, useLMS } from "@/context/LMSContext";
import { ALLOWED_USER_ROLES } from "@/lib/lms-validation";
import { ContentLoading } from "@/components/loading";
import { UserDirectoryView } from "@/components/users/UserDirectoryView";

function RepositoryUsersContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { currentUser } = useLMS();

  const inspectParam = searchParams.get("inspect");
  const roleParam = searchParams.get("role") as UserRole | null;
  const initialRoleFilter: UserRole | "ALL" =
    roleParam && ALLOWED_USER_ROLES.includes(roleParam) ? roleParam : "ALL";

  useEffect(() => {
    if (inspectParam && inspectParam.trim()) {
      router.replace(`/users/${encodeURIComponent(inspectParam.trim())}`);
    }
  }, [inspectParam, router]);

  if (inspectParam && inspectParam.trim()) {
    return (
      <ContentLoading
        size="md"
        title="Membuka Detail Pengguna..."
        subtitle="Mengalihkan ke halaman profil akun terdedikasi..."
      />
    );
  }

  return (
    <UserDirectoryView
      initialRoleFilter={initialRoleFilter}
      breadcrumbItems={[
        { label: "Beranda", href: currentUser.role === "kepala_admin" ? "/dashboard" : "/dashboard" },
        { label: "Pusat Data", href: "/repository" },
        { label: "Pengguna & Hak Akses" },
      ]}
      title="Pusat Data Pengguna & Hak Akses"
      subtitle="Direktori identitas akun, NIK terenkripsi, role RBAC, serta status profil. Penambahan & pembaruan pengguna menggunakan halaman khusus (/users/create & /users/[id]/edit)."
    />
  );
}

export default function RepositoryUsersPage() {
  return (
    <Suspense
      fallback={
        <ContentLoading
          size="md"
          title="Memuat Direktori Pengguna..."
          statusText="Mengambil daftar akun dari Pusat Data..."
        />
      }
    >
      <RepositoryUsersContent />
    </Suspense>
  );
}
