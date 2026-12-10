import { notFound } from "next/navigation";

// /employees is rendered by the catch-all static module route.
// Keep this explicit route out of the build to avoid competing static paths.
export default function EmployeesPage() {
  notFound();
}
