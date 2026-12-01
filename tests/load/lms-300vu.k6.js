import http from "k6/http";
import { check, sleep } from "k6";

export const options = {
  stages: [
    { duration: "10s", target: 100 },
    { duration: "20s", target: 300 },
    { duration: "10s", target: 0 },
  ],
  thresholds: {
    http_req_failed: ["rate<0.01"],
    http_req_duration: ["p(95)<500", "p(99)<1200"],
  },
};

const BASE_URL = __ENV.BASE_URL || "http://127.0.0.1:3099";

export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/api/auth/verify`,
    JSON.stringify({
      role: "kepala_admin",
      email: "hendra.wijaya@lms-ops.id",
      password: "Password123!",
    }),
    { headers: { "Content-Type": "application/json" } }
  );
  const body = loginRes.json();
  return { token: body?.token || "" };
}

export default function (data) {
  const routes = [
    "/",
    "/login",
    "/dashboard",
    "/repository",
    "/modules",
    "/schedule",
    "/users-data",
    "/repository/governance",
    "/quiz",
    "/trainee-portal",
    "/api/health",
    "/api/certificates/verify?serial=CERT/LMS/2026/0001",
    "/api/lms/analytics",
    "/api/lms/state",
  ];
  const target = routes[Math.floor(Math.random() * routes.length)];
  const res = http.get(`${BASE_URL}${target}`, {
    headers: data.token ? { Authorization: `Bearer ${data.token}` } : {},
  });
  check(res, {
    "status is 200": (r) => r.status === 200,
  });
  sleep(0.1);
}
