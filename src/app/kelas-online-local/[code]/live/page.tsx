"use client";

import { useParams } from "next/navigation";
import { KelasOnlineLocalWorkspace } from "@/components/meetings/local/KelasOnlineLocalWorkspace";

export default function KelasOnlineLocalRoomLivePage() {
  const params = useParams<{ code: string }>();
  const code = decodeURIComponent(String(params?.code || ""));
  return (
    <KelasOnlineLocalWorkspace
      initialCode={code}
      initialMode="live"
      standaloneLive
    />
  );
}
