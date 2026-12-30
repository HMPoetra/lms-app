import { redirect } from "next/navigation";

export default function TermsAndPolicyPage() {
  redirect("/api/terms-policy/pdf");
}
