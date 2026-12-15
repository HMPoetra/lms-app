"use client";

import { useParams } from "next/navigation";
import { LocalAttendanceTablesView } from "@/components/meetings/local/LocalAttendanceTablesView";

export default function KelasOnlineLocalRoomAttendancePage() {
  const params = useParams<{ code: string }>();
  const code = decodeURIComponent(String(params?.code || ""));
  return <LocalAttendanceTablesView roomCode={code} />;
}
