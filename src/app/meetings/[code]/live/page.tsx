"use client";

import React from "react";
import { useParams } from "next/navigation";
import { LiveMeetingRoom } from "@/components/meetings/LiveMeetingRoom";

export default function LiveVirtualMeetingPage() {
  const params = useParams<{ code: string }>();
  const roomCode = decodeURIComponent(String(params?.code || "")).toUpperCase();

  return <LiveMeetingRoom roomCode={roomCode} />;
}
